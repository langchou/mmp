/**
 * Telemetry, agent CLI inventory, remote CLI install/upgrade, and Git worktree hydration
 * for the standalone MMP Probe Worker (zero external dependencies, Node.js 22+).
 */
import { execFile, spawn } from 'node:child_process'
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'
import * as fs from 'node:fs'
import { readFile, statfs } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const IS_WIN = process.platform === 'win32'
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const sha256Utf8 = (s) => createHash('sha256').update(s, 'utf8').digest('hex')
const mtimeSec = (p) => Math.floor(fs.statSync(p).mtimeMs)
const errMsg = (err) => (err instanceof Error ? err.message : String(err))
const listSubdirs = (d) =>
  fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()) : []

// Format: id;;name;;binary;;posixInstall;;posixUpgrade;;winPs1Url;;winUpgrade
const AGENT_CATALOG = [
  'claude;;Claude Code;;claude;;curl -fsSL https://claude.ai/install.sh | bash;;claude update;;https://claude.ai/install.ps1;;claude update',
  'codex;;Codex CLI;;codex;;curl -fsSL https://chatgpt.com/codex/install.sh | sh;;codex update || npm install -g @openai/codex@latest;;https://chatgpt.com/codex/install.ps1;;codex update',
  'antigravity;;Antigravity (agy);;agy;;curl -fsSL https://antigravity.google/cli/install.sh | bash;;agy update;;https://antigravity.google/cli/install.ps1;;agy update',
  'opencode;;OpenCode;;opencode;;curl -fsSL https://opencode.ai/install | bash;;opencode upgrade;;;;',
  'cursor;;Cursor Agent;;cursor-agent;;curl https://cursor.com/install -fsS | bash;;cursor-agent update;;;;',
  'copilot;;GitHub Copilot CLI;;copilot;;curl -fsSL https://gh.io/copilot-install | bash;;copilot update;;;;',
  'kimi;;Kimi Code;;kimi;;curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash;;kimi update --yes;;;;',
  'goose;;Goose;;goose;;curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh | bash;;goose update;;https://raw.githubusercontent.com/aaif-goose/goose/main/download_cli.ps1;;',
  'qwen-code;;Qwen Code;;qwen;;curl -fsSL https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh | bash;;qwen update || npm install -g @qwen-code/qwen-code@latest;;https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.ps1;;',
  'codebuddy;;CodeBuddy;;codebuddy;;npm install -g @tencent-ai/codebuddy-code;;codebuddy update || npm install -g @tencent-ai/codebuddy-code@latest;;;;',
  'dsh;;DeepSeek Harness;;dsh;;npm install -g @deepseek-ai/dsh;;npm install -g @deepseek-ai/dsh@latest;;;;',
  'kilo;;Kilo CLI;;kilo;;curl -fsSL https://kilo.ai/cli/install | bash;;kilo upgrade;;;;',
  'droid;;Droid;;droid;;curl -fsSL https://app.factory.ai/cli | sh;;curl -fsSL https://app.factory.ai/cli | sh;;;;',
  'cline;;Cline;;cline;;npm install -g cline;;npm install -g cline@latest;;;;',
  'aug;;Auggie;;auggie;;npm install -g @augmentcode/auggie;;npm install -g @augmentcode/auggie@latest;;;;',
  'grok;;Grok CLI;;grok;;npm install -g @xai-official/grok;;grok update;;;;',
  'kiro;;Kiro CLI;;kiro-cli;;curl -fsSL https://cli.kiro.dev/install | bash;;curl -fsSL https://cli.kiro.dev/install | bash;;;;',
  'hermes;;Hermes Agent;;hermes;;curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash;;hermes update;;;;',
  'devin;;Devin CLI;;devin;;curl -fsSL https://cli.devin.ai/install.sh | bash;;curl -fsSL https://cli.devin.ai/install.sh | bash;;https://cli.devin.ai/install.ps1;;',
  'mimo-code;;MiMo Code;;mimo;;curl -fsSL https://mimo.xiaomi.com/install | bash;;mimo upgrade;;https://mimo.xiaomi.com/install.ps1;;'
].map((row) => {
  const [id, name, binary, pi, pu, wp, wu] = row.split(';;')
  const wi = wp && `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "irm ${wp} | iex"`
  return {
    id,
    name,
    binary,
    posixInstall: pi || null,
    posixUpgrade: pu || null,
    winInstall: wi || null,
    winUpgrade: wu || pu || null
  }
})
const AGENT_ALIASES = {
  agy: 'antigravity',
  'claude-code': 'claude',
  auggie: 'aug',
  qwen: 'qwen-code'
}

