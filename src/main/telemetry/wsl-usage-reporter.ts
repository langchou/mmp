// Windows-only daily usage; gather registry/WSL state only while transmission is enabled. Reuse confirmed running distros, otherwise share one probe when user distros exist.
import { join } from 'node:path'
import type { Store } from '../persistence/loading-store/store'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import {
  getRepoExecutionHostId,
  parseExecutionHostId
} from '../../shared/execution-host/execution-host'
import { listEnvironments } from '../../shared/remote-runtime/host-store/runtime-environment-store'
import { isWslHostRuntimeEnvironment } from '../../shared/remote-runtime/host-catalog/runtime-environments'
import { resolveLocalWorkspaceRuntime } from '../workspaces/execution-host/local-project-runtime-resolution'
import { getCachedWslAvailability } from '../wsl/discovery/wsl-availability'
import { getCachedWslDistros } from '../wsl/discovery/distro-catalog'
import { listConfirmedRunningWslDistros } from '../wsl/discovery/wsl-background-distro-gate'
import { filterUserWslDistros } from '../wsl/discovery/wsl-distro-list-output'
import { peekConfirmedRunningWslDistros } from '../wsl/discovery/wsl-running-distro-cache'
import { loadWindowsNativeRegistry, WINDOWS_REG_SZ } from '../windows/windows-native-registry'
import { readWslDistroRegistrations } from '../wsl/discovery/wsl-distro-registry-id'
import { listWslHostDistros } from '../wsl/host-lifecycle/wsl-host-distro-list'
import {
  wslHostsAppliedMovedProjects,
  wslHostsAppliedPolicyState,
  wslHostsGateOpen,
  wslHostsGateState
} from '../wsl/host-lifecycle/wsl-host-gate'
import { isForeignLink, readWorktreeLinks } from '../git/worktrees/removal/worktree-prune-guard'
import {
  classifyLocalWslProject,
  classifyWslHostProject,
  type WslUsageProject,
  type WslUsageSnapshotInput
} from './wsl-usage-snapshot'

export const WSL_USAGE_SNAPSHOT_INTERVAL_MS = 24 * 60 * 60 * 1000
const WSL_MSI_KEY = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Lxss\\MSI'

/** The WSL package version the MSI installer records; null for inbox/Store WSL or no addon. */
function readWslPackageVersion(): string | null {
  try {
    const registry = loadWindowsNativeRegistry()
    const entry = Object.entries(registry.getRegistryKey(registry.HK.LM, WSL_MSI_KEY) ?? {}).find(
      ([name]) => name.toLowerCase() === 'version'
    )?.[1]
    return entry?.type === WINDOWS_REG_SZ && typeof entry.value === 'string' ? entry.value : null
  } catch {
    return null
  }
}

export type WslUsageStore = Pick<Store, 'getRepos' | 'getProjects'> & {
  getSettings: () => Partial<Pick<GlobalSettings, 'localWindowsRuntimeDefault'>>
}

export function collectWslProjects(
  store: WslUsageStore,
  gateOpen: boolean,
  readHostDistros: () => Map<string, string>,
  defaultDistro: string | null
): WslUsageProject[] {
  const projects: WslUsageProject[] = []
  let wslHostDistroByEnvironment: Map<string, string> | null = null
  for (const repo of store.getRepos()) {
    const host = parseExecutionHostId(getRepoExecutionHostId(repo))
    if (!host || host.kind === 'local') {
      const project = classifyLocalWslProject(
        repo,
        resolveLocalWorkspaceRuntime(store, repo, repo.path)
      )
      if (project) {
        // Resolve null distro to the default so distinct counts do not invent another distro.
        projects.push({ ...project, distro: project.distro ?? defaultDistro })
      }
      continue
    }
    // Gated-off WSL hosts are never listed or reached, so they don't count as usage either.
    if (host.kind !== 'runtime' || !gateOpen) {
      continue
    }
    wslHostDistroByEnvironment ??= readHostDistros()
    const distro = wslHostDistroByEnvironment.get(host.environmentId)
    if (distro) {
      projects.push(classifyWslHostProject(repo, distro))
    }
  }
  return projects
}

/**
 * Windows-drive WSL git repos with a linked worktree whose link is a Linux path (WSL Git made it).
 * File reads only, one folder per such repo; no Git is spawned, so a repo whose `.git` is a file
 * (bare, or itself a linked worktree) reads as having none.
 */
