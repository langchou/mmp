#!/usr/bin/env node
/**
 * MMP Probe Worker Agent (zero external dependencies, Node.js 22+).
 * Maintains an outbound reverse WebSocket tunnel to MMP Master, reports live telemetry,
 * executes remote agent CLI install/upgrade/self-update jobs, and optionally bridges a
 * local loopback runtime over the multiplexed reverse tunnel.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { atomicWriteFile, collectTelemetry, executeWorkerJob } from './mmp-worker-jobs.mjs'

const WORKER_AGENT_VERSION = '0.2.0'
const SELF_UPDATE_RESTART_EXIT_CODE = 75
const DEFAULT_HEARTBEAT_MS = 10_000

function splitCsv(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function parseCliArgs(argv) {
  const opts = {
    masterUrl: process.env.MMP_MASTER_URL || '',
    joinToken: process.env.MMP_JOIN_TOKEN || '',
    name: process.env.MMP_WORKER_NAME || '',
    labels: splitCsv(process.env.MMP_WORKER_LABELS),
    dataDir: process.env.MMP_WORKER_DATA_DIR || path.join(os.homedir(), '.mmp-worker'),
    orcadEntry: process.env.MMP_WORKER_ORCAD_ENTRY || '',
    heartbeatMs: Number(process.env.MMP_WORKER_HEARTBEAT_MS || DEFAULT_HEARTBEAT_MS),
    rejoin: false
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = argv[i + 1]
    if (arg === '--master' && next) {
      opts.masterUrl = argv[++i]
    } else if (arg === '--token' && next) {
      opts.joinToken = argv[++i]
    } else if (arg === '--name' && next) {
      opts.name = argv[++i]
    } else if (arg === '--labels' && next) {
      opts.labels = splitCsv(argv[++i])
    } else if (arg === '--data-dir' && next) {
      opts.dataDir = path.resolve(argv[++i])
    } else if (arg === '--orcad-entry' && next) {
      opts.orcadEntry = path.resolve(argv[++i])
    } else if (arg === '--heartbeat-ms' && next) {
      opts.heartbeatMs = Math.max(2_000, Number(argv[++i]) || DEFAULT_HEARTBEAT_MS)
    } else if (arg === '--rejoin') {
      opts.rejoin = true
    } else if (arg === '--version' || arg === '-v') {
      console.log(WORKER_AGENT_VERSION)
      process.exit(0)
    }
  }
  opts.masterUrl = opts.masterUrl.replace(/\/+$/, '')
  return opts
}

async function ensureWorkerConfig(opts, runtimeBridge) {
  const configPath = path.join(opts.dataDir, 'worker-config.json')
  if (!opts.rejoin && existsSync(configPath)) {
    try {
      const stored = JSON.parse(readFileSync(configPath, 'utf8'))
      if (
        stored.workerId &&
        stored.workerToken &&
        stored.tunnelUrl &&
        (!opts.masterUrl || opts.masterUrl === stored.masterUrl)
      ) {
        return stored
      }
    } catch {}
  }
  if (!opts.masterUrl || !opts.joinToken) {
    throw new Error(
      'Missing --master / MMP_MASTER_URL or --token / MMP_JOIN_TOKEN for initial join.'
    )
  }
  const response = await fetch(`${opts.masterUrl}/api/cluster/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: opts.joinToken,
      name: opts.name || os.hostname(),
      labels: opts.labels,
      agentVersion: WORKER_AGENT_VERSION,
      runtimeBridge,
      telemetry: await collectTelemetry(opts.dataDir)
    })
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || !payload.workerId || !payload.workerToken) {
    throw new Error(payload.message || `Join failed with HTTP ${response.status}`)
  }
  const config = {
    masterUrl: opts.masterUrl,
    tunnelUrl:
      payload.tunnelUrl ||
      `${opts.masterUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')}/api/cluster/worker-tunnel`,
    workerId: payload.workerId,
    workerToken: payload.workerToken,
    name: payload.node?.name || opts.name || os.hostname(),
    joinedAt: Date.now()
  }
  atomicWriteFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 0o600)
  console.log(`[mmp-worker] Joined cluster as ${config.workerId} (${config.name})`)
  return config
}

function startLocalOrcadIfConfigured(opts) {
  if (!opts.orcadEntry || !existsSync(opts.orcadEntry)) {
    return { runtimeBridge: 'probe-only', getLoopbackWsUrl: () => null, stop: () => {} }
  }
  const runtimeDataDir = path.join(opts.dataDir, 'runtime')
  mkdirSync(runtimeDataDir, { recursive: true })
  const port = Number(process.env.MMP_WORKER_LOCAL_RPC_PORT || 17620)
  const child = spawn(
    process.execPath,
    [
      opts.orcadEntry,
      '--user-data-dir',
      runtimeDataDir,
      '--port',
      String(port),
      '--bind',
      '127.0.0.1',
      '--no-pairing'
    ],
    { env: { ...process.env, ORCA_BACKGROUND_LAUNCH: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }
  )
  child.stderr?.on('data', (chunk) => process.stderr.write(`[mmp-worker:runtime] ${chunk}`))
  return {
    runtimeBridge: 'full',
    getLoopbackWsUrl: () => `ws://127.0.0.1:${port}`,
    stop: () => !child.killed && child.kill('SIGTERM')
  }
}

function openBridgedRpcStream(ws, streamId, targetUrl, localStreams, sendJson) {
  if (!targetUrl) {
    sendJson(ws, {
      type: 'rpc.open.err',
      streamId,
      message: 'Worker is in lightweight probe-only mode.'
    })
    return
  }
  const localWs = new WebSocket(targetUrl)
  localStreams.set(streamId, localWs)
  localWs.addEventListener('open', () => sendJson(ws, { type: 'rpc.open.ok', streamId }))
  localWs.addEventListener('message', async (ev) => {
    const isText = typeof ev.data === 'string'
    const data = isText
      ? ev.data
      : Buffer.from(ev.data instanceof Blob ? await ev.data.arrayBuffer() : ev.data).toString(
          'base64'
        )
    sendJson(ws, { type: 'rpc.frame', streamId, binary: !isText, data })
  })
  localWs.addEventListener('close', (ev) => {
    localStreams.delete(streamId)
    sendJson(ws, { type: 'rpc.close', streamId, code: ev.code, reason: ev.reason })
  })
  localWs.addEventListener('error', () => {
    localStreams.delete(streamId)
    sendJson(ws, {
      type: 'rpc.open.err',
      streamId,
      message: 'Failed to reach worker local runtime.'
    })
  })
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2))
  mkdirSync(opts.dataDir, { recursive: true })
  const localRuntime = startLocalOrcadIfConfigured(opts)
  const config = await ensureWorkerConfig(opts, localRuntime.runtimeBridge)
  let shuttingDown = false
  let activeWs = null
  let heartbeatTimer = null
  let reconnectDelayMs = 1_000
  const localStreams = new Map()
  const sendJson = (ws, msg) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg))

  const shutdown = (exitCode = 0) => {
    if (shuttingDown) {
      return
    }
    shuttingDown = true
    clearInterval(heartbeatTimer)
    for (const sock of localStreams.values()) {
      try {
        sock.close()
      } catch {}
    }
    localStreams.clear()
    try {
      activeWs?.close(1000, 'Worker stopping')
    } catch {}
    localRuntime.stop()
    process.exit(exitCode)
  }
  process.on('SIGINT', () => shutdown(0))
  process.on('SIGTERM', () => shutdown(0))

  const sendHeartbeat = async (ws) => {
    sendJson(ws, {
      type: 'heartbeat',
      agentVersion: WORKER_AGENT_VERSION,
      runtimeBridge: localRuntime.runtimeBridge,
      telemetry: await collectTelemetry(opts.dataDir)
    })
  }

  const connect = async () => {
    if (shuttingDown) {
      return
    }
    const telemetry = await collectTelemetry(opts.dataDir)
    const ws = new WebSocket(config.tunnelUrl)
    activeWs = ws
    ws.addEventListener('open', () => {
      reconnectDelayMs = 1_000
      sendJson(ws, {
        type: 'hello',
        workerId: config.workerId,
        workerToken: config.workerToken,
        agentVersion: WORKER_AGENT_VERSION,
        runtimeBridge: localRuntime.runtimeBridge,
        telemetry
      })
    })
    ws.addEventListener('message', async (event) => {
      let msg
      try {
        msg = JSON.parse(String(event.data))
      } catch {
        return
      }
      if (msg.type === 'hello.ok') {
        console.log(`[mmp-worker] Connected to Master (${config.masterUrl}) as ${config.workerId}`)
        clearInterval(heartbeatTimer)
        heartbeatTimer = setInterval(() => void sendHeartbeat(ws), opts.heartbeatMs)
      } else if (msg.type === 'ping') {
        await sendHeartbeat(ws)
      } else if (msg.type === 'job.dispatch' && msg.jobId && msg.payload) {
        sendJson(ws, { type: 'job.started', jobId: msg.jobId })
        const outcome = await executeWorkerJob(
          {
            masterUrl: config.masterUrl,
            dataDir: opts.dataDir,
            entryFile: import.meta.filename,
            currentVersion: WORKER_AGENT_VERSION
          },
          msg.payload,
          (chunk) => sendJson(ws, { type: 'job.log', jobId: msg.jobId, chunk })
        )
        sendJson(ws, {
          type: 'job.result',
          jobId: msg.jobId,
          ok: outcome.ok,
          exitCode: outcome.exitCode,
          ...(outcome.error ? { error: outcome.error } : {}),
          ...(outcome.result ? { result: outcome.result } : {}),
          telemetry: await collectTelemetry(opts.dataDir)
        })
        if (outcome.triggerRestart) {
          setTimeout(() => shutdown(SELF_UPDATE_RESTART_EXIT_CODE), 400)
        }
      } else if (msg.type === 'rpc.open' && msg.streamId) {
        openBridgedRpcStream(
          ws,
          msg.streamId,
          localRuntime.getLoopbackWsUrl(),
          localStreams,
          sendJson
        )
      } else if (msg.type === 'rpc.frame' && msg.streamId) {
        const localWs = localStreams.get(msg.streamId)
        if (localWs?.readyState === WebSocket.OPEN) {
          localWs.send(msg.binary ? Buffer.from(msg.data, 'base64') : msg.data)
        }
      } else if (msg.type === 'rpc.close' && msg.streamId) {
        const localWs = localStreams.get(msg.streamId)
        if (localWs) {
          localStreams.delete(msg.streamId)
          try {
            localWs.close(msg.code || 1000, msg.reason || '')
          } catch {}
        }
      }
    })
    ws.addEventListener('close', () => {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
      if (shuttingDown) {
        return
      }
      const delay = reconnectDelayMs
      reconnectDelayMs = Math.min(30_000, reconnectDelayMs * 2)
      console.warn(
        `[mmp-worker] Tunnel disconnected; reconnecting in ${Math.round(delay / 1000)}s...`
      )
      setTimeout(() => void connect(), delay)
    })
    ws.addEventListener('error', (err) => {
      if (!shuttingDown) {
        console.warn('[mmp-worker] Tunnel error:', err?.message || 'connection failed')
      }
    })
  }
  await connect()
}

main().catch((error) => {
  console.error('[mmp-worker] Fatal error:', error instanceof Error ? error.message : String(error))
  process.exit(1)
})