export function atomicWriteFile(filePath, content, mode = 0o600) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  try {
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode })
    if (!IS_WIN) {
      fs.chmodSync(tmp, mode)
    }
    fs.renameSync(tmp, filePath)
  } catch (err) {
    fs.rmSync(tmp, { force: true })
    throw err
  }
}

export function buildSearchDirs() {
  const home = os.homedir()
  const envPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  const rel = IS_WIN
    ? ['.local/bin', 'AppData/Roaming/npm', '.cargo/bin']
    : ['.local/bin', '.npm-global/bin', '.bun/bin', '.cargo/bin']
  const sys = IS_WIN ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
  return [...new Set([...envPath, ...rel.map((d) => path.join(home, d)), ...sys])]
}

function findBinary(binary, dirs) {
  const names = IS_WIN ? [`${binary}.exe`, `${binary}.cmd`, `${binary}.bat`, binary] : [binary]
  const mode = IS_WIN ? fs.constants.F_OK : fs.constants.X_OK
  for (const dir of dirs) {
    for (const name of names) {
      const p = path.join(dir, name)
      try {
        fs.accessSync(p, mode)
        if (fs.statSync(p).isFile()) {
          return p
        }
      } catch {}
    }
  }
  return null
}

function extractVersion(output) {
  const m = output.match(/v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/)
  const first = output.split(/\r?\n/).find((l) => l.trim())
  return m?.[1] || (first ? first.trim().slice(0, 48) : null)
}

export async function probeClis() {
  const dirs = buildSearchDirs()
  const env = { ...process.env, CI: '1', NO_COLOR: '1' }
  const opts = { timeout: 3_500, maxBuffer: 64 * 1024, env }
  return Promise.all(
    AGENT_CATALOG.map(async ({ id, name, binary }) => {
      const binPath = findBinary(binary, dirs)
      const version = binPath
        ? await execFileAsync(binPath, ['--version'], opts)
            .then((r) => extractVersion(`${r.stdout}\n${r.stderr}`))
            .catch(() => null)
        : null
      return { id, name, binary, installed: Boolean(binPath), version, path: binPath }
    })
  )
}

async function scanCachedRepos(dataDir) {
  const reposDir = path.join(dataDir, 'cluster-repos')
  return Promise.all(
    listSubdirs(reposDir).map(async ({ name: slug }) => {
      const localPath = path.join(reposDir, slug)
      const args = ['-C', localPath, 'config', '--get', 'remote.origin.url']
      const gitUrl = await execFileAsync('git', args, { timeout: 2_000, maxBuffer: 16 * 1024 })
        .then((r) => r.stdout.trim() || null)
        .catch(() => null)
      return { slug, gitUrl, localPath, updatedAt: mtimeSec(localPath) }
    })
  )
}

function scanWorktrees(dataDir) {
  const items = []
  const root = path.join(dataDir, 'cluster-worktrees')
  try {
    for (const r of listSubdirs(root)) {
      const sub = path.join(root, r.name)
      for (const w of listSubdirs(sub)) {
        const p = path.join(sub, w.name)
        items.push({ repoSlug: r.name, name: w.name, path: p, updatedAt: mtimeSec(p) })
      }
    }
  } catch {}
  return items.sort((a, b) => b.updatedAt - a.updatedAt)
}

