/**
 * Telemetry, agent CLI inventory, remote CLI install/upgrade, and Git worktree hydration
 * for the standalone MMP Probe Worker (zero external dependencies, Node.js 22+).
 */
import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  accessSync,
  chmodSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { readFile, statfs } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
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
  return {
    id,
    name,
    binary,
    posixInstall: posixInstall || null,
    posixUpgrade: posixUpgrade || null,
    winInstall: winPs1
      ? `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "irm ${winPs1} | iex"`
      : null,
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
  mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  try {
    writeFileSync(tmp, content, { encoding: 'utf8', mode })
    if (process.platform !== 'win32') {
      chmodSync(tmp, mode)
    }
    renameSync(tmp, filePath)
  } catch (err) {
    try {
      unlinkSync(tmp)
    } catch {}
    throw err
  }
}

export function buildSearchDirs() {
  const home = os.homedir()
  const envPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  const extra =
    process.platform === 'win32'
      ? [
          path.join(home, '.local/bin'),
          path.join(home, 'AppData/Roaming/npm'),
          path.join(home, '.cargo/bin')
        ]
      : [
          path.join(home, '.local/bin'),
          path.join(home, '.npm-global/bin'),
          path.join(home, '.bun/bin'),
          path.join(home, '.cargo/bin'),
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin'
        ]
  return [...new Set([...envPath, ...extra])]
}

function findBinary(binary, dirs) {
  const names =
    process.platform === 'win32'
      ? [`${binary}.exe`, `${binary}.cmd`, `${binary}.bat`, binary]
      : [binary]
  const mode = process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name)
      try {
        accessSync(candidate, mode)
        if (statSync(candidate).isFile()) {
          return candidate
        }
      } catch {}
    }
  }
  return null
}

function extractVersion(output) {
  const match = output.match(/v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/)
  if (match?.[1]) {
    return match[1]
  }
  const first = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
  return first ? first.slice(0, 48) : null
}

export async function probeClis() {
  const dirs = buildSearchDirs()
  return Promise.all(
    AGENT_CATALOG.map(async (entry) => {
      const binPath = findBinary(entry.binary, dirs)
      if (!binPath) {
        return {
          id: entry.id,
          name: entry.name,
          binary: entry.binary,
          installed: false,
          version: null,
          path: null
        }
      }
      let version = null
      try {
        const { stdout, stderr } = await execFileAsync(binPath, ['--version'], {
          timeout: CLI_VERSION_TIMEOUT_MS,
          maxBuffer: 64 * 1024,
          env: { ...process.env, CI: '1', NO_COLOR: '1' }
        })
        version = extractVersion(`${stdout}\n${stderr}`)
      } catch {}
      return {
        id: entry.id,
        name: entry.name,
        binary: entry.binary,
        installed: true,
        version,
        path: binPath
      }
    })
  )
}

async function scanCachedRepos(dataDir) {
  const reposDir = path.join(dataDir, 'cluster-repos')
  if (!existsSync(reposDir)) {
    return []
  }
  const result = []
  for (const entry of readdirSync(reposDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue
    }
    const localPath = path.join(reposDir, entry.name)
    let gitUrl = null
    try {
      const { stdout } = await execFileAsync(
        'git',
        ['-C', localPath, 'config', '--get', 'remote.origin.url'],
        { timeout: 2_000, maxBuffer: 16 * 1024 }
      )
      gitUrl = stdout.trim() || null
    } catch {}
    result.push({
      slug: entry.name,
      gitUrl,
      localPath,
      updatedAt: Math.floor(statSync(localPath).mtimeMs)
    })
  }
  return result
}

function scanWorktrees(dataDir) {
  const root = path.join(dataDir, 'cluster-worktrees')
  if (!existsSync(root)) {
    return []
  }
  const items = []
  try {
    for (const repo of readdirSync(root, { withFileTypes: true })) {
      if (!repo.isDirectory()) {
        continue
      }
      const subPath = path.join(root, repo.name)
      for (const wt of readdirSync(subPath, { withFileTypes: true })) {
        if (!wt.isDirectory()) {
          continue
        }
        const wtPath = path.join(subPath, wt.name)
        items.push({
          repoSlug: repo.name,
          name: wt.name,
          path: wtPath,
          updatedAt: Math.floor(statSync(wtPath).mtimeMs)
        })
      }
    }
  } catch {}
  return items.sort((a, b) => b.updatedAt - a.updatedAt)
}

