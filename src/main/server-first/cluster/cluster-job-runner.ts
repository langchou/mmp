import { runProcess, spawnProcess } from '@orca/process-host'
import { access, mkdir } from 'node:fs/promises'
import path from 'node:path'
import {
  getClusterAgentCatalogEntry,
  resolveAgentCommandForPlatform
} from './cluster-agent-catalog'
import {
  buildExecutableSearchDirs,
  clusterReposRoot,
  clusterWorktreesRoot,
  probeInstalledAgentClis
} from './cluster-host-probe'
import type { ClusterJobPayload } from './cluster-types'

const CLI_COMMAND_TIMEOUT_MS = 10 * 60_000
const GIT_COMMAND_TIMEOUT_MS = 5 * 60_000

export type LocalJobExecutionResult = {
  ok: boolean
  exitCode: number
  error?: string
  result?: Record<string, unknown>
}

export async function runLocalClusterJob(options: {
  payload: ClusterJobPayload
  dataDir: string
  onLog: (chunk: string) => void
}): Promise<LocalJobExecutionResult> {
  const { payload, dataDir, onLog } = options

  if (payload.kind === 'cli-install' || payload.kind === 'cli-upgrade') {
    const entry = getClusterAgentCatalogEntry(payload.agentId)
    if (!entry) {
      return {
        ok: false,
        exitCode: 1,
        error: `Unknown agent CLI "${payload.agentId}".`
      }
    }
    const action = payload.kind === 'cli-install' ? 'install' : 'upgrade'
    const command = resolveAgentCommandForPlatform(entry, action, process.platform)
    if (!command) {
      return {
        ok: false,
        exitCode: 1,
        error: `No ${action} command configured for ${entry.name} on ${process.platform}.`
      }
    }
    onLog(`$ ${command}`)
    const outcome = await runCatalogShellCommand(command, onLog)
    const installedClis = await probeInstalledAgentClis()
    const matched = installedClis.find((cli) => cli.id === entry.id)
    if (!outcome.ok) {
      return {
        ok: false,
        exitCode: outcome.exitCode,
        error: `${entry.name} ${action} failed (exit ${outcome.exitCode}).`,
        result: {
          agentId: entry.id,
          installed: matched?.installed ?? false,
          version: matched?.version ?? null
        }
      }
    }
    return {
      ok: true,
      exitCode: 0,
      result: {
        agentId: entry.id,
        installed: matched?.installed ?? false,
        version: matched?.version ?? null,
        path: matched?.path ?? null
      }
    }
  }

  if (payload.kind === 'cli-upgrade-all') {
    const installedClis = (await probeInstalledAgentClis()).filter((cli) => cli.installed)
    if (installedClis.length === 0) {
      onLog('No installed agent CLIs detected on this node.')
      return { ok: true, exitCode: 0, result: { upgraded: [], failed: [] } }
    }
    const upgraded: { id: string; version: string | null }[] = []
    const failed: { id: string; exitCode: number }[] = []
    for (const cli of installedClis) {
      const entry = getClusterAgentCatalogEntry(cli.id)
      const command = entry
        ? resolveAgentCommandForPlatform(entry, 'upgrade', process.platform)
        : null
      if (!entry || !command) {
        continue
      }
      onLog(`\n=== Upgrading ${entry.name} (${cli.version ?? 'unknown'}) ===`)
      onLog(`$ ${command}`)
      const outcome = await runCatalogShellCommand(command, onLog)
      if (outcome.ok) {
        upgraded.push({ id: entry.id, version: null })
      } else {
        failed.push({ id: entry.id, exitCode: outcome.exitCode })
      }
    }
    const refreshed = await probeInstalledAgentClis()
    for (const item of upgraded) {
      item.version = refreshed.find((cli) => cli.id === item.id)?.version ?? null
    }
    return {
      ok: failed.length === 0,
      exitCode: failed.length === 0 ? 0 : 1,
      ...(failed.length > 0
        ? { error: `${failed.length} CLI upgrade(s) failed: ${failed.map((f) => f.id).join(', ')}` }
        : {}),
      result: { upgraded, failed }
    }
  }

  if (payload.kind === 'worker-self-update') {
    onLog(
      'Built-in Master worker shares the Master runtime version; no separate probe update needed.'
    )
    return { ok: true, exitCode: 0, result: { mode: 'builtin', upToDate: true } }
  }

  if (payload.kind === 'workspace-hydrate') {
    return hydrateGitWorkspaceLocally({ ...payload, dataDir, onLog })
  }

  return { ok: false, exitCode: 1, error: 'Unsupported cluster job kind.' }
}