async function sampleCpuUsedPct() {
  const sum = () => {
    let [idle, total] = [0, 0]
    for (const { times: t } of os.cpus()) {
      idle += t.idle
      total += t.user + t.nice + t.sys + t.idle + t.irq
    }
    return [idle, total]
  }
  const [i1, t1] = sum()
  if (t1 <= 0) {
    return null
  }
  await new Promise((r) => setTimeout(r, 200))
  const [i2, t2] = sum()
  const d = t2 - t1
  const pct = d > 0 ? Math.min(100, Math.max(0, ((d - (i2 - i1)) / d) * 100)) : -1
  return pct >= 0 ? Math.round(pct * 10) / 10 : null
}

async function readMemoryStats() {
  const totalBytes = os.totalmem()
  let avail = os.freemem()
  try {
    if (process.platform === 'darwin') {
      const txt = (await execFileAsync('vm_stat', [], { timeout: 2_000 })).stdout
      const ps = Number(txt.match(/page size of (\d+) bytes/i)?.[1] || 4096)
      const pages = ['Pages free', 'Pages inactive', 'Pages speculative'].reduce(
        (s, k) => s + Number(txt.match(new RegExp(`${k}:\\s+(\\d+)`, 'i'))?.[1] || 0),
        0
      )
      avail = pages > 0 && ps > 0 ? Math.max(avail, pages * ps) : avail
    } else if (process.platform === 'linux') {
      const kb = Number(
        (await readFile('/proc/meminfo', 'utf8')).match(/^MemAvailable:\s+(\d+)\s+kB/m)?.[1] || 0
      )
      avail = kb > 0 ? kb * 1024 : avail
    }
  } catch {}
  const availableBytes = Math.min(totalBytes, Math.max(0, avail))
  return { totalBytes, availableBytes, usedBytes: Math.max(0, totalBytes - availableBytes) }
}

export async function collectTelemetry(dataDir) {
  const diskMountPath = fs.existsSync(dataDir) ? dataDir : os.homedir()
  const disk = await statfs(diskMountPath)
    .then((s) => ({ t: Number(s.blocks) * Number(s.bsize), f: Number(s.bavail) * Number(s.bsize) }))
    .catch(() => ({ t: null, f: null }))
  const [cpuUsedPct, mem, installedClis, cachedRepos] = await Promise.all([
    sampleCpuUsedPct(),
    readMemoryStats(),
    probeClis(),
    scanCachedRepos(dataDir)
  ])
  const worktrees = scanWorktrees(dataDir)
  const [l1, l5, l15] = os.loadavg()
  const rl = (v) => (IS_WIN || !Number.isFinite(v) ? null : Math.round(v * 100) / 100)
  return {
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpuCores: Math.max(1, os.cpus().length),
    cpuUsedPct,
    loadAvg1m: rl(l1),
    loadAvg5m: rl(l5),
    loadAvg15m: rl(l15),
    memTotalBytes: mem.totalBytes,
    memFreeBytes: mem.availableBytes,
    memAvailableBytes: mem.availableBytes,
    memUsedBytes: mem.usedBytes,
    diskTotalBytes: disk.t,
    diskFreeBytes: disk.f,
    diskUsedBytes: disk.t !== null && disk.f !== null ? Math.max(0, disk.t - disk.f) : null,
    diskMountPath,
    uptimeSeconds: Math.floor(os.uptime()),
    activeWorkspaces: worktrees.length,
    installedClis,
    cachedRepos,
    worktrees,
    collectedAt: Date.now()
  }
}

function runShellCommand(command, onLog) {
  const env = {
    ...process.env,
    PATH: buildSearchDirs().join(path.delimiter),
    CI: '1',
    NO_COLOR: '1'
  }
  const args = IS_WIN
    ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command]
    : ['-lc', command]
  return new Promise((resolve) => {
    const child = spawn(IS_WIN ? 'powershell.exe' : '/bin/sh', args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      onLog('Command timed out; terminating.')
      child.kill('SIGTERM')
    }, 600_000)
    const pipe = (c) => onLog(c.toString('utf8'))
    const done = (code) => (clearTimeout(timer), resolve({ ok: code === 0, exitCode: code }))
    child.stdout?.on('data', pipe)
    child.stderr?.on('data', pipe)
    child.on('error', (err) => (onLog(`Spawn error: ${err.message}`), done(1)))
    child.on('close', (code) => done(timedOut ? 124 : (code ?? 1)))
  })
}

