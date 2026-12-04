import { runProcess } from '@orca/process-host'
import { access, constants as fsConstants, readdir, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { listClusterAgentCatalog } from './cluster-agent-catalog'
import { readDiskMetrics, readMemoryMetrics, sampleCpuUsedPct } from './cluster-host-metrics'
import type {
  ClusterCachedRepo,
  ClusterCachedWorktree,
  ClusterCliInventoryItem,
  ClusterNodeTelemetry
} from './cluster-types'

const CLI_VERSION_TIMEOUT_MS = 3_500

export function clusterReposRoot(dataDir: string): string {
  return path.join(dataDir, 'cluster-repos')
}

export function clusterWorktreesRoot(dataDir: string): string {
  return path.join(dataDir, 'cluster-worktrees')
}

function roundLoad(value: number | undefined): number | null {
  if (process.platform === 'win32' || typeof value !== 'number' || !Number.isFinite(value)) {
    return null
  }
  return Math.round(value * 100) / 100
}

export async function collectHostTelemetry(options: {
  dataDir: string
  activeWorkspaces?: number
}): Promise<ClusterNodeTelemetry> {
  const [cpuUsedPct, memory, disk, installedClis, cachedRepos, worktrees] = await Promise.all([
    sampleCpuUsedPct(),
    readMemoryMetrics(),
    readDiskMetrics(options.dataDir),
    probeInstalledAgentClis(),
    scanCachedClusterRepos(options.dataDir),
    scanCachedWorktrees(options.dataDir)
  ])

  const load = os.loadavg()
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
    diskTotalBytes: disk.totalBytes,
    diskFreeBytes: disk.freeBytes,
    diskUsedBytes: disk.usedBytes,
    diskMountPath: disk.mountPath,
    uptimeSeconds: Math.floor(os.uptime()),
    activeWorkspaces: options.activeWorkspaces ?? worktrees.length,
    installedClis,
    cachedRepos,
    worktrees,
    collectedAt: Date.now()
  }
}

export async function probeInstalledAgentClis(): Promise<ClusterCliInventoryItem[]> {
  const searchDirs = buildExecutableSearchDirs()
  const catalog = listClusterAgentCatalog()

  const items = await Promise.all(
    catalog.map(async (entry): Promise<ClusterCliInventoryItem> => {
      const binaryPath = await findExecutableInDirs(entry.binary, searchDirs)
      if (!binaryPath) {
        return {
          id: entry.id,
          name: entry.name,
          binary: entry.binary,
          installed: false,
          version: null,
          path: null
        }
      }
      const version = await readBinaryVersion(binaryPath, entry.versionArgs)
      return {
        id: entry.id,
        name: entry.name,
        binary: entry.binary,
        installed: true,
        version,
        path: binaryPath
      }
    })
  )

  return items
}

export function buildExecutableSearchDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = os.homedir()
  const envPath = (env.PATH ?? '').split(path.delimiter).filter(Boolean)
  const extraDirs =
    process.platform === 'win32'
      ? [
          path.join(home, '.local', 'bin'),
          path.join(home, 'AppData', 'Roaming', 'npm'),
          path.join(home, '.cargo', 'bin')
        ]
      : [
          path.join(home, '.local', 'bin'),
          path.join(home, '.npm-global', 'bin'),
          path.join(home, '.bun', 'bin'),
          path.join(home, '.cargo', 'bin'),
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin'
        ]

  const seen = new Set<string>()
  const result: string[] = []
  for (const dir of [...envPath, ...extraDirs]) {
    if (!seen.has(dir)) {
      seen.add(dir)
      result.push(dir)
    }
  }
  return result
}

async function findExecutableInDirs(
  binary: string,
  dirs: readonly string[]
): Promise<string | null> {
  const candidates =
    process.platform === 'win32'
      ? [`${binary}.exe`, `${binary}.cmd`, `${binary}.bat`, binary]
      : [binary]
  const mode = process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK
  for (const dir of dirs) {
    for (const candidate of candidates) {
      const fullPath = path.join(dir, candidate)
      try {
        await access(fullPath, mode)
        if ((await stat(fullPath)).isFile()) {
          return fullPath
        }
      } catch {
        // Not present or not executable in this directory.
      }
    }
  }
  return null
}

async function readBinaryVersion(
  binaryPath: string,
  versionArgs: readonly string[]
): Promise<string | null> {
  try {
    const result = await runProcess({
      program: binaryPath,
      args: [...versionArgs],
      timeoutMs: CLI_VERSION_TIMEOUT_MS,
      maxOutputBytes: 64 * 1024,
      env: { ...process.env, CI: '1', NO_COLOR: '1' }
    })
    if (result.code !== 0 || result.timedOut) {
      return null
    }
    const combined = `${result.stdout}\n${result.stderr}`
    return extractSemverLike(combined)
  } catch {
    return null
  }
}

export function extractSemverLike(output: string): string | null {
  const match = output.match(/v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/)
  if (match?.[1]) {
    return match[1]
  }
  const firstLine = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
  return firstLine ? firstLine.slice(0, 48) : null
}

async function scanCachedClusterRepos(dataDir: string): Promise<ClusterCachedRepo[]> {
  const root = clusterReposRoot(dataDir)
  const dirEntries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const entries = dirEntries.filter((entry) => entry.isDirectory())
  const repos: ClusterCachedRepo[] = []
  for (const entry of entries) {
    const localPath = path.join(root, entry.name)
    let gitUrl: string | null = null
    try {
      const result = await runProcess({
        program: 'git',
        args: ['-C', localPath, 'config', '--get', 'remote.origin.url'],
        timeoutMs: 2_000,
        maxOutputBytes: 16 * 1024
      })
      gitUrl = result.code === 0 && !result.timedOut ? result.stdout.trim() || null : null
    } catch {
      // Ignore directories that are not git repos yet.
    }
    let updatedAt = Date.now()
    try {
      updatedAt = Math.floor((await stat(localPath)).mtimeMs)
    } catch {
      // Fallback to now.
    }
    repos.push({
      slug: entry.name,
      gitUrl,
      localPath,
      updatedAt
    })
  }
  return repos
}

async function scanCachedWorktrees(dataDir: string): Promise<ClusterCachedWorktree[]> {
  const root = clusterWorktreesRoot(dataDir)
  const repoDirs = await readdir(root, { withFileTypes: true }).catch(() => [])
  const worktrees: ClusterCachedWorktree[] = []
  for (const repoDir of repoDirs) {
    if (!repoDir.isDirectory()) {
      continue
    }
    const subPath = path.join(root, repoDir.name)
    const wtDirs = await readdir(subPath, { withFileTypes: true }).catch(() => [])
    for (const wtDir of wtDirs) {
      if (!wtDir.isDirectory()) {
        continue
      }
      const wtPath = path.join(subPath, wtDir.name)
      let updatedAt = Date.now()
      try {
        updatedAt = Math.floor((await stat(wtPath)).mtimeMs)
      } catch {
        // Fallback to now.
      }
      worktrees.push({
        repoSlug: repoDir.name,
        name: wtDir.name,
        path: wtPath,
        updatedAt
      })
    }
  }
  return worktrees.sort((a, b) => b.updatedAt - a.updatedAt)
}
