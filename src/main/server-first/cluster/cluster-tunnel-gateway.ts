import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import { extractSessionTokens, parseRequestPathname } from '../server-auth-request'
import type { ServerAuthStore } from '../server-auth-store'
import type { ClusterStore } from './cluster-store'
import type { WorkerInboundMessage } from './cluster-tunnel-protocol'
import type { ClusterJobPayload } from './cluster-types'

const WORKER_TUNNEL_PATH = '/api/cluster/worker-tunnel'
const WORKER_RPC_PROXY_REGEX = /^\/api\/cluster\/workers\/([a-zA-Z0-9_-]+)\/rpc$/
const MAX_TUNNEL_PAYLOAD_BYTES = 16 * 1024 * 1024
const HEARTBEAT_CHECK_INTERVAL_MS = 15_000
const WORKER_STALE_TIMEOUT_MS = 45_000

type ActiveWorkerConnection = {
  workerId: string
  ws: WebSocket
  lastHeartbeatAt: number
  streams: Map<string, WebSocket>
}

export class ClusterTunnelGateway {
  private readonly wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_TUNNEL_PAYLOAD_BYTES
  })
  private readonly connections = new Map<string, ActiveWorkerConnection>()
  private readonly store: ClusterStore
  private readonly authStore: ServerAuthStore
  private readonly heartbeatTimer: NodeJS.Timeout

  constructor(options: { store: ClusterStore; authStore: ServerAuthStore }) {
    this.store = options.store
    this.authStore = options.authStore
    this.heartbeatTimer = setInterval(
      () => this.sweepStaleConnections(),
      HEARTBEAT_CHECK_INTERVAL_MS
    )
    this.heartbeatTimer.unref()
  }

  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const pathname = parseRequestPathname(request.url)
    if (!pathname) {
      return false
    }
    if (pathname === WORKER_TUNNEL_PATH) {
      this.wss.handleUpgrade(request, socket, head, (ws) => this.attachWorkerSocket(ws))
      return true
    }
    const rpcMatch = pathname.match(WORKER_RPC_PROXY_REGEX)
    if (!rpcMatch?.[1]) {
      return false
    }
    const identity = this.authStore.authenticate(extractSessionTokens(request))
    if (!identity) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return true
    }
    const workerConn = this.connections.get(rpcMatch[1])
    if (!workerConn || workerConn.ws.readyState !== WebSocket.OPEN) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return true
    }
    this.wss.handleUpgrade(request, socket, head, (clientWs) =>
      this.bridgeClientRpcSocket(workerConn, clientWs)
    )
    return true
  }

  isWorkerConnected(workerId: string): boolean {
    const conn = this.connections.get(workerId)
    return Boolean(conn && conn.ws.readyState === WebSocket.OPEN)
  }

  dispatchJob(workerId: string, jobId: string, payload: ClusterJobPayload): boolean {
    const conn = this.connections.get(workerId)
    if (!conn || conn.ws.readyState !== WebSocket.OPEN) {
      return false
    }
    if (payload.kind === 'worker-self-update') {
      this.store.setNodeLiveState(workerId, { status: 'updating' })
    }
    this.sendJson(conn.ws, { type: 'job.dispatch', jobId, payload })
    return true
  }

  disconnectWorker(workerId: string, reason = 'Removed from cluster'): void {
    const conn = this.connections.get(workerId)
    if (conn) {
      this.teardownWorkerConnection(conn, reason)
    }
  }

  stop(): void {
    clearInterval(this.heartbeatTimer)
    for (const conn of Array.from(this.connections.values())) {
      this.teardownWorkerConnection(conn, 'Master shutting down')
    }
    this.connections.clear()
    this.wss.close()
  }

  private attachWorkerSocket(ws: WebSocket): void {
    let authenticatedConn: ActiveWorkerConnection | null = null
    const authTimeout = setTimeout(() => {
      if (!authenticatedConn && ws.readyState === WebSocket.OPEN) {
        ws.close(4001, 'Worker hello timeout')
      }
    }, 10_000)
    authTimeout.unref()

    ws.on('message', (rawData) => {
      const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8')
      let msg: WorkerInboundMessage
      try {
        msg = JSON.parse(text) as WorkerInboundMessage
      } catch {
        ws.close(4002, 'Malformed tunnel frame')
        return
      }
      if (!authenticatedConn) {
        authenticatedConn = this.authenticateHello(ws, msg, authTimeout)
        return
      }
      authenticatedConn.lastHeartbeatAt = Date.now()
      this.handleWorkerMessage(authenticatedConn, msg)
    })

    ws.on('close', () => {
      clearTimeout(authTimeout)
      if (
        !authenticatedConn ||
        this.connections.get(authenticatedConn.workerId) !== authenticatedConn
      ) {
        return
      }
      this.connections.delete(authenticatedConn.workerId)
      this.closeAllStreams(authenticatedConn, 'Worker disconnected')
      const current = this.store.getNode(authenticatedConn.workerId)
      if (current && current.status !== 'updating') {
        this.store.setNodeLiveState(authenticatedConn.workerId, { status: 'offline' })
      }
    })

    ws.on('error', () => {
      // Close handler performs cleanup.
    })
  }

  private authenticateHello(
    ws: WebSocket,
    msg: WorkerInboundMessage,
    authTimeout: NodeJS.Timeout
  ): ActiveWorkerConnection | null {
    if (msg.type !== 'hello') {
      ws.close(4003, 'Expected worker hello')
      return null
    }
    const verifiedNode = this.store.authenticateWorker(msg.workerId, msg.workerToken)
    if (!verifiedNode) {
      this.sendJson(ws, { type: 'hello.err', message: 'Invalid worker credentials.' })
      ws.close(4004, 'Unauthorized worker')
      return null
    }
    clearTimeout(authTimeout)
    const previous = this.connections.get(verifiedNode.id)
    if (previous && previous.ws !== ws) {
      this.teardownWorkerConnection(previous, 'Replaced by new worker connection')
    }
    const conn: ActiveWorkerConnection = {
      workerId: verifiedNode.id,
      ws,
      lastHeartbeatAt: Date.now(),
      streams: new Map()
    }
    this.connections.set(verifiedNode.id, conn)
    this.store.setNodeLiveState(verifiedNode.id, {
      status: 'online',
      ...(msg.telemetry ? { telemetry: msg.telemetry } : {}),
      ...(msg.agentVersion !== undefined ? { agentVersion: msg.agentVersion } : {}),
      ...(msg.runtimeBridge ? { runtimeBridge: msg.runtimeBridge } : {})
    })
    this.sendJson(ws, { type: 'hello.ok', workerId: verifiedNode.id, serverTime: Date.now() })
    return conn
  }

  private handleWorkerMessage(conn: ActiveWorkerConnection, msg: WorkerInboundMessage): void {
    if (msg.type === 'heartbeat') {
      this.store.setNodeLiveState(conn.workerId, {
        status: 'online',
        ...(msg.telemetry ? { telemetry: msg.telemetry } : {}),
        ...(msg.agentVersion !== undefined ? { agentVersion: msg.agentVersion } : {}),
        ...(msg.runtimeBridge ? { runtimeBridge: msg.runtimeBridge } : {})
      })
      return
    }
    if (msg.type === 'job.started') {
      this.store.updateJobStatus(msg.jobId, { status: 'running' })
      return
    }
    if (msg.type === 'job.log') {
      this.store.appendJobLog(msg.jobId, msg.chunk)
      return
    }
    if (msg.type === 'job.result') {
      if (msg.telemetry) {
        this.store.setNodeLiveState(conn.workerId, { status: 'online', telemetry: msg.telemetry })
      }
      this.store.updateJobStatus(msg.jobId, {
        status: msg.ok ? 'succeeded' : 'failed',
        exitCode: msg.exitCode,
        error: msg.error ?? null,
        result: msg.result ?? null
      })
      return
    }
    if (msg.type === 'rpc.open.err' || msg.type === 'rpc.close') {
      const clientWs = conn.streams.get(msg.streamId)
      if (clientWs) {
        conn.streams.delete(msg.streamId)
        if (clientWs.readyState === WebSocket.OPEN) {
          const code = msg.type === 'rpc.open.err' ? 1011 : (msg.code ?? 1000)
          const reason = msg.type === 'rpc.open.err' ? msg.message : (msg.reason ?? '')
          clientWs.close(code, reason.slice(0, 120))
        }
      }
      return
    }
    if (msg.type === 'rpc.frame') {
      const clientWs = conn.streams.get(msg.streamId)
      if (clientWs && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(msg.binary ? Buffer.from(msg.data, 'base64') : msg.data)
      }
    }
  }

  private bridgeClientRpcSocket(workerConn: ActiveWorkerConnection, clientWs: WebSocket): void {
    const streamId = randomUUID()
    workerConn.streams.set(streamId, clientWs)
    this.sendJson(workerConn.ws, { type: 'rpc.open', streamId })

    clientWs.on('message', (data, isBinary) => {
      if (workerConn.ws.readyState !== WebSocket.OPEN) {
        clientWs.close(1012, 'Worker tunnel closed')
        return
      }
      const payload = isBinary
        ? (Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer)).toString('base64')
        : typeof data === 'string'
          ? data
          : data.toString('utf8')
      this.sendJson(workerConn.ws, { type: 'rpc.frame', streamId, binary: isBinary, data: payload })
    })

    clientWs.on('close', (code, reason) => {
      if (workerConn.streams.delete(streamId) && workerConn.ws.readyState === WebSocket.OPEN) {
        this.sendJson(workerConn.ws, {
          type: 'rpc.close',
          streamId,
          code,
          reason: reason.toString('utf8')
        })
      }
    })
    clientWs.on('error', () => {
      workerConn.streams.delete(streamId)
    })
  }

  private sweepStaleConnections(): void {
    const now = Date.now()
    for (const conn of Array.from(this.connections.values())) {
      if (now - conn.lastHeartbeatAt > WORKER_STALE_TIMEOUT_MS) {
        this.teardownWorkerConnection(conn, 'Worker heartbeat timeout')
      } else if (conn.ws.readyState === WebSocket.OPEN) {
        this.sendJson(conn.ws, { type: 'ping', ts: now })
      }
    }
  }

  private closeAllStreams(conn: ActiveWorkerConnection, reason: string): void {
    for (const clientWs of conn.streams.values()) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(1012, reason.slice(0, 120))
      }
    }
    conn.streams.clear()
  }

  private teardownWorkerConnection(conn: ActiveWorkerConnection, reason: string): void {
    if (this.connections.get(conn.workerId) === conn) {
      this.connections.delete(conn.workerId)
    }
    this.closeAllStreams(conn, reason)
    if (conn.ws.readyState === WebSocket.OPEN || conn.ws.readyState === WebSocket.CONNECTING) {
      conn.ws.close(1000, reason.slice(0, 120))
    }
    this.store.setNodeLiveState(conn.workerId, { status: 'offline' })
  }

  private sendJson(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload))
    }
  }
}