function sanitizeToken(raw, allowSlash = false) {
  const re = allowSlash ? /[^a-zA-Z0-9._/-]+/g : /[^a-z0-9._-]+/g
  const base = String(raw || '').trim()
  const cleaned = (allowSlash ? base.replace(/\.\.+/g, '-') : base.toLowerCase())
    .replace(re, '-')
    .replace(/^[-/]+|[-/]+$/g, '')
    .slice(0, allowSlash ? 80 : 64)
  return cleaned || (allowSlash ? `task-${Date.now()}` : 'workspace')
}

async function runGit(args, onLog) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  const { stdout, stderr } = await execFileAsync('git', args, {
    timeout: 300_000,
    maxBuffer: 4 * 1024 * 1024,
    env
  })
  if (stdout.trim()) {
    onLog(stdout)
  }
  if (stderr.trim()) {
    onLog(stderr)
  }
}

const gitRefExists = (repoPath, ref) =>
  execFileAsync('git', ['-C', repoPath, 'rev-parse', '--verify', '--quiet', ref], {
    timeout: 5_000
  })
    .then(() => true)
    .catch(() => false)

async function hydrateWorkspace(dataDir, payload, onLog) {
  const slug = sanitizeToken(payload.projectName)
  const branchName = sanitizeToken(payload.branchName, true)
  const baseBranch = sanitizeToken(payload.baseBranch || 'main', true)
  const repoPath = path.join(dataDir, 'cluster-repos', slug)
  const worktreePath = path.join(dataDir, 'cluster-worktrees', slug, sanitizeToken(branchName))
  fs.mkdirSync(path.dirname(repoPath), { recursive: true })
  fs.mkdirSync(path.dirname(worktreePath), { recursive: true })
  const hasGit = fs.existsSync(path.join(repoPath, '.git'))
  onLog(hasGit ? `Fetching updates for ${repoPath}...` : `Cloning ${payload.gitUrl}...`)
  const syncArgs = hasGit
    ? ['-C', repoPath, 'fetch', '--all', '--prune']
    : ['clone', '--', payload.gitUrl, repoPath]
  await runGit(syncArgs, onLog)
  let resolvedBase = 'HEAD'
  const baseCandidates = [`origin/${baseBranch}`, baseBranch, 'origin/main', 'main', 'HEAD']
  for (const ref of [...baseCandidates.slice(0, 4), 'origin/master', 'master', 'HEAD']) {
    if (await gitRefExists(repoPath, ref)) {
      resolvedBase = ref
      break
    }
  }
  if (!fs.existsSync(worktreePath)) {
    const exists = await gitRefExists(repoPath, `refs/heads/${branchName}`)
    const args = exists
      ? ['-C', repoPath, 'worktree', 'add', worktreePath, branchName]
      : ['-C', repoPath, 'worktree', 'add', '-b', branchName, worktreePath, resolvedBase]
    onLog(`Creating worktree at ${worktreePath} (${branchName} from ${resolvedBase})...`)
    await runGit(args, onLog)
  }
  return { repoPath, worktreePath, branchName, baseBranch: resolvedBase }
}

function decodeBase64Strict(raw) {
  const n = String(raw || '')
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  if (!n || !/^[A-Za-z0-9+/]+=*$/.test(n)) {
    return null
  }
  const b = Buffer.from(n.padEnd(Math.ceil(n.length / 4) * 4, '='), 'base64')
  return b.length > 0 ? b : null
}

function parseEd25519PublicKey(raw) {
  const s = String(raw || '').trim()
  if (!s) {
    return null
  }
  try {
    const dec = s.includes('BEGIN PUBLIC KEY') ? null : decodeBase64Strict(s)
    const der = dec?.length === 32 ? Buffer.concat([ED25519_SPKI_PREFIX, dec]) : dec
    const keyObj = s.includes('BEGIN PUBLIC KEY')
      ? createPublicKey(s)
      : der
        ? createPublicKey({ key: der, format: 'der', type: 'spki' })
        : null
    return keyObj?.asymmetricKeyType === 'ed25519'
      ? { keyObj, base64: keyObj.export({ format: 'der', type: 'spki' }).toString('base64') }
      : null
  } catch {
    return null
  }
}

