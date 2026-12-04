#!/usr/bin/env node
/**
 * MMP Probe Worker Agent (zero external dependencies, Node.js 22+).
 * Reverse WebSocket tunnel to MMP Master, live telemetry, CLI/hydrate jobs, and local orcad bridge.
 */
import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { atomicWriteFile, collectTelemetry, executeWorkerJob } from './mmp-worker-jobs.mjs'

const execFileAsync = promisify(execFile)
const WORKER_AGENT_VERSION = '0.4.0'
const SELF_UPDATE_RESTART_EXIT_CODE = 75
const DEFAULT_HEARTBEAT_MS = 10_000
const MAX_PRE_OPEN_FRAMES = 64
const MAX_PRE_OPEN_BYTES = 1024 * 1024
const RUNTIME_HEALTH_TIMEOUT_MS = 15_000

const splitCsv = (raw) =>
  String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
const normalizeMode = (raw) => {
  const m = String(raw || 'auto')
    .trim()
    .toLowerCase()
  return m === 'full' || m === 'probe-only' ? m : 'auto'
}
const safeClose = (ws, code, reason) => {
  try {
    ws?.close(code, reason)
  } catch {}
}

export function parseCliArgs(argv) {
  const e = process.env
  const opts = {
    masterUrl: e.MMP_MASTER_URL || '',
    joinToken: e.MMP_JOIN_TOKEN || '',
    name: e.MMP_WORKER_NAME || '',
    labels: splitCsv(e.MMP_WORKER_LABELS),
    dataDir: e.MMP_WORKER_DATA_DIR || path.join(os.homedir(), '.mmp-worker'),
    orcadEntry: e.MMP_WORKER_ORCAD_ENTRY || '',
    mode: normalizeMode(e.MMP_WORKER_MODE || 'auto'),
    localRpcPort: Number(e.MMP_WORKER_LOCAL_RPC_PORT || 0) || 0,
    heartbeatMs: Number(e.MMP_WORKER_HEARTBEAT_MS || DEFAULT_HEARTBEAT_MS),
    rejoin: false
  }
  const setters = {
    '--master': (v) => (opts.masterUrl = v),
    '--token': (v) => (opts.joinToken = v),
    '--name': (v) => (opts.name = v),
    '--labels': (v) => (opts.labels = splitCsv(v)),
    '--data-dir': (v) => (opts.dataDir = path.resolve(v)),
    '--orcad-entry': (v) => (opts.orcadEntry = path.resolve(v)),
    '--mode': (v) => (opts.mode = normalizeMode(v)),
    '--local-rpc-port': (v) => (opts.localRpcPort = Math.max(0, Number(v) || 0)),
    '--heartbeat-ms': (v) => (opts.heartbeatMs = Math.max(2_000, Number(v) || DEFAULT_HEARTBEAT_MS))
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg in setters && argv[i + 1]) {
      setters[arg](argv[++i])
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

function detectCurrentServerTarget() {
  const { platform, arch } = process
  if ((arch !== 'arm64' && arch !== 'x64') || !['darwin', 'win32', 'linux'].includes(platform)) {
    return null
  }
  if (platform !== 'linux') {
    return `${platform}-${arch}`
  }
  try {
    const header = process.report?.getReport?.()?.header
    return `linux-${arch}-${header && !header.glibcVersionRuntime ? 'musl' : 'glibc'}`
  } catch {
    return `linux-${arch}-glibc`
  }
}

const hashFileSha256 = (filePath) =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    fs.createReadStream(filePath)
      .on('data', (c) => hash.update(c))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })

async function fetchAndExtractTarball(url, expectedSha, tmpTar, destDir) {
  const res = await fetch(url)
  if (!res.ok) {
    return false
  }
  fs.writeFileSync(tmpTar, Buffer.from(await res.arrayBuffer()))
  if ((await hashFileSha256(tmpTar)) !== expectedSha) {
    throw new Error('tarball SHA-256 verification failed')
  }
  fs.mkdirSync(destDir, { recursive: true })
  await execFileAsync('tar', ['-xzf', tmpTar, '-C', destDir], { timeout: 120_000 })
  return true
}

const copyExecutable = (src, dst) => (
  fs.mkdirSync(path.dirname(dst), { recursive: true }),
  fs.writeFileSync(dst, fs.readFileSync(src), { mode: 0o755 }),
  true
)

