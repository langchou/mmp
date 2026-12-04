import '../../runtime/rpc/dispatch/testing/unused-default-rpc-methods.test-fixture'
import {
  createServer as createHttpServer,
  request as httpRequest,
  type Server as HttpServer
} from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { createPairedE2EEClientHandshake } from '../../../shared/remote-runtime/e2ee/paired-e2ee-client-handshake'
import { NODE_PAIRED_E2EE_PRIMITIVES } from '../../../shared/remote-runtime/e2ee/node/paired-e2ee-node-primitives'
import { decodePairingOffer } from '../../../shared/remote-runtime/pairing/pairing'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { STATUS_METHODS } from '../../runtime/rpc/methods/host-management/status'
import { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { SERVER_AUTH_SESSION_COOKIE, ServerAuthStore } from '../server-auth-store'
import { ClusterControlPlane } from './cluster-control-plane'
import { handleClusterHttpRequest } from './cluster-http-handler'
import {
  buildLocalOrcadSpawnSpec,
  closeAllLocalStreams,
  handleRpcBootstrapMessage,
  handleRpcCloseMessage,
  handleRpcFrameMessage,
  openBridgedRpcStream
} from '../../../../deploy/server-first/worker/mmp-worker.mjs'

const tempDirs: string[] = []
const cleanupCallbacks: (() => Promise<void> | void)[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (cleanupCallbacks.length > 0) {
    const fn = cleanupCallbacks.pop()
    await fn?.()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

function sendHttp(options: {
  port: number
  method?: string
  path: string
  headers?: Record<string, string>
  body?: string
}): Promise<{ statusCode: number; text: string; json: () => Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: options.port,
        method: options.method ?? 'GET',
        path: options.path,
        headers: options.headers
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve({
            statusCode: res.statusCode ?? 0,
            text,
            json: () => JSON.parse(text) as Record<string, unknown>
          })
        })
      }
    )
    req.on('error', reject)
    if (options.body !== undefined) {
      req.write(options.body)
    }
    req.end()
  })
}

function attemptRawWsUpgrade(options: {
  port: number
  path: string
  headers?: Record<string, string>
}): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1',
      port: options.port,
      path: options.path,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version': '13',
        ...options.headers
      }
    })
    req.on('response', (res) => {
      res.resume()
      resolve(res.statusCode ?? 0)
    })
    req.on('upgrade', (_res, socket) => {
      socket.destroy()
      resolve(101)
    })
    req.on('error', reject)
    req.end()
  })
}

