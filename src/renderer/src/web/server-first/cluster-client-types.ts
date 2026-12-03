export type ClusterNodeKind = 'master-builtin' | 'probe-worker'
export type ClusterNodeStatus = 'online' | 'offline' | 'updating'
export type ClusterRuntimeBridgeMode = 'builtin' | 'full' | 'probe-only'

export type ClusterCliInventoryItem = {
  id: string
  name: string
  binary: string
  installed: boolean
  version: string | null
  path: string | null
}

export type ClusterCachedRepo = {
  slug: string
  gitUrl: string | null
  localPath: string
  updatedAt: number
}

export type ClusterCachedWorktree = {
  repoSlug: string
  name: string
  path: string
  updatedAt: number
}

export type ClusterNodeTelemetry = {
  hostname: string
  platform: string
  arch: string
  cpuCores: number
  cpuUsedPct?: number | null
  loadAvg1m: number | null
  loadAvg5m?: number | null
  loadAvg15m?: number | null
  memTotalBytes: number
  memFreeBytes: number
  memAvailableBytes?: number
  memUsedBytes?: number
  diskTotalBytes: number | null
  diskFreeBytes: number | null
  diskUsedBytes?: number | null
  diskMountPath?: string
  uptimeSeconds: number
  activeWorkspaces: number
  installedClis: ClusterCliInventoryItem[]
  cachedRepos: ClusterCachedRepo[]
  worktrees?: ClusterCachedWorktree[]
  collectedAt: number
}

export type ClusterNodeSummary = {
  id: string
  name: string
  kind: ClusterNodeKind
  status: ClusterNodeStatus
  cordoned: boolean
  labels: string[]
  agentVersion: string | null
  runtimeBridge: ClusterRuntimeBridgeMode
  createdAt: number
  lastSeenAt: number
  telemetry: ClusterNodeTelemetry | null
}

export type ClusterProjectRecord = {
  id: string
  name: string
  gitUrl: string
  defaultBranch: string
  requiredLabels: string[]
  preferredCli: string | null
  createdAt: number
  updatedAt: number
}

export type ClusterJoinTokenSummary = {
  id: string
  label: string
  defaultLabels: string[]
  singleUse: boolean
  usedCount: number
  createdAt: number
  expiresAt: number
  revokedAt: number | null
}

export type ClusterJobKind =
  | 'cli-install'
  | 'cli-upgrade'
  | 'cli-upgrade-all'
  | 'worker-self-update'
  | 'workspace-hydrate'

export type ClusterJobStatus = 'queued' | 'running' | 'succeeded' | 'failed'

export type ClusterJobRecord = {
  id: string
  nodeId: string
  nodeName: string
  kind: ClusterJobKind
  payload: Record<string, unknown>
  status: ClusterJobStatus
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
  exitCode: number | null
  error: string | null
  result: Record<string, unknown> | null
  logs: string[]
}

export type ClusterAgentCatalogEntry = {
  id: string
  name: string
  binary: string
  category: 'primary' | 'ecosystem'
  posixInstallCommand: string | null
  posixUpgradeCommand: string | null
}

export type ClusterOverviewResponse = {
  masterName: string
  masterOrigin: string
  latestWorkerVersion: string | null
  nodes: ClusterNodeSummary[]
  projects: ClusterProjectRecord[]
  joinTokens: ClusterJoinTokenSummary[]
  jobs: ClusterJobRecord[]
  agentCatalog: ClusterAgentCatalogEntry[]
}

export type ClusterJoinTokenCreated = {
  token: string
  summary: ClusterJoinTokenSummary
  commands: {
    curlCommand: string
    dockerCommand: string
    masterOrigin: string
  }
}

export type ClusterScheduleCandidate = {
  nodeId: string
  nodeName: string
  eligible: boolean
  score: number
  reasons: string[]
  disqualifiedReason?: string
  needsCliInstall?: boolean
}

export type ClusterScheduleDecision =
  | {
      ok: true
      selectedNode: ClusterNodeSummary
      score: number
      reasons: string[]
      needsCliInstall: boolean
      candidates: ClusterScheduleCandidate[]
    }
  | {
      ok: false
      error: string
      message: string
      candidates: ClusterScheduleCandidate[]
    }

export type ClusterScheduleExecuteResponse = {
  ok: boolean
  decision: ClusterScheduleDecision
  job: ClusterJobRecord
  cliInstallJob?: ClusterJobRecord
  hydrated?: {
    repoPath?: string
    worktreePath?: string
    branchName?: string
    baseBranch?: string
  } | null
}