export async function countWindowsDriveReposWithWslWorktrees(
  store: WslUsageStore
): Promise<number> {
  let total = 0
  for (const repo of store.getRepos()) {
    const host = parseExecutionHostId(getRepoExecutionHostId(repo))
    if (host && host.kind !== 'local') {
      continue
    }
    const project = classifyLocalWslProject(
      repo,
      resolveLocalWorkspaceRuntime(store, repo, repo.path)
    )
    if (project?.location !== 'windows_drive' || project.kind !== 'git') {
      continue
    }
    const links = await readWorktreeLinks(join(repo.path, '.git', 'worktrees'))
    // As Windows Git would read it: a POSIX link, not a `//server/share` one.
    if (links.some(({ link }) => isForeignLink(link, false))) {
      total += 1
    }
  }
  return total
}

async function readWslHostDistros(userDataPath: string): Promise<Map<string, string>> {
  try {
    return new Map(
      (await listEnvironments(userDataPath))
        .filter(isWslHostRuntimeEnvironment)
        .map((environment) => [environment.id, environment.orcadDeployment.distro])
    )
  } catch {
    return new Map()
  }
}

/**
 * Reuse a confirmed running list; otherwise one shared probe, and none when no user distro exists
 * or no Orca project uses WSL: telemetry alone shouldn't run `wsl.exe` (#28167). Null: not probed.
 */
export async function listRunningDistrosForSnapshot(
  registrations: readonly { distro: string }[] | null,
  hasWslProjects: boolean,
  peek: () => readonly string[] | null = peekConfirmedRunningWslDistros,
  probe: () => Promise<string[]> = listConfirmedRunningWslDistros
): Promise<string[] | null> {
  const cached = peek()
  if (cached) {
    return [...cached]
  }
  const userNames = filterUserWslDistros((registrations ?? []).map(({ distro }) => distro))
  if (userNames.length === 0) {
    return []
  }
  return hasWslProjects ? probe() : null
}

export async function gatherWslUsageSnapshotInput(
  store: WslUsageStore,
  userDataPath: string
): Promise<WslUsageSnapshotInput> {
  const gateOpen = wslHostsGateOpen()
  const registrations = await readWslDistroRegistrations()
  const hostDistros = gateOpen ? await readWslHostDistros(userDataPath) : new Map<string, string>()
  const projects = collectWslProjects(
    store,
    gateOpen,
    () => hostDistros,
    getCachedWslDistros()?.[0] ?? null
  )
  let distrosRunningKnown = true
  const userDistros = await listWslHostDistros({
    readRegistrations: async () => registrations,
    readRunning: async () => {
      const running = await listRunningDistrosForSnapshot(registrations, projects.length > 0)
      distrosRunningKnown = running !== null
      return { status: 'confirmed', distros: running ?? [] }
    }
  })
  return {
    registeredDistroCount: registrations?.length ?? null,
    distrosRunningKnown,
    // A confirmed read never yields 'unverifiable'; the snapshot's schema keeps its two states.
    userDistros: userDistros.map(({ version, state }) => ({
      version,
      state: state === 'running' ? 'running' : 'stopped'
    })),
    wslPackageVersion: readWslPackageVersion(),
    wslAvailableCached: getCachedWslAvailability(),
    projects,
    windowsDriveReposWithWslWorktrees: await countWindowsDriveReposWithWslWorktrees(store),
    wslHostsGateOpen: gateOpen,
    wslHostsGateState: wslHostsGateState(),
    wslHostsPolicy: wslHostsAppliedPolicyState(),
    wslHostsMovedProjects: wslHostsAppliedMovedProjects()
  }
}

export type WslUsageReporterDeps = {
  now?: () => number
  platform?: NodeJS.Platform
  telemetryEnabled?: () => boolean
  gather?: () => Promise<WslUsageSnapshotInput>
}

export class WslUsageReporter {
  constructor(_store: WslUsageStore, _userDataPath: string, _deps: WslUsageReporterDeps = {}) {}

  start(): void {}

  stop(): void {}

  /** Zero-telemetry invariant: never gather or transmit WSL usage snapshots. */
  async reportIfDue(): Promise<boolean> {
    return false
  }
}
