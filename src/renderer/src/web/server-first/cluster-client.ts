import { useCallback, useEffect, useState } from 'react'
import { translate } from '@/i18n/i18n'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  isServerFirstActive,
  notifyMmpServerSessionExpired,
  useMmpServerAuth
} from './server-bootstrap'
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

export { ClusterClientError } from './cluster-client-types'
export type * from './cluster-client-types'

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

type OverviewSubscriber = { onChange: () => void; pollIntervalMs: number }

let sharedOverview: ClusterOverviewResponse | null = null
let sharedError: string | null = null
let inflightRefresh: Promise<ClusterOverviewResponse | null> | null = null
const overviewSubscribers = new Set<OverviewSubscriber>()
let activeIntervalMs: number | null = null
let disposeOverviewPoll: (() => void) | null = null

function notifyOverviewListeners(): void {
  for (const subscriber of overviewSubscribers) {
    subscriber.onChange()
  }
}

function reconcileOverviewPolling(): void {
  let minIntervalMs = Number.POSITIVE_INFINITY
  for (const subscriber of overviewSubscribers) {
    if (subscriber.pollIntervalMs > 0 && subscriber.pollIntervalMs < minIntervalMs) {
      minIntervalMs = subscriber.pollIntervalMs
    }
  }
  const nextIntervalMs = Number.isFinite(minIntervalMs) ? minIntervalMs : null
  if (nextIntervalMs === activeIntervalMs) {
    return
  }
  disposeOverviewPoll?.()
  disposeOverviewPoll = null
  activeIntervalMs = nextIntervalMs
  if (nextIntervalMs !== null) {
    disposeOverviewPoll = installWindowVisibilityInterval({
      run: () => void refreshSharedClusterOverview(),
      intervalMs: nextIntervalMs,
      slowWhileUnfocused: true
    })
  }
}

export function resetSharedClusterOverview(): void {
  sharedOverview = null
  sharedError = null
  notifyOverviewListeners()
}

export function refreshSharedClusterOverview(): Promise<ClusterOverviewResponse | null> {
  if (!isServerFirstActive()) {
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
  const serverAuth = useMmpServerAuth()
  const serverFirstReady =
    Boolean((globalThis as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__) &&
    serverAuth?.status?.enabled === true &&
    serverAuth.status.authenticated === true
  const enabled = (options.enabled ?? true) && serverFirstReady
  const pollIntervalMs = options.pollIntervalMs ?? 8_000
  const [, setVersion] = useState(0)
  const refresh = useCallback(() => refreshSharedClusterOverview(), [])

  useEffect(() => {
    if (!enabled) {
      return
    }
    const subscriber: OverviewSubscriber = {
      onChange: () => setVersion((v) => v + 1),
      pollIntervalMs
    }
    overviewSubscribers.add(subscriber)
    reconcileOverviewPolling()
    if (pollIntervalMs <= 0 || sharedOverview === null) {
      void refreshSharedClusterOverview()
    }
    return () => {
      overviewSubscribers.delete(subscriber)
      reconcileOverviewPolling()
    }
  }, [enabled, pollIntervalMs])

  return {
    overview: enabled ? sharedOverview : null,
    error: enabled ? sharedError : null,
    loading: enabled && sharedOverview === null && sharedError === null,
    refresh
  }
}