async function ensureNodeRuntimeForSlot(dataDir, orcadDir, manifest) {
  const markerPath = path.join(orcadDir, '.runtime-node')
  if (!fs.existsSync(markerPath)) {
    return true
  }
  const sha = fs.readFileSync(markerPath, 'utf8').trim()
  const isWin = process.platform === 'win32'
  const targetBin = path.join(dataDir, 'runtimes', `node-${sha}`, isWin ? 'node.exe' : 'bin/node')
  if (!sha || fs.existsSync(targetBin)) {
    return Boolean(sha)
  }
  if ((await hashFileSha256(process.execPath).catch(() => null)) === sha) {
    return copyExecutable(process.execPath, targetBin)
  }
  const nr = manifest?.nodeRuntime
  if (!nr?.url || !nr?.archiveSha256 || isWin) {
    return false
  }
  const ts = Date.now()
  const tmpTar = path.join(dataDir, `.node-${ts}.tar.gz`)
  const tmpDir = path.join(dataDir, `.node-x-${ts}`)
  try {
    const ok = await fetchAndExtractTarball(nr.url, nr.archiveSha256, tmpTar, tmpDir)
    const dir = nr.archive.replace(/\.(?:tar\.gz|tar\.xz|zip)$/, '')
    const bin = path.join(tmpDir, dir, 'bin/node')
    return (
      ok &&
      fs.existsSync(bin) &&
      (await hashFileSha256(bin)) === sha &&
      copyExecutable(bin, targetBin)
    )
  } catch {
    return false
  } finally {
    fs.rmSync(tmpTar, { force: true })
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

async function resolveOrProvisionOrcadEntry(opts, masterUrl) {
  if (opts.mode === 'probe-only') {
    return null
  }
  const candidates = [
    opts.orcadEntry,
    path.join(opts.dataDir, 'orcad/orcad.js'),
    path.join(opts.dataDir, 'orcad-slot/orcad/orcad.js'),
    '/app/out/orcad/orcad.js'
  ]
  const found = candidates.find((p) => p && fs.existsSync(p))
  if (found) {
    return found
  }
  const target = detectCurrentServerTarget()
  const major = Number(process.versions.node.split('.')[0])
  if (!masterUrl || !target || major < 24 || process.platform === 'win32') {
    return null
  }
  const ts = Date.now()
  const tmpTar = path.join(opts.dataDir, `.orcad-${ts}.tar.gz`)
  const staging = path.join(opts.dataDir, `.orcad-stage-${ts}`)
  const finalDir = path.join(opts.dataDir, 'orcad')
  try {
    const q = encodeURIComponent(target)
    const mRes = await fetch(`${masterUrl}/api/cluster/orcad-manifest?target=${q}`)
    const manifest = mRes.ok ? await mRes.json() : null
    if (!manifest?.ok || !manifest.sha256) {
      return null
    }
    const bundleUrl = `${masterUrl}/api/cluster/orcad-bundle.tar.gz?target=${q}`
    const ok = await fetchAndExtractTarball(bundleUrl, manifest.sha256, tmpTar, staging)
    if (!ok || !(await ensureNodeRuntimeForSlot(opts.dataDir, staging, manifest))) {
      return null
    }
    fs.rmSync(finalDir, { recursive: true, force: true })
    fs.renameSync(staging, finalDir)
    const entry = path.join(finalDir, 'orcad.js')
    return fs.existsSync(entry) ? entry : null
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`[mmp-worker] Full orcad provision skipped: ${msg}`)
    return null
  } finally {
    fs.rmSync(tmpTar, { force: true })
    fs.rmSync(staging, { recursive: true, force: true })
  }
}

function readExistingWorkerConfig(opts) {
  const configPath = path.join(opts.dataDir, 'worker-config.json')
  if (opts.rejoin || !fs.existsSync(configPath)) {
    return null
  }
  try {
    const s = JSON.parse(fs.readFileSync(configPath, 'utf8'))
    const matchMaster = !opts.masterUrl || opts.masterUrl === s.masterUrl
    return s.workerId && s.workerToken && s.tunnelUrl && matchMaster ? s : null
  } catch {
    return null
  }
}

const postJson = (url, body, headers = {}) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  })

