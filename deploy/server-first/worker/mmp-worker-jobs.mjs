/**
 * Telemetry, agent CLI inventory, remote CLI install/upgrade, and Git worktree hydration
 * for the standalone MMP Probe Worker (zero external dependencies, Node.js 22+).
 */
import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import * as fs from 'node:fs'
import { readFile, statfs } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const IS_WIN = process.platform === 'win32'
const CLI_VERSION_TIMEOUT_MS = 3_500
const CLI_JOB_TIMEOUT_MS = 10 * 60_000
const GIT_TIMEOUT_MS = 5 * 60_000

// Format: id;;name;;binary;;posixInstall;;posixUpgrade;;winPs1Url;;winUpgrade
const AGENT_CATALOG_ROWS = [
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
]

const AGENT_CATALOG = AGENT_CATALOG_ROWS.map((row) => {
  const [id, name, binary, posixInstall, posixUpgrade, winPs1, winUpgrade] = row.split(';;')
  const winInstall = winPs1
    ? `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "irm ${winPs1} | iex"`
    : null
  return {
    id,
    name,
    binary,
    posixInstall: posixInstall || null,
    posixUpgrade: posixUpgrade || null,
    winInstall,
    winUpgrade: winUpgrade || posixUpgrade || null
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
      const candidate = path.join(dir, name)
      try {
        fs.accessSync(candidate, mode)
        if (fs.statSync(candidate).isFile()) {
          return candidate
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
  const probeEnv = { ...process.env, CI: '1', NO_COLOR: '1' }
  return Promise.all(
    AGENT_CATALOG.map(async ({ id, name, binary }) => {
      const binPath = findBinary(binary, dirs)
      let version = null
      if (binPath) {
        try {
          const r = await execFileAsync(binPath, ['--version'], {
            timeout: CLI_VERSION_TIMEOUT_MS,
            maxBuffer: 64 * 1024,
            env: probeEnv
          })
          version = extractVersion(`${r.stdout}\n${r.stderr}`)
        } catch {}
      }
      return { id, name, binary, installed: Boolean(binPath), version, path: binPath }
    })
  )
}

const listSubdirs = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())
    : []

async function scanCachedRepos(dataDir) {
  const reposDir = path.join(dataDir, 'cluster-repos')
  const result = []
  for (const entry of listSubdirs(reposDir)) {
    const localPath = path.join(reposDir, entry.name)
    let gitUrl = null
    try {
      const cmdArgs = ['-C', localPath, 'config', '--get', 'remote.origin.url']
      const { stdout } = await execFileAsync('git', cmdArgs, {
        timeout: 2_000,
        maxBuffer: 16 * 1024
      })
      gitUrl = stdout.trim() || null
    } catch {}
    const updatedAt = Math.floor(fs.statSync(localPath).mtimeMs)
    result.push({ slug: entry.name, gitUrl, localPath, updatedAt })
  }
  return result
}

function scanWorktrees(dataDir) {
  const root = path.join(dataDir, 'cluster-worktrees')
  const items = []
  try {
    for (const repo of listSubdirs(root)) {
      const subPath = path.join(root, repo.name)
      for (const wt of listSubdirs(subPath)) {
        const wtPath = path.join(subPath, wt.name)
        const updatedAt = Math.floor(fs.statSync(wtPath).mtimeMs)
        items.push({ repoSlug: repo.name, name: wt.name, path: wtPath, updatedAt })
      }
    }
  } catch {}
  return items.sort((a, b) => b.updatedAt - a.updatedAt)
}

function readCpuTotals() {
  return os.cpus().reduce(
    (acc, { times: t }) => ({
      idle: acc.idle + t.idle,
      total: acc.total + t.user + t.nice + t.sys + t.idle + t.irq
    }),
    { idle: 0, total: 0 }
  )
}

async function sampleCpuUsedPct() {
  const start = readCpuTotals()
  if (start.total <= 0) {
    return null
  }
  await new Promise((resolve) => setTimeout(resolve, 200))
  const end = readCpuTotals()
  const delta = end.total - start.total
  if (delta <= 0) {
    return null
  }
  const used = ((delta - (end.idle - start.idle)) / delta) * 100
  return Math.round(Math.min(100, Math.max(0, used)) * 10) / 10
}

async function readMemoryStats() {
  const totalBytes = os.totalmem()
  let availableBytes = os.freemem()
  try {
    const text =
      process.platform === 'darwin'
        ? (await execFileAsync('vm_stat', [], { timeout: 2_000 })).stdout
        : process.platform === 'linux'
          ? await readFile('/proc/meminfo', 'utf8')
          : ''
    if (process.platform === 'darwin' && text) {
      const pageSize = Number(text.match(/page size of (\d+) bytes/i)?.[1] || 4096)
      const pages = ['Pages free', 'Pages inactive', 'Pages speculative'].reduce(
        (sum, key) => sum + Number(text.match(new RegExp(`${key}:\\s+(\\d+)`, 'i'))?.[1] || 0),
        0
      )
      if (pages > 0 && pageSize > 0) {
        availableBytes = Math.min(totalBytes, Math.max(availableBytes, pages * pageSize))
      }
    } else if (process.platform === 'linux' && text) {
      const kb = Number(text.match(/^MemAvailable:\s+(\d+)\s+kB/m)?.[1] || 0)
      if (kb > 0) {
        availableBytes = Math.min(totalBytes, kb * 1024)
      }
    }
  } catch {}
  availableBytes = Math.min(totalBytes, Math.max(0, availableBytes))
  return { totalBytes, availableBytes, usedBytes: Math.max(0, totalBytes - availableBytes) }
}

export async function collectTelemetry(dataDir) {
  const diskMountPath = fs.existsSync(dataDir) ? dataDir : os.homedir()
  let diskTotalBytes = null
  let diskFreeBytes = null
  try {
    const stats = await statfs(diskMountPath)
    diskTotalBytes = Number(stats.blocks) * Number(stats.bsize)
    diskFreeBytes = Number(stats.bavail) * Number(stats.bsize)
  } catch {}
  const [cpuUsedPct, memory, installedClis, cachedRepos] = await Promise.all([
    sampleCpuUsedPct(),
    readMemoryStats(),
    probeClis(),
    scanCachedRepos(dataDir)
  ])
  const worktrees = scanWorktrees(dataDir)
  const [l1, l5, l15] = os.loadavg()
  const rl = (v) =>
    process.platform === 'win32' || !Number.isFinite(v) ? null : Math.round(v * 100) / 100
  const diskUsedBytes =
    diskTotalBytes !== null && diskFreeBytes !== null
      ? Math.max(0, diskTotalBytes - diskFreeBytes)
      : null
  return {
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpuCores: Math.max(1, os.cpus().length),
    cpuUsedPct,
    loadAvg1m: rl(l1),
    loadAvg5m: rl(l5),
    loadAvg15m: rl(l15),
    memTotalBytes: memory.totalBytes,
    memFreeBytes: memory.availableBytes,
    memAvailableBytes: memory.availableBytes,
    memUsedBytes: memory.usedBytes,
    diskTotalBytes,
    diskFreeBytes,
    diskUsedBytes,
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
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32'
    const args = isWin
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command]
      : ['-lc', command]
    const child = spawn(isWin ? 'powershell.exe' : '/bin/sh', args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      onLog('Command timed out; terminating.')
      child.kill('SIGTERM')
    }, CLI_JOB_TIMEOUT_MS)
    const pipe = (chunk) => onLog(chunk.toString('utf8'))
    child.stdout?.on('data', pipe)
    child.stderr?.on('data', pipe)
    child.on('error', (err) => {
      clearTimeout(timer)
      onLog(`Spawn error: ${err.message}`)
      resolve({ ok: false, exitCode: 1 })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const exitCode = timedOut ? 124 : (code ?? 1)
      resolve({ ok: exitCode === 0, exitCode })
    })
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
  const opts = {
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  }
  const { stdout, stderr } = await execFileAsync('git', args, opts)
  if (stdout.trim()) {
    onLog(stdout)
  }
  if (stderr.trim()) {
    onLog(stderr)
  }
}

async function gitRefExists(repoPath, ref) {
  return execFileAsync('git', ['-C', repoPath, 'rev-parse', '--verify', '--quiet', ref], {
    timeout: 5_000
  }).then(
    () => true,
    () => false
  )
}

async function hydrateWorkspace(dataDir, payload, onLog) {
  const slug = sanitizeToken(payload.projectName)
  const branchName = sanitizeToken(payload.branchName, true)
  const baseBranch = sanitizeToken(payload.baseBranch || 'main', true)
  const repoPath = path.join(dataDir, 'cluster-repos', slug)
  const worktreePath = path.join(dataDir, 'cluster-worktrees', slug, sanitizeToken(branchName))
  fs.mkdirSync(path.dirname(repoPath), { recursive: true })
  fs.mkdirSync(path.dirname(worktreePath), { recursive: true })
  if (!fs.existsSync(path.join(repoPath, '.git'))) {
    onLog(`Cloning ${payload.gitUrl} into ${repoPath}...`)
    await runGit(['clone', '--', payload.gitUrl, repoPath], onLog)
  } else {
    onLog(`Fetching updates for ${repoPath}...`)
    await runGit(['-C', repoPath, 'fetch', '--all', '--prune'], onLog)
  }
  const baseRefs = [
    `origin/${baseBranch}`,
    baseBranch,
    'origin/main',
    'main',
    'origin/master',
    'master',
    'HEAD'
  ]
  let resolvedBase = 'HEAD'
  for (const ref of baseRefs) {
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

async function performSelfUpdate(masterUrl, entryFile, currentVersion, onLog) {
  onLog(`Checking worker manifest from ${masterUrl}/api/cluster/worker-manifest...`)
  const manifestRes = await fetch(`${masterUrl}/api/cluster/worker-manifest`)
  if (!manifestRes.ok) {
    throw new Error(`Manifest fetch failed (HTTP ${manifestRes.status})`)
  }
  const manifest = await manifestRes.json()
  const isSha = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v)
  if (!isSha(manifest.sha256) || !isSha(manifest.jobsSha256)) {
    throw new Error('Worker manifest missing valid sha256 or jobsSha256 digest.')
  }
  const [agentRes, jobsRes] = await Promise.all([
    fetch(`${masterUrl}/api/cluster/worker-agent.mjs`),
    fetch(`${masterUrl}/api/cluster/worker-jobs.mjs`)
  ])
  if (!agentRes.ok || !jobsRes.ok) {
    throw new Error(`Bundle fetch failed (agent=${agentRes.status}, jobs=${jobsRes.status})`)
  }
  const [agentSource, jobsSource] = await Promise.all([agentRes.text(), jobsRes.text()])
  const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex')
  const [actualSha, jobsSha] = [sha(agentSource), sha(jobsSource)]
  if (actualSha !== manifest.sha256.toLowerCase()) {
    throw new Error(`SHA-256 mismatch (expected ${manifest.sha256}, got ${actualSha})`)
  }
  if (jobsSha !== manifest.jobsSha256.toLowerCase()) {
    throw new Error(
      `Jobs module SHA-256 mismatch (expected ${manifest.jobsSha256}, got ${jobsSha})`
    )
  }
  const targetDir = path.dirname(entryFile)
  onLog(`Verified mmp-worker v${manifest.version} (${actualSha.slice(0, 12)}). Applying update...`)
  atomicWriteFile(path.join(targetDir, 'mmp-worker-jobs.mjs'), jobsSource, 0o644)
  atomicWriteFile(entryFile, agentSource, 0o755)
  onLog('Update written cleanly. Scheduling probe restart...')
  return { previousVersion: currentVersion, updatedVersion: manifest.version, sha256: actualSha }
}

export async function executeWorkerJob(context, payload, onLog) {
  if (payload.kind === 'cli-install' || payload.kind === 'cli-upgrade') {
    const targetId = AGENT_ALIASES[payload.agentId] || payload.agentId
    const entry = AGENT_CATALOG.find((item) => item.id === targetId)
    const field =
      payload.kind === 'cli-install'
        ? IS_WIN
          ? 'winInstall'
          : 'posixInstall'
        : IS_WIN
          ? 'winUpgrade'
          : 'posixUpgrade'
    const cmd = entry?.[field] || null
    if (!entry || !cmd) {
      return {
        ok: false,
        exitCode: 1,
        error: `Unsupported CLI "${payload.agentId}" on ${process.platform}`
      }
    }
    onLog(`$ ${cmd}`)
    const outcome = await runShellCommand(cmd, onLog)
    const matched = (await probeClis()).find((c) => c.id === entry.id)
    const errObj = outcome.ok
      ? {}
      : { error: `${entry.name} ${payload.kind} failed (exit ${outcome.exitCode})` }
    return {
      ok: outcome.ok,
      exitCode: outcome.exitCode,
      ...errObj,
      result: {
        agentId: entry.id,
        installed: Boolean(matched?.installed),
        version: matched?.version || null,
        path: matched?.path || null
      }
    }
  }
  if (payload.kind === 'cli-upgrade-all') {
    const upgraded = []
    const failed = []
    for (const cli of (await probeClis()).filter((c) => c.installed)) {
      const entry = AGENT_CATALOG.find((item) => item.id === cli.id)
      const cmd = IS_WIN ? entry?.winUpgrade : entry?.posixUpgrade
      if (!entry || !cmd) {
        continue
      }
      onLog(`\n=== Upgrading ${entry.name} (${cli.version || 'unknown'}) ===\n$ ${cmd}`)
      const outcome = await runShellCommand(cmd, onLog)
      ;(outcome.ok ? upgraded : failed).push({
        id: entry.id,
        exitCode: outcome.exitCode,
        version: null
      })
    }
    const refreshed = await probeClis()
    for (const item of upgraded) {
      item.version = refreshed.find((c) => c.id === item.id)?.version || null
    }
    const errObj = failed.length
      ? { error: `Failed to upgrade: ${failed.map((f) => f.id).join(', ')}` }
      : {}
    return {
      ok: !failed.length,
      exitCode: failed.length ? 1 : 0,
      ...errObj,
      result: { upgraded, failed }
    }
  }
  try {
    if (payload.kind === 'workspace-hydrate') {
      return {
        ok: true,
        exitCode: 0,
        result: await hydrateWorkspace(context.dataDir, payload, onLog)
      }
    }
    if (payload.kind === 'worker-self-update') {
      const result = await performSelfUpdate(
        context.masterUrl,
        context.entryFile,
        context.currentVersion,
        onLog
      )
      return { ok: true, exitCode: 0, result, triggerRestart: true }
    }
  } catch (err) {
    return { ok: false, exitCode: 1, error: err instanceof Error ? err.message : String(err) }
  }
  return { ok: false, exitCode: 1, error: `Unsupported job kind: ${payload.kind}` }
}

export async function enrollWorker(opts) {
  const masterUrl = String(opts.masterUrl || '').replace(/\/+$/, '')
  const joinToken = String(opts.joinToken || '').trim()
  const dataDir = path.resolve(opts.dataDir || path.join(os.homedir(), '.mmp-worker'))
  if (!masterUrl || !joinToken) {
    throw new Error('Missing --master / MMP_MASTER_URL or --token / MMP_JOIN_TOKEN for enrollment.')
  }
  fs.mkdirSync(dataDir, { recursive: true })
  const src = opts.agentVersion
    ? ''
    : await readFile(path.join(import.meta.dirname, 'mmp-worker.mjs'), 'utf8').catch(() => '')
  const agentVersion =
    opts.agentVersion || src.match(/const WORKER_AGENT_VERSION = ['"]([^'"]+)['"]/)?.[1] || '0.3.0'
  const res = await fetch(`${masterUrl}/api/cluster/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: joinToken,
      name: opts.name || os.hostname(),
      labels: opts.labels || [],
      agentVersion,
      runtimeBridge: opts.mode === 'full' ? 'full' : 'probe-only',
      telemetry: await collectTelemetry(dataDir)
    })
  })
  const payload = await res.json().catch(() => ({}))
  if (!res.ok || !payload.workerId || !payload.workerToken) {
    throw new Error(payload.message || `Join failed with HTTP ${res.status}`)
  }
  const wsBase = masterUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')
  const config = {
    masterUrl,
    tunnelUrl: payload.tunnelUrl || `${wsBase}/api/cluster/worker-tunnel`,
    workerId: payload.workerId,
    workerToken: payload.workerToken,
    name: payload.node?.name || opts.name || os.hostname(),
    joinedAt: Date.now()
  }
  atomicWriteFile(
    path.join(dataDir, 'worker-config.json'),
    `${JSON.stringify(config, null, 2)}\n`,
    0o600
  )
  return config
}

async function runEnrollCli(argv) {
  const split = (v) =>
    String(v || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  const opts = {
    masterUrl: process.env.MMP_MASTER_URL || '',
    joinToken: process.env.MMP_JOIN_TOKEN || '',
    name: process.env.MMP_WORKER_NAME || '',
    labels: split(process.env.MMP_WORKER_LABELS),
    dataDir: process.env.MMP_WORKER_DATA_DIR || path.join(os.homedir(), '.mmp-worker'),
    mode: process.env.MMP_WORKER_MODE || 'auto'
  }
  const flags = {
    '--master': 'masterUrl',
    '--token': 'joinToken',
    '--name': 'name',
    '--mode': 'mode'
  }
  for (let i = 0; i < argv.length - 1; i += 1) {
    const arg = argv[i]
    if (flags[arg]) {
      opts[flags[arg]] = argv[++i]
    } else if (arg === '--labels') {
      opts.labels = split(argv[++i])
    } else if (arg === '--data-dir') {
      opts.dataDir = path.resolve(argv[++i])
    }
  }
  const config = await enrollWorker(opts)
  console.log(`[mmp-worker] Enrolled as ${config.workerId} (${config.name})`)
}

function resolveRealEntryPath(target) {
  try {
    return fs.realpathSync(target)
  } catch {
    return path.resolve(target)
  }
}

if (
  process.argv[1] &&
  resolveRealEntryPath(process.argv[1]) === resolveRealEntryPath(import.meta.filename) &&
  process.argv.includes('--enroll')
) {
  runEnrollCli(process.argv.slice(2)).catch((err) => {
    console.error(
      '[mmp-worker] Enrollment failed:',
      err instanceof Error ? err.message : String(err)
    )
    process.exit(1)
  })
}