function readPinnedSigningKey(dataDir, contextKey) {
  const direct = String(contextKey || process.env.MMP_WORKER_SIGNING_PUBKEY || '').trim()
  if (direct || !dataDir) {
    return direct || null
  }
  try {
    const raw = fs.readFileSync(path.join(dataDir, 'worker-config.json'), 'utf8')
    const k = JSON.parse(raw)?.trustedSigningPublicKey
    return typeof k === 'string' ? k.trim() || null : null
  } catch {
    return null
  }
}

export function verifyManifestEd25519Signature(manifest, pinnedPublicKey = null) {
  const sigRaw = manifest?.signing?.signature || manifest?.signature || ''
  const pubRaw = manifest?.signing?.publicKey || manifest?.publicKey || ''
  const pinned = pinnedPublicKey ? parseEd25519PublicKey(pinnedPublicKey) : null
  if (pinnedPublicKey && !pinned) {
    throw new Error('Pinned trustedSigningPublicKey is not a valid Ed25519 public key.')
  }
  if (!pinned && process.env.MMP_WORKER_REQUIRE_SIGNATURE !== '1' && !sigRaw && !pubRaw) {
    return { verified: false, key: null }
  }
  const manifestKey = pubRaw ? parseEd25519PublicKey(pubRaw) : null
  if (pinned && pubRaw && manifestKey?.base64 !== pinned.base64) {
    throw new Error('Manifest signing public key mismatch against pinned trustedSigningPublicKey.')
  }
  const verifyKey = pinned || manifestKey
  const sigBuf = decodeBase64Strict(sigRaw)
  const ver = typeof manifest?.version === 'string' ? manifest.version : ''
  if (!verifyKey || sigBuf?.length !== 64 || !ver) {
    throw new Error('Worker manifest is missing a valid Ed25519 signature.')
  }
  const msg = `mmp-worker-manifest-v1\n${ver}\n${manifest.sha256.toLowerCase()}\n${manifest.jobsSha256.toLowerCase()}`
  if (!verify(null, Buffer.from(msg, 'utf8'), verifyKey.keyObj, sigBuf)) {
    throw new Error('Worker manifest Ed25519 signature verification failed.')
  }
  return { verified: true, key: verifyKey.base64 }
}

async function performSelfUpdate(ctx, onLog) {
  const { masterUrl, entryFile, currentVersion, dataDir, trustedSigningPublicKey } = ctx
  onLog(`Checking worker manifest from ${masterUrl}/api/cluster/worker-manifest...`)
  const mRes = await fetch(`${masterUrl}/api/cluster/worker-manifest`)
  if (!mRes.ok) {
    throw new Error(`Manifest fetch failed (HTTP ${mRes.status})`)
  }
  const manifest = await mRes.json()
  const isSha = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v)
  if (!isSha(manifest.sha256) || !isSha(manifest.jobsSha256)) {
    throw new Error('Worker manifest missing valid sha256 or jobsSha256 digest.')
  }
  const pinnedKey = readPinnedSigningKey(dataDir, trustedSigningPublicKey)
  if (verifyManifestEd25519Signature(manifest, pinnedKey).verified) {
    onLog(`Verified Ed25519 manifest signature (${pinnedKey ? 'pinned' : 'manifest-key'}).`)
  }
  const [aRes, jRes] = await Promise.all([
    fetch(`${masterUrl}/api/cluster/worker-agent.mjs`),
    fetch(`${masterUrl}/api/cluster/worker-jobs.mjs`)
  ])
  if (!aRes.ok || !jRes.ok) {
    throw new Error(`Bundle fetch failed (agent=${aRes.status}, jobs=${jRes.status})`)
  }
  const [agentSrc, jobsSrc] = await Promise.all([aRes.text(), jRes.text()])
  const [actualSha, jobsSha] = [sha256Utf8(agentSrc), sha256Utf8(jobsSrc)]
  if (actualSha !== manifest.sha256.toLowerCase()) {
    throw new Error(`SHA-256 mismatch (expected ${manifest.sha256}, got ${actualSha})`)
  }
  if (jobsSha !== manifest.jobsSha256.toLowerCase()) {
    throw new Error(
      `Jobs module SHA-256 mismatch (expected ${manifest.jobsSha256}, got ${jobsSha})`
    )
  }
  onLog(`Verified mmp-worker v${manifest.version} (${actualSha.slice(0, 12)}). Applying update...`)
  atomicWriteFile(path.join(path.dirname(entryFile), 'mmp-worker-jobs.mjs'), jobsSrc, 0o644)
  atomicWriteFile(entryFile, agentSrc, 0o755)
  onLog('Update written cleanly. Scheduling probe restart...')
  return { previousVersion: currentVersion, updatedVersion: manifest.version, sha256: actualSha }
}