async function ensureWorkerConfig(opts, runtimeBridge) {
  const existing = readExistingWorkerConfig(opts)
  if (existing) {
    return existing
  }
  if (!opts.masterUrl || !opts.joinToken) {
    throw new Error('Missing --master / MMP_MASTER_URL or --token / MMP_JOIN_TOKEN for join.')
  }
  const res = await postJson(`${opts.masterUrl}/api/cluster/join`, {
    token: opts.joinToken,
    name: opts.name || os.hostname(),
    labels: opts.labels,
    agentVersion: WORKER_AGENT_VERSION,
    runtimeBridge,
    telemetry: await collectTelemetry(opts.dataDir)
  })
  const p = await res.json().catch(() => ({}))
  if (!res.ok || !p.workerId || !p.workerToken) {
    throw new Error(p.message || `Join failed with HTTP ${res.status}`)
  }
  const wsBase = opts.masterUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')
  const config = {
    masterUrl: opts.masterUrl,
    tunnelUrl: p.tunnelUrl || `${wsBase}/api/cluster/worker-tunnel`,
    workerId: p.workerId,
    workerToken: p.workerToken,
    name: p.node?.name || opts.name || os.hostname(),
    joinedAt: Date.now()
  }
  const cfgFile = path.join(opts.dataDir, 'worker-config.json')
  atomicWriteFile(cfgFile, `${JSON.stringify(config, null, 2)}\n`, 0o600)
  console.log(`[mmp-worker] Joined cluster as ${config.workerId} (${config.name})`)
  return config
}

const pickFreeLoopbackPort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      srv.close(() => resolve(typeof addr === 'object' && addr ? addr.port : 17620))
    })
  })

export function buildLocalOrcadSpawnSpec({
  orcadEntry,
  dataDir,
  port,
  runtimeSecret,
  baseEnv = process.env
}) {
  const runtimeDataDir = path.join(dataDir, 'runtime')
  const { MMP_SERVER_FIRST: _a, MMP_DEV_AUTO_AUTH: _b, MMP_PUBLIC_URL: _c, ...rest } = baseEnv
  return {
    runtimeDataDir,
    args: [orcadEntry, '--port', String(port), '--bind', '127.0.0.1', '--no-pairing'],
    env: {
      ...rest,
      ORCA_USER_DATA: runtimeDataDir,
      ORCA_BACKGROUND_LAUNCH: '1',
      MMP_WORKER_RUNTIME: '1',
      MMP_WORKER_RUNTIME_SECRET: runtimeSecret
    }
  }
}

const PROBE_ONLY_RUNTIME = {
  runtimeBridge: 'probe-only',
  getLoopbackWsUrl: () => null,
  getBootstrapTarget: () => null,
  stop: () => {}
}