export async function hydrateGitWorkspaceLocally(options: {
  dataDir: string
  projectName: string
  gitUrl: string
  branchName: string
  baseBranch: string
  onLog: (chunk: string) => void
}): Promise<LocalJobExecutionResult> {
  const slug = sanitizeSlug(options.projectName || 'project')
  const safeBranch = sanitizeBranchName(options.branchName || `task-${Date.now()}`)
  const safeBaseBranch = sanitizeBranchName(options.baseBranch || 'main')
  const reposRoot = clusterReposRoot(options.dataDir)
  const worktreesRoot = clusterWorktreesRoot(options.dataDir)
  await Promise.all([
    mkdir(reposRoot, { recursive: true }),
    mkdir(worktreesRoot, { recursive: true })
  ])

  const repoPath = path.join(reposRoot, slug)
  const worktreeDirName = sanitizeSlug(safeBranch)
  const worktreePath = path.join(worktreesRoot, slug, worktreeDirName)

  try {
    if (!(await pathExists(path.join(repoPath, '.git')))) {
      options.onLog(`Cloning ${options.gitUrl} into ${repoPath}...`)
      await runGit(['clone', '--', options.gitUrl, repoPath], options.onLog)
    } else {
      options.onLog(`Fetching updates for cached repo ${repoPath}...`)
      await runGit(['-C', repoPath, 'fetch', '--all', '--prune'], options.onLog)
    }

    const baseRef = await resolveBaseRef(repoPath, safeBaseBranch)
    await mkdir(path.dirname(worktreePath), { recursive: true })

    if (!(await pathExists(worktreePath))) {
      options.onLog(`Creating worktree ${worktreePath} (branch ${safeBranch} from ${baseRef})...`)
      const branchExists = await gitRefExists(repoPath, `refs/heads/${safeBranch}`)
      const args = branchExists
        ? ['-C', repoPath, 'worktree', 'add', worktreePath, safeBranch]
        : ['-C', repoPath, 'worktree', 'add', '-b', safeBranch, worktreePath, baseRef]
      await runGit(args, options.onLog)
    } else {
      options.onLog(`Reusing existing worktree at ${worktreePath}.`)
    }

    return {
      ok: true,
      exitCode: 0,
      result: {
        repoPath,
        worktreePath,
        branchName: safeBranch,
        baseBranch: baseRef
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    options.onLog(`ERROR: ${message}`)
    return {
      ok: false,
      exitCode: 1,
      error: message
    }
  }
}

const pathExists = (targetPath: string): Promise<boolean> =>
  access(targetPath).then(
    () => true,
    () => false
  )

async function resolveBaseRef(repoPath: string, preferredBase: string): Promise<string> {
  const candidates = [
    `origin/${preferredBase}`,
    preferredBase,
    'origin/main',
    'main',
    'origin/master',
    'master',
    'HEAD'
  ]
  for (const candidate of candidates) {
    if (await gitRefExists(repoPath, candidate)) {
      return candidate
    }
  }
  return 'HEAD'
}

async function gitRefExists(repoPath: string, ref: string): Promise<boolean> {
  try {
    const res = await runProcess({
      program: 'git',
      args: ['-C', repoPath, 'rev-parse', '--verify', '--quiet', ref],
      timeoutMs: 5_000
    })
    return res.code === 0 && !res.timedOut
  } catch {
    return false
  }
}

async function runGit(args: readonly string[], onLog: (chunk: string) => void): Promise<void> {
  const res = await runProcess({
    program: 'git',
    args: [...args],
    timeoutMs: GIT_COMMAND_TIMEOUT_MS,
    maxOutputBytes: 4 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  })
  if (res.stdout.trim()) {
    onLog(res.stdout)
  }
  if (res.stderr.trim()) {
    onLog(res.stderr)
  }
  if (res.timedOut) {
    throw new Error(`git ${args[0] ?? ''} timed out`)
  }
  if (res.code !== 0) {
    throw new Error(
      res.stderr.trim() || res.stdout.trim() || `git exited with code ${String(res.code)}`
    )
  }
}

function runCatalogShellCommand(
  command: string,
  onLog: (chunk: string) => void
): Promise<{ ok: boolean; exitCode: number }> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32'
    const child = spawnProcess({
      program: isWindows ? 'powershell.exe' : '/bin/sh',
      args: isWindows
        ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command]
        : ['-lc', command],
      env: {
        ...process.env,
        PATH: buildExecutableSearchDirs().join(path.delimiter),
        CI: '1',
        NO_COLOR: '1'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      onLog(`Command timed out after ${Math.round(CLI_COMMAND_TIMEOUT_MS / 1000)}s; terminating.`)
      child.kill('SIGTERM')
    }, CLI_COMMAND_TIMEOUT_MS)
    child.stdout?.on('data', (chunk: Buffer) => onLog(chunk.toString('utf8')))
    child.stderr?.on('data', (chunk: Buffer) => onLog(chunk.toString('utf8')))
    child.on('error', (error) => {
      clearTimeout(timer)
      onLog(`Spawn error: ${error.message}`)
      resolve({ ok: false, exitCode: 1 })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const exitCode = timedOut ? 124 : (code ?? 1)
      resolve({ ok: exitCode === 0, exitCode })
    })
  })
}

export const sanitizeSlug = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'workspace'

export const sanitizeBranchName = (raw: string): string =>
  raw
    .trim()
    .replace(/\.\.+/g, '-')
    .replace(/[^a-zA-Z0-9._/-]+/g, '-')
    .replace(/^[-/]+|[-/]+$/g, '')
    .slice(0, 80) || `task-${Date.now()}`