function readCpuTotals() {
  let idle = 0
  let total = 0
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq
  }
  return { idle, total }
}

async function sampleCpuUsedPct() {
  const start = readCpuTotals()
  if (start.total <= 0) {
    return null
  }
  await new Promise((resolve) => setTimeout(resolve, 200))
  const end = readCpuTotals()
  const totalDelta = end.total - start.total
  if (totalDelta <= 0) {
    return null
  }
  const used = ((totalDelta - (end.idle - start.idle)) / totalDelta) * 100
  return Math.round(Math.min(100, Math.max(0, used)) * 10) / 10
}

async function readMemoryStats() {
  const totalBytes = os.totalmem()
  let availableBytes = os.freemem()
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('vm_stat', [], { timeout: 2_000 })
      const pageSize = Number(stdout.match(/page size of (\d+) bytes/i)?.[1] || 4096)
      const pages = ['Pages free', 'Pages inactive', 'Pages speculative'].reduce(
        (sum, key) => sum + Number(stdout.match(new RegExp(`${key}:\\s+(\\d+)`, 'i'))?.[1] || 0),
        0
      )
      if (pages > 0 && pageSize > 0) {
        availableBytes = Math.min(totalBytes, Math.max(availableBytes, pages * pageSize))
      }
    } catch {}
  } else if (process.platform === 'linux') {
    try {
      const text = await readFile('/proc/meminfo', 'utf8')
      const kb = Number(text.match(/^MemAvailable:\s+(\d+)\s+kB/m)?.[1] || 0)
      if (kb > 0) {
        availableBytes = Math.min(totalBytes, kb * 1024)
      }
    } catch {}
  }
  availableBytes = Math.min(totalBytes, Math.max(0, availableBytes))
  return { totalBytes, availableBytes, usedBytes: Math.max(0, totalBytes - availableBytes) }
}

export async function collectTelemetry(dataDir) {
  const diskMountPath = existsSync(dataDir) ? dataDir : os.homedir()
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
  const load = os.loadavg()
  const roundLoad = (v) =>
    process.platform === 'win32' || !Number.isFinite(v) ? null : Math.round(v * 100) / 100
  return {
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpuCores: Math.max(1, os.cpus().length),
    cpuUsedPct,
    loadAvg1m: roundLoad(load[0]),
    loadAvg5m: roundLoad(load[1]),
    loadAvg15m: roundLoad(load[2]),
    memTotalBytes: memory.totalBytes,
    memFreeBytes: memory.availableBytes,
    memAvailableBytes: memory.availableBytes,
    memUsedBytes: memory.usedBytes,
    diskTotalBytes,
    diskFreeBytes,
    diskUsedBytes:
      diskTotalBytes !== null && diskFreeBytes !== null
        ? Math.max(0, diskTotalBytes - diskFreeBytes)
        : null,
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
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32'
    const child = spawn(
      isWin ? 'powershell.exe' : '/bin/sh',
      isWin ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command] : ['-lc', command],
      {
        env: {
          ...process.env,
          PATH: buildSearchDirs().join(path.delimiter),
          CI: '1',
          NO_COLOR: '1'
        },
        stdio: ['ignore', 'pipe', 'pipe']
      }
    )
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      onLog('Command timed out; terminating.')
      child.kill('SIGTERM')
    }, CLI_JOB_TIMEOUT_MS)
    child.stdout?.on('data', (chunk) => onLog(chunk.toString('utf8')))
    child.stderr?.on('data', (chunk) => onLog(chunk.toString('utf8')))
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
  const { stdout, stderr } = await execFileAsync('git', args, {
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  })
  if (stdout.trim()) {
    onLog(stdout)
  }
  if (stderr.trim()) {
    onLog(stderr)
  }
}

async function gitRefExists(repoPath, ref) {
  try {
    await execFileAsync('git', ['-C', repoPath, 'rev-parse', '--verify', '--quiet', ref], {
      timeout: 5_000
    })
    return true
  } catch {
    return false
  }
}