async function startLocalOrcadIfConfigured(opts, orcadEntry) {
  if (!orcadEntry || !fs.existsSync(orcadEntry)) {
    return PROBE_ONLY_RUNTIME
  }
  const port = opts.localRpcPort || (await pickFreeLoopbackPort())
  const secret = process.env.MMP_WORKER_RUNTIME_SECRET?.trim() || randomBytes(32).toString('hex')
  const spec = buildLocalOrcadSpawnSpec({
    orcadEntry,
    dataDir: opts.dataDir,
    port,
    runtimeSecret: secret
  })
  fs.mkdirSync(spec.runtimeDataDir, { recursive: true })
  const child = spawn(process.execPath, spec.args, {
    env: spec.env,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  child.stderr?.on('data', (c) => process.stderr.write(`[mmp-worker:runtime] ${c}`))
  let exited = false
  child.once('exit', () => (exited = true))
  const deadline = Date.now() + RUNTIME_HEALTH_TIMEOUT_MS
  const headers = { 'X-MMP-Worker-Secret': secret }
  let healthy = false
  while (Date.now() < deadline && !exited && !healthy) {
    healthy = await fetch(`http://127.0.0.1:${port}/api/worker-runtime/health`, { headers }).then(
      (r) => r.ok,
      () => false
    )
    if (!healthy) {
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  if (!healthy) {
    console.warn('[mmp-worker] Local orcad failed health check; running in probe-only mode.')
    if (!child.killed) {
      child.kill('SIGTERM')
    }
    return PROBE_ONLY_RUNTIME
  }
  console.log(`[mmp-worker] Local orcad ready on 127.0.0.1:${port} (full bridge).`)
  const bootstrapTarget = { url: `http://127.0.0.1:${port}/api/worker-runtime/bootstrap`, secret }
  return {
    runtimeBridge: 'full',
    getLoopbackWsUrl: () => `ws://127.0.0.1:${port}`,
    getBootstrapTarget: () => bootstrapTarget,
    stop: () => !child.killed && child.kill('SIGTERM')
  }
}

export function openBridgedRpcStream(ws, streamId, targetUrl, localStreams, sendJson) {
  if (!targetUrl) {
    sendJson(ws, { type: 'rpc.open.err', streamId, message: 'Worker is in probe-only mode.' })
    return
  }
  const localWs = new WebSocket(targetUrl)
  localWs.binaryType = 'arraybuffer'
  const entry = { ws: localWs, ready: false, pending: [], pendingBytes: 0 }
  localStreams.set(streamId, entry)
  localWs.addEventListener('open', () => {
    if (localStreams.get(streamId) !== entry) {
      safeClose(localWs)
      return
    }
    entry.ready = true
    sendJson(ws, { type: 'rpc.open.ok', streamId })
    for (const frame of entry.pending.splice(0)) {
      if (localWs.readyState !== WebSocket.OPEN) {
        break
      }
      localWs.send(frame.binary ? Buffer.from(frame.data, 'base64') : frame.data)
    }
    entry.pendingBytes = 0
  })
  localWs.addEventListener('message', (ev) => {
    const isText = typeof ev.data === 'string'
    if (isText) {
      sendJson(ws, { type: 'rpc.frame', streamId, binary: false, data: ev.data })
      return
    }
    const bytes =
      ev.data instanceof ArrayBuffer
        ? Buffer.from(ev.data)
        : ArrayBuffer.isView(ev.data)
          ? Buffer.from(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength)
          : null
    if (bytes) {
      sendJson(ws, {
        type: 'rpc.frame',
        streamId,
        binary: true,
        data: bytes.toString('base64')
      })
    }
  })
  localWs.addEventListener('close', (ev) => {
    if (localStreams.get(streamId) === entry) {
      localStreams.delete(streamId)
      sendJson(ws, { type: 'rpc.close', streamId, code: ev.code, reason: ev.reason })
    }
  })
  localWs.addEventListener('error', () => {
    if (localStreams.get(streamId) === entry) {
      localStreams.delete(streamId)
      const errMsg = entry.ready
        ? { type: 'rpc.close', streamId, code: 1011, reason: 'Local runtime socket error.' }
        : { type: 'rpc.open.err', streamId, message: 'Failed to reach worker local runtime.' }
      sendJson(ws, errMsg)
    }
  })
}

export function handleRpcFrameMessage(ws, msg, localStreams, sendJson) {
  const entry = localStreams.get(msg.streamId)
  if (!entry) {
    return
  }
  const payload = typeof msg.data === 'string' ? msg.data : ''
  if (!entry.ready || entry.ws.readyState === WebSocket.CONNECTING) {
    const nextBytes = entry.pendingBytes + payload.length
    if (entry.pending.length >= MAX_PRE_OPEN_FRAMES || nextBytes > MAX_PRE_OPEN_BYTES) {
      localStreams.delete(msg.streamId)
      safeClose(entry.ws, 1009, 'Pre-open frame buffer exceeded')
      sendJson(ws, {
        type: 'rpc.close',
        streamId: msg.streamId,
        code: 1009,
        reason: 'Pre-open buffer exceeded'
      })
      return
    }
    entry.pending.push({ binary: Boolean(msg.binary), data: payload })
    entry.pendingBytes = nextBytes
    return
  }
  if (entry.ws.readyState === WebSocket.OPEN) {
    entry.ws.send(msg.binary ? Buffer.from(payload, 'base64') : payload)
  }
}

export function handleRpcCloseMessage(msg, localStreams) {
  const entry = localStreams.get(msg.streamId)
  if (entry) {
    localStreams.delete(msg.streamId)
    safeClose(entry.ws, msg.code || 1000, msg.reason || '')
  }
}

export function closeAllLocalStreams(localStreams) {
  localStreams.forEach((entry) => safeClose(entry.ws, 1001, 'Worker tunnel disconnected'))
  localStreams.clear()
}

export async function handleRpcBootstrapMessage(ws, msg, bootstrapTarget, sendJson) {
  if (!msg.requestId) {
    return
  }
  const fail = (error) =>
    sendJson(ws, { type: 'rpc.bootstrap.result', requestId: msg.requestId, ok: false, error })
  if (!bootstrapTarget) {
    fail('Worker is running in lightweight probe-only mode.')
    return
  }
  try {
    const res = await postJson(
      bootstrapTarget.url,
      {
        clientName: typeof msg.clientName === 'string' ? msg.clientName : 'MMP Web Client',
        ...(typeof msg.endpoint === 'string' && msg.endpoint ? { endpoint: msg.endpoint } : {})
      },
      { 'X-MMP-Worker-Secret': bootstrapTarget.secret }
    )
    const p = await res.json().catch(() => ({}))
    if (!res.ok || !p.ok || !p.offerUrl) {
      fail(p.message || p.error || `Local runtime bootstrap failed (${res.status})`)
      return
    }
    const out = { type: 'rpc.bootstrap.result', requestId: msg.requestId, ok: true }
    for (const k of ['offerUrl', 'endpoint', 'publicKeyB64', 'deviceToken', 'runtimeId']) {
      if (p[k] !== undefined) {
        out[k] = p[k]
      }
    }
    sendJson(ws, out)
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2))
  fs.mkdirSync(opts.dataDir, { recursive: true })
  const masterHint = opts.masterUrl || readExistingWorkerConfig(opts)?.masterUrl || ''
  const orcadEntry = await resolveOrProvisionOrcadEntry(opts, masterHint)
  const localRuntime = await startLocalOrcadIfConfigured(opts, orcadEntry)
  const config = await ensureWorkerConfig(opts, localRuntime.runtimeBridge)
  let [shuttingDown, activeWs, heartbeatTimer, reconnectDelayMs] = [false, null, null, 1_000]
  const localStreams = new Map()
  const sendJson = (ws, msg) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg))
  const shutdown = (exitCode = 0) => {
    if (shuttingDown) {
      return
    }
    shuttingDown = true
    clearInterval(heartbeatTimer)
    closeAllLocalStreams(localStreams)
    safeClose(activeWs, 1000, 'Worker stopping')
    localRuntime.stop()
    process.exit(exitCode)
  }
  process.on('SIGINT', () => shutdown(0))
  process.on('SIGTERM', () => shutdown(0))
  const sendHeartbeat = async (ws) =>
    sendJson(ws, {
      type: 'heartbeat',
      agentVersion: WORKER_AGENT_VERSION,
      runtimeBridge: localRuntime.runtimeBridge,
      telemetry: await collectTelemetry(opts.dataDir)
    })

  const runJob = async (ws, jobId, payload) => {
    sendJson(ws, { type: 'job.started', jobId })
    const ctx = {
      masterUrl: config.masterUrl,
      dataDir: opts.dataDir,
      entryFile: import.meta.filename,
      currentVersion: WORKER_AGENT_VERSION
    }
    const onLog = (chunk) => sendJson(ws, { type: 'job.log', jobId, chunk })
    const out = await executeWorkerJob(ctx, payload, onLog)
    const msg = {
      type: 'job.result',
      jobId,
      ok: out.ok,
      exitCode: out.exitCode,
      telemetry: await collectTelemetry(opts.dataDir)
    }
    if (out.error) {
      msg.error = out.error
    }
    if (out.result) {
      msg.result = out.result
    }
    sendJson(ws, msg)
    if (out.triggerRestart) {
      setTimeout(() => shutdown(SELF_UPDATE_RESTART_EXIT_CODE), 400)
    }
  }

  const onMessage = async (ws, event) => {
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
      await runJob(ws, msg.jobId, msg.payload)
    } else if (msg.type === 'rpc.bootstrap' && msg.requestId) {
      void handleRpcBootstrapMessage(ws, msg, localRuntime.getBootstrapTarget(), sendJson)
    } else if (msg.type === 'rpc.open' && msg.streamId) {
      const rpcUrl = localRuntime.getLoopbackWsUrl()
      openBridgedRpcStream(ws, msg.streamId, rpcUrl, localStreams, sendJson)
    } else if (msg.type === 'rpc.frame' && msg.streamId) {
      handleRpcFrameMessage(ws, msg, localStreams, sendJson)
    } else if (msg.type === 'rpc.close' && msg.streamId) {
      handleRpcCloseMessage(msg, localStreams)
    }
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
      const { workerId, workerToken } = config
      const agentVersion = WORKER_AGENT_VERSION
      const runtimeBridge = localRuntime.runtimeBridge
      sendJson(ws, { type: 'hello', workerId, workerToken, agentVersion, runtimeBridge, telemetry })
    })
    ws.addEventListener('message', (event) => void onMessage(ws, event))
    ws.addEventListener('close', () => {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
      closeAllLocalStreams(localStreams)
      if (!shuttingDown) {
        const delay = reconnectDelayMs
        reconnectDelayMs = Math.min(30_000, reconnectDelayMs * 2)
        console.warn(`[mmp-worker] Disconnected; reconnecting in ${Math.round(delay / 1000)}s...`)
        setTimeout(() => void connect(), delay)
      }
    })
    const onErr = (e) => !shuttingDown && console.warn('[mmp-worker] Tunnel error:', e?.message)
    ws.addEventListener('error', onErr)
  }
  await connect()
}

if (process.argv[1]) {
  let entryPath = path.resolve(process.argv[1])
  try {
    entryPath = fs.realpathSync(process.argv[1])
  } catch {}
  if (import.meta.url === pathToFileURL(entryPath).href) {
    main().catch((err) => {
      console.error('[mmp-worker] Fatal:', err instanceof Error ? err.message : String(err))
      process.exit(1)
    })
  }
}
