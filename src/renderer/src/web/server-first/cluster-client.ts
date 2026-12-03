import { useCallback, useEffect, useState } from 'react'
import type {
  ClusterJobRecord,
  ClusterJoinTokenCreated,
  ClusterNodeSummary,
  ClusterOverviewResponse,
  ClusterProjectRecord,
  ClusterScheduleCandidate,
  ClusterScheduleDecision,
  ClusterScheduleExecuteResponse
} from './cluster-client-types'

export type * from './cluster-client-types'

export function isServerFirstWebClient(): boolean {
  return Boolean((globalThis as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__)
}

async function clusterFetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers
    },
    ...init
  })
  const payload = (await response.json().catch(() => ({}))) as T & {
    error?: string
    message?: string
  }
  if (!response.ok) {
    throw new Error(payload.message || payload.error || `Request failed (${response.status})`)
  }
  return payload
}

export function fetchClusterOverview(): Promise<ClusterOverviewResponse> {
  return clusterFetchJson<ClusterOverviewResponse>('/api/cluster/overview')
}

export function createClusterJoinToken(input: {
  label?: string
  defaultLabels?: string[]
  ttlSeconds?: number
  singleUse?: boolean
}): Promise<ClusterJoinTokenCreated> {
  return clusterFetchJson<ClusterJoinTokenCreated>('/api/cluster/join-tokens', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export function revokeClusterJoinToken(tokenId: string): Promise<{ ok: boolean }> {
  return clusterFetchJson<{ ok: boolean }>(
    `/api/cluster/join-tokens/${encodeURIComponent(tokenId)}`,
    { method: 'DELETE' }
  )
}

export function updateClusterNode(
  nodeId: string,
  patch: { name?: string; cordoned?: boolean; labels?: string[] }
): Promise<{ node: ClusterNodeSummary }> {
  return clusterFetchJson<{ node: ClusterNodeSummary }>(
    `/api/cluster/nodes/${encodeURIComponent(nodeId)}`,
    { method: 'PATCH', body: JSON.stringify(patch) }
  )
}

export function removeClusterNode(nodeId: string): Promise<{ ok: boolean }> {
  return clusterFetchJson<{ ok: boolean }>(`/api/cluster/nodes/${encodeURIComponent(nodeId)}`, {
    method: 'DELETE'
  })
}

export function dispatchClusterNodeJob(
  nodeId: string,
  payload:
    | { kind: 'cli-install'; agentId: string }
    | { kind: 'cli-upgrade'; agentId: string }
    | { kind: 'cli-upgrade-all' }
    | { kind: 'worker-self-update' }
): Promise<{ job: ClusterJobRecord }> {
  return clusterFetchJson<{ job: ClusterJobRecord }>(
    `/api/cluster/nodes/${encodeURIComponent(nodeId)}/jobs`,
    { method: 'POST', body: JSON.stringify(payload) }
  )
}

export function broadcastClusterJob(
  payload:
    | { kind: 'cli-install'; agentId: string }
    | { kind: 'cli-upgrade'; agentId: string }
    | { kind: 'cli-upgrade-all' }
    | { kind: 'worker-self-update' },
  nodeIds?: string[]
): Promise<{ jobs: ClusterJobRecord[]; skipped: { nodeId: string; reason: string }[] }> {
  return clusterFetchJson('/api/cluster/jobs/broadcast', {
    method: 'POST',
    body: JSON.stringify({ ...payload, ...(nodeIds ? { nodeIds } : {}) })
  })
}

export function upsertClusterProject(input: {
  gitUrl: string
  name?: string
  defaultBranch?: string
  requiredLabels?: string[]
  preferredCli?: string | null
}): Promise<{ project: ClusterProjectRecord }> {
  return clusterFetchJson<{ project: ClusterProjectRecord }>('/api/cluster/projects', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export function deleteClusterProject(projectId: string): Promise<{ ok: boolean }> {
  return clusterFetchJson<{ ok: boolean }>(
    `/api/cluster/projects/${encodeURIComponent(projectId)}`,
    { method: 'DELETE' }
  )
}

export async function previewClusterSchedule(input: {
  projectId?: string
  gitUrl?: string
  requiredCli?: string | null
  requiredLabels?: string[]
  preferredNodeId?: string | null
  autoInstallMissingCli?: boolean
}): Promise<ClusterScheduleDecision> {
  const response = await fetch('/api/cluster/schedule', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, execute: false })
  })
  const payload = (await response.json().catch(() => ({}))) as {
    decision?: ClusterScheduleDecision
    error?: string
    message?: string
    candidates?: ClusterScheduleCandidate[]
  }
  if (payload.decision) {
    return payload.decision
  }
  return {
    ok: false,
    error: payload.error || 'schedule_failed',
    message: payload.message || '无法匹配满足条件的在线节点',
    candidates: payload.candidates || []
  }
}

export function executeClusterSchedule(input: {
  projectId?: string
  projectName?: string
  gitUrl?: string
  baseBranch?: string
  branchName?: string
  requiredCli?: string | null
  requiredLabels?: string[]
  preferredNodeId?: string | null
  autoInstallMissingCli?: boolean
}): Promise<ClusterScheduleExecuteResponse> {
  return clusterFetchJson<ClusterScheduleExecuteResponse>('/api/cluster/schedule', {
    method: 'POST',
    body: JSON.stringify({ ...input, execute: true })
  })
}

let sharedOverview: ClusterOverviewResponse | null = null
let sharedError: string | null = null
let inflightRefresh: Promise<ClusterOverviewResponse | null> | null = null
const overviewListeners = new Set<() => void>()

function notifyOverviewListeners(): void {
  for (const listener of overviewListeners) {
    listener()
  }
}

export function refreshSharedClusterOverview(): Promise<ClusterOverviewResponse | null> {
  if (!isServerFirstWebClient()) {
    return Promise.resolve(null)
  }
  if (inflightRefresh) {
    return inflightRefresh
  }
  inflightRefresh = fetchClusterOverview()
    .then((data) => {
      sharedOverview = data
      sharedError = null
      notifyOverviewListeners()
      return data
    })
    .catch((err) => {
      sharedError = err instanceof Error ? err.message : String(err)
      notifyOverviewListeners()
      return null
    })
    .finally(() => {
      inflightRefresh = null
    })
  return inflightRefresh
}

export function useClusterOverview(options: { pollIntervalMs?: number; enabled?: boolean } = {}): {
  overview: ClusterOverviewResponse | null
  error: string | null
  loading: boolean
  refresh: () => Promise<ClusterOverviewResponse | null>
} {
  const enabled = (options.enabled ?? true) && isServerFirstWebClient()
  const pollIntervalMs = options.pollIntervalMs ?? 8_000
  const [, setVersion] = useState(0)

  const refresh = useCallback(() => refreshSharedClusterOverview(), [])

  useEffect(() => {
    if (!enabled) {
      return
    }
    const onChange = () => setVersion((v) => v + 1)
    overviewListeners.add(onChange)
    void refreshSharedClusterOverview()
    const timer =
      pollIntervalMs > 0
        ? window.setInterval(() => {
            void refreshSharedClusterOverview()
          }, pollIntervalMs)
        : null
    return () => {
      overviewListeners.delete(onChange)
      if (timer !== null) {
        window.clearInterval(timer)
      }
    }
  }, [enabled, pollIntervalMs])

  return {
    overview: enabled ? sharedOverview : null,
    error: enabled ? sharedError : null,
    loading: enabled && sharedOverview === null && sharedError === null,
    refresh
  }
}
