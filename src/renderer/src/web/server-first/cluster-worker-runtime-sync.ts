import { useEffect } from 'react'
import { useAppStore } from '@/store/index'
import {
  CLUSTER_WORKER_ENVIRONMENT_ID_PREFIX,
  clusterWorkerEnvironmentId,
  createClusterWorkerWebRuntimeEnvironment,
  redactStoredWebRuntimeEnvironment,
  type StoredWebRuntimeEnvironment
} from '../pairing/web-runtime-environment'
import {
  getClientForEnvironment,
  listAllStoredWebRuntimeEnvironments,
  manuallyDisconnectedEnvironmentIds,
  removeSecondaryWebRuntimeEnvironment,
  upsertSecondaryWebRuntimeEnvironment,
  webRuntimeState
} from '../runtime/client/web-runtime-session'
import { useClusterOverview, type ClusterNodeSummary } from './cluster-client'
import { parseBootstrapOfferUrl } from './server-bootstrap'

type WorkerBootstrapHttpResponse = {
  ok?: boolean
  workerId?: string
  nodeName?: string
  offerUrl?: string
  endpoint?: string
  publicKeyB64?: string
  runtimeId?: string
  error?: string
  message?: string
}

const BOOTSTRAP_RETRY_BACKOFF_MS = 15_000
const inflightWorkerBootstraps = new Map<string, Promise<StoredWebRuntimeEnvironment | null>>()
const failedBootstrapAtByWorkerId = new Map<string, number>()

function storedWorkerMatchesCurrentLocation(
  environment: StoredWebRuntimeEnvironment,
  workerId: string
): boolean {
  const endpointEntry =
    environment.endpoints.find((entry) => entry.id === environment.preferredEndpointId) ??
    environment.endpoints[0]
  if (!endpointEntry?.endpoint) {
    return false
  }
  try {
    const url = new URL(endpointEntry.endpoint)
    const expectedPath = `/api/cluster/workers/${encodeURIComponent(workerId)}/rpc`
    if (url.host !== window.location.host || url.pathname !== expectedPath) {
      return false
    }
    return window.location.protocol === 'https:'
      ? url.protocol === 'wss:'
      : url.protocol === 'ws:' || url.protocol === 'wss:'
  } catch {
    return false
  }
}

export function publishWebRuntimeEnvironmentsToStore(): void {
  useAppStore
    .getState()
    .setRuntimeEnvironments(
      listAllStoredWebRuntimeEnvironments().map(redactStoredWebRuntimeEnvironment)
    )
}

function parseBootstrapPayload(raw: unknown): WorkerBootstrapHttpResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {}
  }
  const obj: Record<string, unknown> = Object.fromEntries(Object.entries(raw))
  return {
    ok: typeof obj.ok === 'boolean' ? obj.ok : undefined,
    workerId: typeof obj.workerId === 'string' ? obj.workerId : undefined,
    nodeName: typeof obj.nodeName === 'string' ? obj.nodeName : undefined,
    offerUrl: typeof obj.offerUrl === 'string' ? obj.offerUrl : undefined,
    endpoint: typeof obj.endpoint === 'string' ? obj.endpoint : undefined,
    publicKeyB64: typeof obj.publicKeyB64 === 'string' ? obj.publicKeyB64 : undefined,
    runtimeId: typeof obj.runtimeId === 'string' ? obj.runtimeId : undefined,
    error: typeof obj.error === 'string' ? obj.error : undefined,
    message: typeof obj.message === 'string' ? obj.message : undefined
  }
}

async function fetchWorkerBootstrapEnvironment(
  node: ClusterNodeSummary
): Promise<StoredWebRuntimeEnvironment | null> {
  const envId = clusterWorkerEnvironmentId(node.id)
  const previousEnvironment = webRuntimeState.secondaryEnvironments.get(envId) ?? null
  const response = await fetch(`/api/cluster/nodes/${encodeURIComponent(node.id)}/bootstrap`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  })
  const payload = parseBootstrapPayload(await response.json().catch(() => null))
  if (!response.ok || !payload.ok || !payload.offerUrl) {
    throw new Error(
      payload.message || payload.error || `Worker bootstrap failed (${response.status})`
    )
  }
  const offer = parseBootstrapOfferUrl(payload.offerUrl)
  if (!offer || offer.scope === 'mobile') {
    throw new Error('Worker bootstrap returned an invalid runtime pairing offer.')
  }
  return upsertSecondaryWebRuntimeEnvironment(
    createClusterWorkerWebRuntimeEnvironment({
      workerId: node.id,
      name: payload.nodeName?.trim() || node.name,
      offer,
      previousEnvironment
    })
  )
}

