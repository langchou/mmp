import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'
import { decodePairingOffer } from '../../../shared/remote-runtime/pairing/pairing'
import type { WorkerBootstrapOutcome, WorkerInboundMessage } from './cluster-tunnel-protocol'

const MAX_PRE_OPEN_FRAMES = 64
const MAX_PRE_OPEN_BYTES = 1024 * 1024
const RPC_STREAM_OPEN_TIMEOUT_MS = 10_000
const RPC_BOOTSTRAP_TIMEOUT_MS = 10_000

type QueuedRpcFrame = { binary: boolean; data: string }

type MuxedRpcStream = {
  clientWs: WebSocket
  ready: boolean
  pendingFrames: QueuedRpcFrame[]
  pendingBytes: number
  openTimer: NodeJS.Timeout | null
}

type PendingBootstrapRequest = {
  resolve: (outcome: WorkerBootstrapOutcome) => void
  timer: NodeJS.Timeout
}

export type WorkerRpcMuxState = {
  streams: Map<string, MuxedRpcStream>
  pendingBootstraps: Map<string, PendingBootstrapRequest>
}

export type TunnelJsonSender = (ws: WebSocket, payload: unknown) => void

export function createWorkerRpcMuxState(): WorkerRpcMuxState {
  return { streams: new Map(), pendingBootstraps: new Map() }
}

export function attachClientRpcStream(
  workerWs: WebSocket,
  mux: WorkerRpcMuxState,
  clientWs: WebSocket,
  sendJson: TunnelJsonSender
): string {
  const streamId = randomUUID()
  const stream: MuxedRpcStream = {
    clientWs,
    ready: false,
    pendingFrames: [],
    pendingBytes: 0,
    openTimer: null
  }
  stream.openTimer = setTimeout(() => {
    if (!stream.ready && mux.streams.get(streamId) === stream) {
      mux.streams.delete(streamId)
      stream.openTimer = null
      closeClientSocket(clientWs, 1011, 'Worker runtime open timeout')
      sendJson(workerWs, { type: 'rpc.close', streamId, code: 1011, reason: 'Open timeout' })
    }
  }, RPC_STREAM_OPEN_TIMEOUT_MS)
  stream.openTimer.unref()

  mux.streams.set(streamId, stream)
  sendJson(workerWs, { type: 'rpc.open', streamId })

  clientWs.on('message', (data, isBinary) => {
    if (workerWs.readyState !== WebSocket.OPEN) {
      clientWs.close(1012, 'Worker tunnel closed')
      return
    }
    const payload = encodeClientFrame(data, isBinary)
    if (!stream.ready) {
      const nextBytes = stream.pendingBytes + payload.length
      if (stream.pendingFrames.length >= MAX_PRE_OPEN_FRAMES || nextBytes > MAX_PRE_OPEN_BYTES) {
        clearStreamTimer(stream)
        mux.streams.delete(streamId)
        clientWs.close(1009, 'Pre-open frame buffer exceeded')
        sendJson(workerWs, {
          type: 'rpc.close',
          streamId,
          code: 1009,
          reason: 'Pre-open buffer exceeded'
        })
        return
      }
      stream.pendingFrames.push({ binary: isBinary, data: payload })
      stream.pendingBytes = nextBytes
      return
    }
    sendJson(workerWs, { type: 'rpc.frame', streamId, binary: isBinary, data: payload })
  })

  clientWs.on('close', (code, reason) => {
    if (mux.streams.get(streamId) !== stream) {
      return
    }
    clearStreamTimer(stream)
    mux.streams.delete(streamId)
    if (workerWs.readyState === WebSocket.OPEN) {
      sendJson(workerWs, { type: 'rpc.close', streamId, code, reason: reason.toString('utf8') })
    }
  })

  clientWs.on('error', () => {
    if (mux.streams.get(streamId) === stream) {
      clearStreamTimer(stream)
      mux.streams.delete(streamId)
    }
  })
  return streamId
}

export function handleWorkerRpcMuxMessage(
  workerWs: WebSocket,
  mux: WorkerRpcMuxState,
  msg: WorkerInboundMessage,
  sendJson: TunnelJsonSender
): boolean {
  if (msg.type === 'rpc.open.ok') {
    const stream = mux.streams.get(msg.streamId)
    if (!stream) {
      return true
    }
    clearStreamTimer(stream)
    stream.ready = true
    const queued = stream.pendingFrames
    stream.pendingFrames = []
    stream.pendingBytes = 0
    for (const frame of queued) {
      if (workerWs.readyState !== WebSocket.OPEN) {
        break
      }
      sendJson(workerWs, {
        type: 'rpc.frame',
        streamId: msg.streamId,
        binary: frame.binary,
        data: frame.data
      })
    }
    return true
  }

  if (msg.type === 'rpc.open.err' || msg.type === 'rpc.close') {
    const stream = mux.streams.get(msg.streamId)
    if (stream) {
      clearStreamTimer(stream)
      mux.streams.delete(msg.streamId)
      const code = msg.type === 'rpc.open.err' ? 1011 : (msg.code ?? 1000)
      const reason = msg.type === 'rpc.open.err' ? msg.message : (msg.reason ?? '')
      closeClientSocket(stream.clientWs, code, reason)
    }
    return true
  }

  if (msg.type === 'rpc.frame') {
    const stream = mux.streams.get(msg.streamId)
    if (stream && stream.clientWs.readyState === WebSocket.OPEN) {
      stream.clientWs.send(msg.binary ? Buffer.from(msg.data, 'base64') : msg.data)
    }
    return true
  }

  if (
    msg.type === 'rpc.bootstrap.result' ||
    msg.type === 'rpc.bootstrap.ok' ||
    msg.type === 'rpc.bootstrap.err'
  ) {
    const pending = mux.pendingBootstraps.get(msg.requestId)
    if (pending) {
      mux.pendingBootstraps.delete(msg.requestId)
      clearTimeout(pending.timer)
      pending.resolve(normalizeBootstrapMessage(msg))
    }
    return true
  }
  return false
}