async function startMasterHttpServer(
  controlPlane: ClusterControlPlane,
  authStore: ServerAuthStore
): Promise<{ server: HttpServer; port: number }> {
  const server = createHttpServer((req, res) => {
    void handleClusterHttpRequest(req, res, { controlPlane, authStore }).then((handled) => {
      if (!handled && !res.writableEnded) {
        res.statusCode = 404
        res.end('not found')
      }
    })
  })
  server.on('upgrade', (req, socket, head) => {
    if (!controlPlane.tunnelGateway.handleUpgrade(req, socket, head)) {
      socket.destroy()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  return { server, port }
}

function runE2EEV2StatusRpc(options: {
  url: string
  cookie: string
  hostPublicKeyB64: string
  deviceToken: string
}): Promise<{ runtimeId: string }> {
  return new Promise((resolve, reject) => {
    const handshake = createPairedE2EEClientHandshake({
      primitives: NODE_PAIRED_E2EE_PRIMITIVES,
      hostPublicKeyB64: options.hostPublicKeyB64,
      framing: 'v2',
      transport: 'direct',
      v2TokenCapabilities: true
    })
    const ws = new WebSocket(options.url, { headers: { Cookie: options.cookie } })
    const timer = setTimeout(() => {
      ws.close()
      reject(new Error('Timed out during tunneled E2EE v2 RPC round-trip'))
    }, 10_000)

    let stage: 'hello' | 'auth' | 'rpc' = 'hello'
    ws.on('open', () => {
      // Send e2ee_hello synchronously in ws.onopen — proves pre-open FIFO buffering works!
      ws.send(handshake.helloText())
    })
    ws.on('message', async (raw, isBinary) => {
      try {
        const text =
          isBinary && Buffer.isBuffer(raw)
            ? raw.toString('utf8')
            : isBinary && ArrayBuffer.isView(raw)
              ? Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8')
              : String(raw)
        if (stage === 'hello') {
          expect(handshake.acceptReadyText(text)).toBe('accepted')
          stage = 'auth'
          ws.send(await handshake.sealAuth({ kind: 'token', deviceToken: options.deviceToken }))
          return
        }
        const plaintext = handshake.channel.openText(text)
        if (!plaintext) {
          throw new Error('Failed to decrypt tunneled E2EE v2 frame')
        }
        if (stage === 'auth') {
          const reply = handshake.classifyAuthReply(plaintext)
          expect(reply.kind).toBe('authenticated')
          stage = 'rpc'
          ws.send(
            handshake.channel.sealText(
              JSON.stringify({ id: 'req-status-1', method: 'status.get', params: undefined })
            )
          )
          return
        }
        const parsedEnvelope: unknown = JSON.parse(plaintext)
        const envelope =
          parsedEnvelope && typeof parsedEnvelope === 'object' ? parsedEnvelope : null
        const envelopeId =
          envelope && 'id' in envelope && typeof envelope.id === 'string' ? envelope.id : undefined
        const envelopeOk =
          envelope && 'ok' in envelope && typeof envelope.ok === 'boolean' ? envelope.ok : false
        const envelopeResult =
          envelope && 'result' in envelope && envelope.result && typeof envelope.result === 'object'
            ? envelope.result
            : null
        const runtimeId =
          envelopeResult &&
          'runtimeId' in envelopeResult &&
          typeof envelopeResult.runtimeId === 'string'
            ? envelopeResult.runtimeId
            : null
        if (envelopeId === 'req-status-1') {
          clearTimeout(timer)
          ws.close(1000, 'done')
          if (!envelopeOk || !runtimeId) {
            reject(new Error(`Unexpected RPC reply: ${plaintext}`))
            return
          }
          resolve({ runtimeId })
        }
      } catch (error) {
        clearTimeout(timer)
        ws.close()
        reject(error)
      }
    })
    ws.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

describe('Cluster Worker Full Runtime Bridge invariants', () => {
  it('buffers pre-open e2ee_hello frames, enforces loopback secret & concurrent bootstrap tickets, and completes E2EE v2 RPC over tunnel', async () => {
    const workerRuntimeDir = makeTempDir('mmp-worker-rt-')
    const masterDataDir = makeTempDir('mmp-master-data-')
    const prevSecret = process.env.MMP_WORKER_RUNTIME_SECRET
    const workerSecret = 'test-worker-secret-0123456789abcdef'
    process.env.MMP_WORKER_RUNTIME_SECRET = workerSecret
    cleanupCallbacks.push(() => {
      if (prevSecret === undefined) {
        delete process.env.MMP_WORKER_RUNTIME_SECRET
      } else {
        process.env.MMP_WORKER_RUNTIME_SECRET = prevSecret
      }
    })

    // 1. Start real Worker local orcad RPC server on loopback
    const workerRuntime = new OrcaRuntimeService()
    const workerRpcServer = new OrcaRuntimeRpcServer({
      runtime: workerRuntime,
      methods: STATUS_METHODS,
      userDataPath: workerRuntimeDir,
      enableWebSocket: true,
      wsPort: 0,
      pinnedBindHost: '127.0.0.1'
    })
    await workerRpcServer.start()
    cleanupCallbacks.push(() => workerRpcServer.stop())

    const workerWsEndpoint = workerRpcServer.getWebSocketEndpoint()!
    const workerPort = Number(new URL(workerWsEndpoint).port)

    // Loopback /api/worker-runtime/bootstrap rejects missing/wrong secret with 401
    const unauthLocal = await sendHttp({
      port: workerPort,
      method: 'POST',
      path: '/api/worker-runtime/bootstrap',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    })
    expect(unauthLocal.statusCode).toBe(401)

    const wrongSecretLocal = await sendHttp({
      port: workerPort,
      method: 'POST',
      path: '/api/worker-runtime/bootstrap',
      headers: { 'Content-Type': 'application/json', 'X-MMP-Worker-Secret': 'wrong-secret' },
      body: '{}'
    })
    expect(wrongSecretLocal.statusCode).toBe(401)

    // 2. Start Master control plane + tunnel gateway
    const authStore = new ServerAuthStore({ userDataPath: masterDataDir, env: {} })
    const setup = await authStore.setupAdmin({ username: 'admin', password: 'strong-password-123' })
    expect(setup.ok).toBe(true)
    if (!setup.ok) {
      throw new Error('admin setup failed')
    }
    const cookieHeader = `${SERVER_AUTH_SESSION_COOKIE}=${setup.token}`

    const controlPlane = new ClusterControlPlane({
      userDataPath: masterDataDir,
      authStore,
      masterName: 'Master'
    })
    cleanupCallbacks.push(() => controlPlane.stop())
    const { server: masterServer, port: masterPort } = await startMasterHttpServer(
      controlPlane,
      authStore
    )
    cleanupCallbacks.push(() => new Promise<void>((resolve) => masterServer.close(() => resolve())))

    // Join a full-bridge worker and a probe-only worker
    const { token: joinToken } = controlPlane.store.createJoinToken({ label: 'test' })
    const fullJoin = controlPlane.store.redeemJoinToken({
      joinToken,
      name: 'Full-Worker',
      runtimeBridge: 'full'
    })
    const probeJoin = controlPlane.store.redeemJoinToken({
      joinToken,
      name: 'Probe-Worker',
      runtimeBridge: 'probe-only'
    })
    expect(fullJoin.ok && probeJoin.ok).toBe(true)
    if (!fullJoin.ok || !probeJoin.ok) {
      throw new Error('join failed')
    }

    // 3. Connect simulated full worker using the REAL mmp-worker.mjs stream handlers
    const localStreams = new Map()
    const sendJson = (sock: WebSocket, msg: unknown) =>
      sock.readyState === WebSocket.OPEN && sock.send(JSON.stringify(msg))
    const fullWorkerWs = new WebSocket(`ws://127.0.0.1:${masterPort}/api/cluster/worker-tunnel`)
    cleanupCallbacks.push(() => {
      closeAllLocalStreams(localStreams)
      fullWorkerWs.close()
    })

    await new Promise<void>((resolve, reject) => {
      fullWorkerWs.once('error', reject)
      fullWorkerWs.on('open', () => {
        sendJson(fullWorkerWs, {
          type: 'hello',
          workerId: fullJoin.node.id,
          workerToken: fullJoin.workerToken,
          agentVersion: '0.4.0',
          runtimeBridge: 'full'
        })
      })
      fullWorkerWs.on('message', (raw) => {
        const msg = JSON.parse(String(raw))
        if (msg.type === 'hello.ok') {
          resolve()
        } else if (msg.type === 'rpc.bootstrap') {
          void handleRpcBootstrapMessage(
            fullWorkerWs,
            msg,
            {
              url: `http://127.0.0.1:${workerPort}/api/worker-runtime/bootstrap`,
              secret: workerSecret
            },
            sendJson
          )
        } else if (msg.type === 'rpc.open') {
          openBridgedRpcStream(fullWorkerWs, msg.streamId, workerWsEndpoint, localStreams, sendJson)
        } else if (msg.type === 'rpc.frame') {
          handleRpcFrameMessage(fullWorkerWs, msg, localStreams, sendJson)
        } else if (msg.type === 'rpc.close') {
          handleRpcCloseMessage(msg, localStreams)
        }
      })
    })

    // Connect simulated probe-only worker
    const probeWorkerWs = new WebSocket(`ws://127.0.0.1:${masterPort}/api/cluster/worker-tunnel`)
    cleanupCallbacks.push(() => probeWorkerWs.close())
    await new Promise<void>((resolve, reject) => {
      probeWorkerWs.once('error', reject)
      probeWorkerWs.on('open', () => {
        sendJson(probeWorkerWs, {
          type: 'hello',
          workerId: probeJoin.node.id,
          workerToken: probeJoin.workerToken,
          agentVersion: '0.4.0',
          runtimeBridge: 'probe-only'
        })
      })
      probeWorkerWs.on('message', (raw) => {
        if (JSON.parse(String(raw)).type === 'hello.ok') {
          resolve()
        }
      })
    })

    // 4. Verify 401 (unauth) and 503 (probe-only) HTTP upgrade & bootstrap guards
    expect(
      await attemptRawWsUpgrade({
        port: masterPort,
        path: `/api/cluster/workers/${fullJoin.node.id}/rpc`
      })
    ).toBe(401)
    expect(
      await attemptRawWsUpgrade({
        port: masterPort,
        path: `/api/cluster/workers/${probeJoin.node.id}/rpc`,
        headers: { Cookie: cookieHeader }
      })
    ).toBe(503)
    const probeBootstrap = await sendHttp({
      port: masterPort,
      method: 'POST',
      path: `/api/cluster/nodes/${probeJoin.node.id}/bootstrap`,
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json' },
      body: '{}'
    })
    expect(probeBootstrap.statusCode).toBe(503)

    // 5. Two concurrent POST /api/cluster/nodes/:id/bootstrap mint independent tickets
    const [bootA, bootB] = await Promise.all([
      sendHttp({
        port: masterPort,
        method: 'POST',
        path: `/api/cluster/nodes/${fullJoin.node.id}/bootstrap`,
        headers: { Cookie: cookieHeader, 'Content-Type': 'application/json' },
        body: '{}'
      }),
      sendHttp({
        port: masterPort,
        method: 'POST',
        path: `/api/cluster/nodes/${fullJoin.node.id}/bootstrap`,
        headers: { Cookie: cookieHeader, 'Content-Type': 'application/json' },
        body: '{}'
      })
    ])
    expect(bootA.statusCode).toBe(200)
    expect(bootB.statusCode).toBe(200)
    const payloadA = bootA.json()
    const payloadB = bootB.json()
    const expectedProxyEndpoint = `ws://127.0.0.1:${masterPort}/api/cluster/workers/${fullJoin.node.id}/rpc`
    expect(payloadA.endpoint).toBe(expectedProxyEndpoint)
    expect(payloadB.endpoint).toBe(expectedProxyEndpoint)

    const offerA = decodePairingOffer(String(payloadA.offerUrl))
    const offerB = decodePairingOffer(String(payloadB.offerUrl))
    expect(offerA.endpoint).toBe(expectedProxyEndpoint)
    expect(offerB.endpoint).toBe(expectedProxyEndpoint)
    expect(offerA.deviceToken).not.toBe(offerB.deviceToken)
    expect(offerA.pairedDeviceId).not.toBe(offerB.pairedDeviceId)

    // 6. Complete TWO concurrent E2EE v2 handshakes + status.get RPCs with immediate onopen hello!
    const [resA, resB] = await Promise.all([
      runE2EEV2StatusRpc({
        url: expectedProxyEndpoint,
        cookie: cookieHeader,
        hostPublicKeyB64: offerA.publicKeyB64,
        deviceToken: offerA.deviceToken
      }),
      runE2EEV2StatusRpc({
        url: expectedProxyEndpoint,
        cookie: cookieHeader,
        hostPublicKeyB64: offerB.publicKeyB64,
        deviceToken: offerB.deviceToken
      })
    ])
    expect(resA.runtimeId).toBe(workerRuntime.getRuntimeId())
    expect(resB.runtimeId).toBe(workerRuntime.getRuntimeId())
  })

  it('spawns worker orcad with ORCA_USER_DATA env (never --user-data-dir) and cleans up local streams on disconnect', () => {
    const spec = buildLocalOrcadSpawnSpec({
      orcadEntry: '/tmp/orcad/orcad.js',
      dataDir: '/tmp/worker-data',
      port: 19999,
      runtimeSecret: 'secret-xyz',
      baseEnv: { PATH: '/usr/bin', MMP_SERVER_FIRST: '1', MMP_DEV_AUTO_AUTH: '1' }
    })
    expect(spec.args).not.toContain('--user-data-dir')
    expect(spec.args).toEqual([
      '/tmp/orcad/orcad.js',
      '--port',
      '19999',
      '--bind',
      '127.0.0.1',
      '--no-pairing'
    ])
    expect(spec.env.ORCA_USER_DATA).toBe('/tmp/worker-data/runtime')
    expect(spec.env.MMP_WORKER_RUNTIME_SECRET).toBe('secret-xyz')
    expect(spec.env.MMP_SERVER_FIRST).toBeUndefined()
    expect(spec.env.MMP_DEV_AUTO_AUTH).toBeUndefined()

    let closedCount = 0
    const streams = new Map([
      ['s1', { ws: { close: () => (closedCount += 1) } }],
      ['s2', { ws: { close: () => (closedCount += 1) } }]
    ])
    closeAllLocalStreams(streams)
    expect(closedCount).toBe(2)
    expect(streams.size).toBe(0)
  })

  it('preserves strict FIFO ordering for interleaved binary and text frames across openBridgedRpcStream', async () => {
    const { WebSocketServer } = await import('ws')
    const localServer = new WebSocketServer({ port: 0 })
    cleanupCallbacks.push(() => {
      for (const client of localServer.clients) {
        client.terminate()
      }
      return new Promise<void>((resolve) => localServer.close(() => resolve()))
    })
    await new Promise<void>((resolve) => localServer.once('listening', resolve))
    const addr = localServer.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0

    localServer.on('connection', (sock) => {
      sock.on('message', (data, isBinary) => {
        const bytes = Buffer.isBuffer(data)
          ? data
          : Array.isArray(data)
            ? Buffer.concat(data)
            : data instanceof ArrayBuffer
              ? Buffer.from(data)
              : null
        if (isBinary && bytes?.equals(Buffer.from([0xaa, 0xbb, 0xcc]))) {
          // Send a large binary frame immediately followed by a text frame and another binary frame.
          // If localWs uses binaryType='blob' + async arrayBuffer(), the text frame jumps ahead!
          sock.send(Buffer.alloc(64 * 1024, 0x42))
          sock.send('seq-2-text')
          sock.send(Buffer.from([0xde, 0xad, 0xbe, 0xef]))
        }
      })
    })

    const received: { type: string; binary?: boolean; data?: string }[] = []
    const localStreams = new Map()
    const fakeTunnelWs = { readyState: WebSocket.OPEN }
    let resolveDone: (() => void) | null = null
    const allFramesDone = new Promise<void>((resolve) => {
      resolveDone = resolve
    })
    const sendJson = (_ws: unknown, msg: { type: string; binary?: boolean; data?: string }) => {
      received.push(msg)
      if (received.filter((m) => m.type === 'rpc.frame').length === 3) {
        resolveDone?.()
      }
    }

    openBridgedRpcStream(
      fakeTunnelWs,
      'stream-fifo',
      `ws://127.0.0.1:${port}`,
      localStreams,
      sendJson
    )
    cleanupCallbacks.push(() => closeAllLocalStreams(localStreams))

    // Buffer a binary frame before open completes to also verify pre-open binary flushing
    handleRpcFrameMessage(
      fakeTunnelWs,
      {
        streamId: 'stream-fifo',
        binary: true,
        data: Buffer.from([0xaa, 0xbb, 0xcc]).toString('base64')
      },
      localStreams,
      sendJson
    )

    await allFramesDone
    const frames = received.filter((m) => m.type === 'rpc.frame')
    expect(frames).toHaveLength(3)
    expect(frames[0]?.binary).toBe(true)
    expect(Buffer.from(frames[0]?.data ?? '', 'base64').length).toBe(64 * 1024)
    expect(frames[1]).toEqual({
      type: 'rpc.frame',
      streamId: 'stream-fifo',
      binary: false,
      data: 'seq-2-text'
    })
    expect(frames[2]?.binary).toBe(true)
    expect(Buffer.from(frames[2]?.data ?? '', 'base64')).toEqual(
      Buffer.from([0xde, 0xad, 0xbe, 0xef])
    )
  })
})