function warmWorkerClient(environment: StoredWebRuntimeEnvironment): void {
  if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
    return
  }
  try {
    getClientForEnvironment(environment)
    void useAppStore.getState().refreshRuntimeEnvironmentStatus(environment.id)
  } catch {
    // Status polling and retries recover transient connection errors.
  }
}

export async function ensureClusterWorkerRuntimeEnvironment(
  node: ClusterNodeSummary,
  options: { forceRebootstrap?: boolean } = {}
): Promise<StoredWebRuntimeEnvironment | null> {
  if (node.kind !== 'probe-worker' || node.status !== 'online' || node.runtimeBridge !== 'full') {
    return null
  }
  const envId = clusterWorkerEnvironmentId(node.id)
  const existing = webRuntimeState.secondaryEnvironments.get(envId) ?? null
  if (
    !options.forceRebootstrap &&
    existing &&
    storedWorkerMatchesCurrentLocation(existing, node.id)
  ) {
    const synced =
      existing.name !== node.name
        ? upsertSecondaryWebRuntimeEnvironment({
            ...existing,
            name: node.name,
            updatedAt: Date.now()
          })
        : existing
    warmWorkerClient(synced)
    return synced
  }
  const inflight = inflightWorkerBootstraps.get(node.id)
  if (inflight) {
    return inflight
  }
  const pending = fetchWorkerBootstrapEnvironment(node)
    .then((env) => {
      failedBootstrapAtByWorkerId.delete(node.id)
      if (env) {
        publishWebRuntimeEnvironmentsToStore()
        warmWorkerClient(env)
      }
      return env
    })
    .catch((error: unknown) => {
      failedBootstrapAtByWorkerId.set(node.id, Date.now())
      console.warn(`[cluster-sync] Failed to bootstrap worker ${node.id}:`, error)
      return null
    })
    .finally(() => inflightWorkerBootstraps.delete(node.id))
  inflightWorkerBootstraps.set(node.id, pending)
  return pending
}

async function syncClusterWorkerRuntimeEnvironments(
  nodes: readonly ClusterNodeSummary[],
  isCancelled: () => boolean
): Promise<void> {
  const workerNodes = nodes.filter((node) => node.kind === 'probe-worker')
  const presentEnvIds = new Set(workerNodes.map((node) => clusterWorkerEnvironmentId(node.id)))
  let catalogChanged = false

  for (const existingId of Array.from(webRuntimeState.secondaryEnvironments.keys())) {
    if (
      existingId.startsWith(CLUSTER_WORKER_ENVIRONMENT_ID_PREFIX) &&
      !presentEnvIds.has(existingId) &&
      removeSecondaryWebRuntimeEnvironment(existingId)
    ) {
      catalogChanged = true
    }
  }

  const now = Date.now()
  for (const node of workerNodes) {
    if (isCancelled() || node.status !== 'online' || node.runtimeBridge !== 'full') {
      continue
    }
    const envId = clusterWorkerEnvironmentId(node.id)
    const existing = webRuntimeState.secondaryEnvironments.get(envId)
    if (!existing || !storedWorkerMatchesCurrentLocation(existing, node.id)) {
      if (now - (failedBootstrapAtByWorkerId.get(node.id) ?? 0) < BOOTSTRAP_RETRY_BACKOFF_MS) {
        continue
      }
      if (await ensureClusterWorkerRuntimeEnvironment(node)) {
        catalogChanged = true
      }
      continue
    }
    if (existing.name !== node.name) {
      upsertSecondaryWebRuntimeEnvironment({ ...existing, name: node.name, updatedAt: now })
      catalogChanged = true
    }
    if (!webRuntimeState.clientsByEnvironmentId.has(envId)) {
      warmWorkerClient(existing)
      catalogChanged = true
    }
  }

  if (isCancelled()) {
    return
  }
  const storeCount = useAppStore.getState().runtimeEnvironments.length
  if (catalogChanged || storeCount !== listAllStoredWebRuntimeEnvironments().length) {
    publishWebRuntimeEnvironmentsToStore()
    void useAppStore.getState().fetchReposForAllHosts()
  }
}

export function useClusterWorkerRuntimeSync(enabled: boolean): void {
  const { overview } = useClusterOverview({ enabled, pollIntervalMs: 8_000 })
  useEffect(() => {
    if (!enabled || !overview?.nodes) {
      return
    }
    let cancelled = false
    void syncClusterWorkerRuntimeEnvironments(overview.nodes, () => cancelled)
    return () => {
      cancelled = true
    }
  }, [enabled, overview])
}