async function hydrateWorkspace(dataDir, payload, onLog) {
  const slug = sanitizeToken(payload.projectName)
  const branchName = sanitizeToken(payload.branchName, true)
  const baseBranch = sanitizeToken(payload.baseBranch || 'main', true)
  const repoPath = path.join(dataDir, 'cluster-repos', slug)
  const worktreePath = path.join(dataDir, 'cluster-worktrees', slug, sanitizeToken(branchName))
  mkdirSync(path.dirname(repoPath), { recursive: true })
  mkdirSync(path.dirname(worktreePath), { recursive: true })
  if (!existsSync(path.join(repoPath, '.git'))) {
    onLog(`Cloning ${payload.gitUrl} into ${repoPath}...`)
    await runGit(['clone', '--', payload.gitUrl, repoPath], onLog)
  } else {
    onLog(`Fetching updates for ${repoPath}...`)
    await runGit(['-C', repoPath, 'fetch', '--all', '--prune'], onLog)
  }
  let resolvedBase = 'HEAD'
  for (const ref of [
    `origin/${baseBranch}`,
    baseBranch,
    'origin/main',
    'main',
    'origin/master',
    'master',
    'HEAD'
  ]) {
    if (await gitRefExists(repoPath, ref)) {
      resolvedBase = ref
      break
    }
  }
  if (!existsSync(worktreePath)) {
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
  const [agentRes, jobsRes] = await Promise.all([
    fetch(`${masterUrl}/api/cluster/worker-agent.mjs`),
    fetch(`${masterUrl}/api/cluster/worker-jobs.mjs`)
  ])
  if (!agentRes.ok || !jobsRes.ok) {
    throw new Error(`Bundle fetch failed (agent=${agentRes.status}, jobs=${jobsRes.status})`)
  }
  const [agentSource, jobsSource] = await Promise.all([agentRes.text(), jobsRes.text()])
  const actualSha = createHash('sha256').update(agentSource, 'utf8').digest('hex')
  if (manifest.sha256 && actualSha !== manifest.sha256) {
    throw new Error(`SHA-256 mismatch (expected ${manifest.sha256}, got ${actualSha})`)
  }
  if (manifest.jobsSha256) {
    const jobsSha = createHash('sha256').update(jobsSource, 'utf8').digest('hex')
    if (jobsSha !== manifest.jobsSha256) {
      throw new Error(
        `Jobs module SHA-256 mismatch (expected ${manifest.jobsSha256}, got ${jobsSha})`
      )
    }
  }
  const targetDir = path.dirname(entryFile)
  onLog(`Verified mmp-worker v${manifest.version} (${actualSha.slice(0, 12)}). Applying update...`)
  atomicWriteFile(path.join(targetDir, 'mmp-worker-jobs.mjs'), jobsSource, 0o644)
  atomicWriteFile(entryFile, agentSource, 0o755)
  onLog('Update written cleanly. Scheduling probe restart...')
  return { previousVersion: currentVersion, updatedVersion: manifest.version, sha256: actualSha }
}

export async function executeWorkerJob(context, payload, onLog) {
  const isWin = process.platform === 'win32'
  if (payload.kind === 'cli-install' || payload.kind === 'cli-upgrade') {
    const entry = AGENT_CATALOG.find(
      (item) => item.id === (AGENT_ALIASES[payload.agentId] || payload.agentId)
    )
    const cmd = entry
      ? payload.kind === 'cli-install'
        ? isWin
          ? entry.winInstall
          : entry.posixInstall
        : isWin
          ? entry.winUpgrade
          : entry.posixUpgrade
      : null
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
    return {
      ok: outcome.ok,
      exitCode: outcome.exitCode,
      ...(outcome.ok
        ? {}
        : { error: `${entry.name} ${payload.kind} failed (exit ${outcome.exitCode})` }),
      result: {
        agentId: entry.id,
        installed: matched?.installed || false,
        version: matched?.version || null,
        path: matched?.path || null
      }
    }
  }
  if (payload.kind === 'cli-upgrade-all') {
    const installed = (await probeClis()).filter((c) => c.installed)
    const upgraded = []
    const failed = []
    for (const cli of installed) {
      const entry = AGENT_CATALOG.find((item) => item.id === cli.id)
      const cmd = isWin ? entry?.winUpgrade : entry?.posixUpgrade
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
    return {
      ok: failed.length === 0,
      exitCode: failed.length === 0 ? 0 : 1,
      ...(failed.length > 0
        ? { error: `Failed to upgrade: ${failed.map((f) => f.id).join(', ')}` }
        : {}),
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
      return {
        ok: true,
        exitCode: 0,
        result: await performSelfUpdate(
          context.masterUrl,
          context.entryFile,
          context.currentVersion,
          onLog
        ),
        triggerRestart: true
      }
    }
  } catch (err) {
    return { ok: false, exitCode: 1, error: err instanceof Error ? err.message : String(err) }
  }
  return { ok: false, exitCode: 1, error: `Unsupported job kind: ${payload.kind}` }
}
