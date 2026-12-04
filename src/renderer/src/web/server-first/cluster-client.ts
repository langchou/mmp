import { useCallback, useSyncExternalStore } from 'react'
import { translate } from '@/i18n/i18n'
import { createClusterRealtimeClient, type WaitForClusterJobOptions } from './cluster-client-events'
import {
  ClusterClientError,
  type ClusterJobRecord,
  type ClusterJoinTokenCreated,
  type ClusterJoinTokenCreateInput,
  type ClusterNodeJobActionPayload,
  type ClusterNodePatchInput,
  type ClusterNodeSummary,
  type ClusterOverviewResponse,
  type ClusterProjectRecord,
  type ClusterProjectUpsertInput,
  type ClusterScheduleCandidate,
  type ClusterScheduleDecision,
  type ClusterScheduleExecuteInput,
  type ClusterScheduleExecuteResponse,
  type ClusterSchedulePreviewInput
} from './cluster-client-types'
import {
  isServerFirstActive,
  notifyMmpServerSessionExpired,
  useMmpServerAuth
} from './server-bootstrap'

export { ClusterClientError } from './cluster-client-types'
export type * from './cluster-client-types'
export type { WaitForClusterJobOptions } from './cluster-client-events'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isServerFirstWebClient(): boolean {
  return isServerFirstActive()
}

function isClusterJobRecord(value: unknown): value is ClusterJobRecord {
  return isRecord(value) && typeof value.id === 'string' && typeof value.status === 'string'
}

function isClusterScheduleDecision(value: unknown): value is ClusterScheduleDecision {
  return isRecord(value) && typeof value.ok === 'boolean' && Array.isArray(value.candidates)
}

async function clusterFetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init
  })
  const rawPayload: unknown = await response.json().catch(() => null)
  const payload = isRecord(rawPayload) ? rawPayload : null
  if (response.status === 401) {
    resetSharedClusterOverview()
    notifyMmpServerSessionExpired()
  }
  if (!response.ok) {
    const job = isClusterJobRecord(payload?.job) ? payload.job : undefined
    const decision = isClusterScheduleDecision(payload?.decision) ? payload.decision : undefined
    const code =
      typeof payload?.error === 'string' && payload.error.trim() ? payload.error.trim() : undefined
    const message =
      (typeof job?.error === 'string' && job.error.trim()) ||
      (typeof payload?.message === 'string' && payload.message.trim()) ||
      code ||
      `Request failed (${response.status})`
    throw new ClusterClientError(message, {
      status: response.status,
      code,
      job,
      decision,
      payload
    })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: every caller invokes clusterFetchJson<T> against its typed Master /api/cluster/* HTTP response schema.
  return (payload ?? {}) as T
}

export function fetchClusterOverview(): Promise<ClusterOverviewResponse> {
  return clusterFetchJson<ClusterOverviewResponse>('/api/cluster/overview')
}

export function fetchClusterJob(jobId: string): Promise<{ job: ClusterJobRecord }> {
  return clusterFetchJson<{ job: ClusterJobRecord }>(
    `/api/cluster/jobs/${encodeURIComponent(jobId)}`
  )
}

export function createClusterJoinToken(
  input: ClusterJoinTokenCreateInput
): Promise<ClusterJoinTokenCreated> {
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
  patch: ClusterNodePatchInput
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
  payload: ClusterNodeJobActionPayload
): Promise<{ job: ClusterJobRecord }> {
  return clusterFetchJson<{ job: ClusterJobRecord }>(
    `/api/cluster/nodes/${encodeURIComponent(nodeId)}/jobs`,
    { method: 'POST', body: JSON.stringify(payload) }
  )
}

export function broadcastClusterJob(
  payload: ClusterNodeJobActionPayload,
  nodeIds?: string[]
): Promise<{ jobs: ClusterJobRecord[]; skipped: { nodeId: string; reason: string }[] }> {
  return clusterFetchJson('/api/cluster/jobs/broadcast', {
    method: 'POST',
    body: JSON.stringify({ ...payload, ...(nodeIds ? { nodeIds } : {}) })
  })
}

export function upsertClusterProject(
  input: ClusterProjectUpsertInput
): Promise<{ project: ClusterProjectRecord }> {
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

export async function previewClusterSchedule(
  input: ClusterSchedulePreviewInput
): Promise<ClusterScheduleDecision> {
  const response = await fetch('/api/cluster/schedule', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, execute: false })
  })
  if (response.status === 401) {
    resetSharedClusterOverview()
    notifyMmpServerSessionExpired()
  }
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
    message:
      payload.message ||
      translate(
        'mmp.cluster.schedule.noMatchingNode',
        'No eligible online node matches the requirements'
      ),
    candidates: payload.candidates || []
  }
}

export function executeClusterSchedule(
  input: ClusterScheduleExecuteInput
): Promise<ClusterScheduleExecuteResponse> {
  return clusterFetchJson<ClusterScheduleExecuteResponse>('/api/cluster/schedule', {
    method: 'POST',
    body: JSON.stringify({ ...input, execute: true })
  })
}

export async function executeClusterScheduleAsync(
  input: ClusterScheduleExecuteInput
): Promise<ClusterScheduleExecuteResponse> {
  const response = await clusterFetchJson<ClusterScheduleExecuteResponse>('/api/cluster/schedule', {
    method: 'POST',
    body: JSON.stringify({ ...input, execute: true, async: true })
  })
  if (response.job) {
    realtimeClient.seedJob(response.job)
  }
  if (response.cliInstallJob) {
    realtimeClient.seedJob(response.cliInstallJob)
  }
  return response
}

const realtimeClient = createClusterRealtimeClient({
  fetchOverview: fetchClusterOverview,
  fetchJob: fetchClusterJob
})

export function resetSharedClusterOverview(): void {
  realtimeClient.reset()
}

export function refreshSharedClusterOverview(): Promise<ClusterOverviewResponse | null> {
  return realtimeClient.refresh()
}

export function waitForClusterJobViaClient(
  jobId: string,
  options?: WaitForClusterJobOptions
): Promise<ClusterJobRecord> {
  return realtimeClient.waitForJob(jobId, options)
}

export function useClusterOverview(options: { pollIntervalMs?: number; enabled?: boolean } = {}): {
  overview: ClusterOverviewResponse | null
  error: string | null
  loading: boolean
  refresh: () => Promise<ClusterOverviewResponse | null>
} {
  const serverAuth = useMmpServerAuth()
  const serverFirstReady =
    Boolean((globalThis as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__) &&
    serverAuth?.status?.enabled === true &&
    serverAuth.status.authenticated === true
  const enabled = (options.enabled ?? true) && serverFirstReady
  const pollIntervalMs = options.pollIntervalMs ?? 8_000
  const refresh = useCallback(() => refreshSharedClusterOverview(), [])
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!enabled) {
        return () => {}
      }
      return realtimeClient.addSubscriber({
        onChange: onStoreChange,
        pollIntervalMs
      })
    },
    [enabled, pollIntervalMs]
  )
  const snapshot = useSyncExternalStore(
    subscribe,
    realtimeClient.getSnapshot,
    realtimeClient.getSnapshot
  )

  const overview = enabled ? snapshot.overview : null
  const error = enabled ? snapshot.error : null
  return {
    overview,
    error,
    loading: enabled && overview === null && error === null,
    refresh
  }
}