export async function executeWorkerJob(context, payload, onLog) {
  const { kind } = payload
  if (kind === 'cli-install' || kind === 'cli-upgrade') {
    const id = AGENT_ALIASES[payload.agentId] || payload.agentId
    const entry = AGENT_CATALOG.find((i) => i.id === id)
    const key = `${IS_WIN ? 'win' : 'posix'}${kind === 'cli-install' ? 'Install' : 'Upgrade'}`
    const cmd = entry?.[key]
    if (!entry || !cmd) {
      return { ok: false, exitCode: 1, error: `Unsupported CLI "${payload.agentId}"` }
    }
    onLog(`$ ${cmd}`)
    const out = await runShellCommand(cmd, onLog)
    const m = (await probeClis()).find((c) => c.id === entry.id)
    const err = out.ok ? {} : { error: `${entry.name} ${kind} failed (exit ${out.exitCode})` }
    const result = {
      agentId: entry.id,
      installed: Boolean(m?.installed),
      version: m?.version || null,
      path: m?.path || null
    }
    return { ok: out.ok, exitCode: out.exitCode, ...err, result }
  }
  if (kind === 'cli-upgrade-all') {
    const [upgraded, failed] = [[], []]
    for (const cli of (await probeClis()).filter((c) => c.installed)) {
      const entry = AGENT_CATALOG.find((i) => i.id === cli.id)
      const cmd = IS_WIN ? entry?.winUpgrade : entry?.posixUpgrade
      if (!entry || !cmd) {
        continue
      }
      onLog(`\n=== Upgrading ${entry.name} (${cli.version || 'unknown'}) ===\n$ ${cmd}`)
      const out = await runShellCommand(cmd, onLog)
      ;(out.ok ? upgraded : failed).push({ id: entry.id, exitCode: out.exitCode, version: null })
    }
    const refreshed = await probeClis()
    upgraded.forEach((u) => (u.version = refreshed.find((c) => c.id === u.id)?.version || null))
    const err = failed.length
      ? { error: `Failed to upgrade: ${failed.map((f) => f.id).join(', ')}` }
      : {}
    return {
      ok: !failed.length,
      exitCode: failed.length ? 1 : 0,
      ...err,
      result: { upgraded, failed }
    }
  }
  try {
    if (kind === 'workspace-hydrate') {
      return {
        ok: true,
        exitCode: 0,
        result: await hydrateWorkspace(context.dataDir, payload, onLog)
      }
    }
    if (kind === 'worker-self-update') {
      return {
        ok: true,
        exitCode: 0,
        result: await performSelfUpdate(context, onLog),
        triggerRestart: true
      }
    }
  } catch (err) {
    return { ok: false, exitCode: 1, error: errMsg(err) }
  }
  return { ok: false, exitCode: 1, error: `Unsupported job kind: ${kind}` }
}