export function sendWorkerBootstrapRequest(
  workerWs: WebSocket,
  mux: WorkerRpcMuxState,
  options: { clientName: string; endpoint?: string; timeoutMs?: number },
  sendJson: TunnelJsonSender
): Promise<WorkerBootstrapOutcome> {
  if (workerWs.readyState !== WebSocket.OPEN) {
    return Promise.resolve({ ok: false, error: 'Worker tunnel is not open.', statusCode: 503 })
  }
  const requestId = randomUUID()
  return new Promise<WorkerBootstrapOutcome>((resolve) => {
    const timer = setTimeout(() => {
      if (mux.pendingBootstraps.delete(requestId)) {
        resolve({
          ok: false,
          error: 'Timed out waiting for worker runtime bootstrap.',
          statusCode: 504
        })
      }
    }, options.timeoutMs ?? RPC_BOOTSTRAP_TIMEOUT_MS)
    timer.unref()
    mux.pendingBootstraps.set(requestId, { resolve, timer })
    sendJson(workerWs, {
      type: 'rpc.bootstrap',
      requestId,
      clientName: options.clientName,
      ...(options.endpoint ? { endpoint: options.endpoint } : {})
    })
  })
}

export function closeWorkerRpcMux(mux: WorkerRpcMuxState, reason: string): void {
  const safeReason = reason.slice(0, 120)
  for (const stream of mux.streams.values()) {
    clearStreamTimer(stream)
    closeClientSocket(stream.clientWs, 1012, safeReason)
  }
  mux.streams.clear()
  for (const pending of mux.pendingBootstraps.values()) {
    clearTimeout(pending.timer)
    pending.resolve({ ok: false, error: safeReason || 'Worker disconnected.', statusCode: 503 })
  }
  mux.pendingBootstraps.clear()
}

function closeClientSocket(ws: WebSocket, code: number, reason: string): void {
  if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
    ws.close(code, reason.slice(0, 120))
  }
}

function clearStreamTimer(stream: MuxedRpcStream): void {
  if (stream.openTimer) {
    clearTimeout(stream.openTimer)
    stream.openTimer = null
  }
}

function encodeClientFrame(data: unknown, isBinary: boolean): string {
  const buf = Buffer.isBuffer(data)
    ? data
    : Array.isArray(data)
      ? Buffer.concat(data.filter((item): item is Buffer => Buffer.isBuffer(item)))
      : typeof data === 'string'
        ? Buffer.from(data, 'utf8')
        : ArrayBuffer.isView(data)
          ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
          : data instanceof ArrayBuffer
            ? Buffer.from(data)
            : Buffer.from(String(data), 'utf8')
  return isBinary ? buf.toString('base64') : typeof data === 'string' ? data : buf.toString('utf8')
}

function normalizeBootstrapMessage(
  msg: Extract<
    WorkerInboundMessage,
    { type: 'rpc.bootstrap.result' | 'rpc.bootstrap.ok' | 'rpc.bootstrap.err' }
  >
): WorkerBootstrapOutcome {
  if (msg.type === 'rpc.bootstrap.err') {
    return { ok: false, error: msg.message || 'Worker bootstrap failed.', statusCode: 503 }
  }
  if (msg.type === 'rpc.bootstrap.result' && !msg.ok) {
    return { ok: false, error: msg.error || 'Worker bootstrap failed.', statusCode: 503 }
  }
  const offerUrl = msg.offerUrl?.trim()
  if (!offerUrl) {
    return { ok: false, error: 'Worker returned empty pairing offer.', statusCode: 502 }
  }
  try {
    const decoded = decodePairingOffer(offerUrl)
    return {
      ok: true,
      offerUrl,
      endpoint: msg.endpoint || decoded.endpoint,
      publicKeyB64: msg.publicKeyB64 || decoded.publicKeyB64,
      deviceToken: msg.deviceToken || decoded.deviceToken,
      runtimeId: msg.runtimeId || ''
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Worker returned invalid pairing offer.',
      statusCode: 502
    }
  }
}