export async function enrollWorker(opts) {
  const masterUrl = String(opts.masterUrl || '').replace(/\/+$/, '')
  const joinToken = String(opts.joinToken || '').trim()
  const dataDir = path.resolve(opts.dataDir || path.join(os.homedir(), '.mmp-worker'))
  if (!masterUrl || !joinToken) {
    throw new Error('Missing --master / MMP_MASTER_URL or --token / MMP_JOIN_TOKEN for enrollment.')
  }
  const rawPub = String(
    opts.signingPubkey ||
      opts.trustedSigningPublicKey ||
      process.env.MMP_WORKER_SIGNING_PUBKEY ||
      ''
  ).trim()
  const explicitKey = rawPub ? parseEd25519PublicKey(rawPub) : null
  if (rawPub && !explicitKey) {
    throw new Error('Invalid --signing-pubkey value (expected base64 Ed25519 public key).')
  }
  fs.mkdirSync(dataDir, { recursive: true })
  const src = opts.agentVersion
    ? ''
    : await readFile(path.join(import.meta.dirname, 'mmp-worker.mjs'), 'utf8').catch(() => '')
  const agentVersion =
    opts.agentVersion || src.match(/const WORKER_AGENT_VERSION = ['"]([^'"]+)['"]/)?.[1] || '0.3.0'
  const body = {
    token: joinToken,
    name: opts.name || os.hostname(),
    labels: opts.labels || [],
    agentVersion,
    runtimeBridge: opts.mode === 'full' ? 'full' : 'probe-only',
    telemetry: await collectTelemetry(dataDir)
  }
  const res = await fetch(`${masterUrl}/api/cluster/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const p = await res.json().catch(() => ({}))
  if (!res.ok || !p.workerId || !p.workerToken) {
    throw new Error(p.message || `Join failed with HTTP ${res.status}`)
  }
  const tofuKey = parseEd25519PublicKey(p.signing?.publicKey || p.publicKey || '')
  const trustedSigningPublicKey = explicitKey?.base64 || tofuKey?.base64 || null
  const wsBase = masterUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')
  const config = {
    masterUrl,
    tunnelUrl: p.tunnelUrl || `${wsBase}/api/cluster/worker-tunnel`,
    workerId: p.workerId,
    workerToken: p.workerToken,
    name: p.node?.name || opts.name || os.hostname(),
    ...(trustedSigningPublicKey ? { trustedSigningPublicKey } : {}),
    joinedAt: Date.now()
  }
  atomicWriteFile(path.join(dataDir, 'worker-config.json'), `${JSON.stringify(config, null, 2)}\n`)
  return config
}

async function runEnrollCli(argv) {
  const split = (v) =>
    String(v || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  const e = process.env
  const opts = {
    masterUrl: e.MMP_MASTER_URL || '',
    joinToken: e.MMP_JOIN_TOKEN || '',
    name: e.MMP_WORKER_NAME || '',
    labels: split(e.MMP_WORKER_LABELS),
    dataDir: e.MMP_WORKER_DATA_DIR || path.join(os.homedir(), '.mmp-worker'),
    mode: e.MMP_WORKER_MODE || 'auto',
    signingPubkey: e.MMP_WORKER_SIGNING_PUBKEY || ''
  }
  const flags = {
    '--master': 'masterUrl',
    '--token': 'joinToken',
    '--name': 'name',
    '--mode': 'mode',
    '--signing-pubkey': 'signingPubkey'
  }
  for (let i = 0; i < argv.length - 1; i += 1) {
    const a = argv[i]
    if (flags[a]) {
      opts[flags[a]] = argv[++i]
    } else if (a === '--labels') {
      opts.labels = split(argv[++i])
    } else if (a === '--data-dir') {
      opts.dataDir = path.resolve(argv[++i])
    }
  }
  const config = await enrollWorker(opts)
  console.log(`[mmp-worker] Enrolled as ${config.workerId} (${config.name})`)
}

const realPath = (p) => {
  try {
    return fs.realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}
if (
  process.argv[1] &&
  realPath(process.argv[1]) === realPath(import.meta.filename) &&
  process.argv.includes('--enroll')
) {
  runEnrollCli(process.argv.slice(2)).catch((err) => {
    console.error('[mmp-worker] Enrollment failed:', errMsg(err))
    process.exit(1)
  })
}
