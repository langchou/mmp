import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ServerAuthStore } from '../server-auth-store'
import { listClusterAgentCatalog } from './cluster-agent-catalog'
import type { ClusterControlPlane } from './cluster-control-plane'
import { loadWorkerBundleArtifact } from './cluster-join-script'
import type { ClusterStateChangeEvent } from './cluster-store'
import type * as ClusterTypes from './cluster-types'

const SSE_KEEPALIVE_IDLE_MS = 25_000
const SSE_OVERVIEW_COALESCE_MS = 50
const SSE_JOB_LOG_COALESCE_MS = 80
const SSE_JOB_LOG_FLUSH_THRESHOLD = 20
const OVERVIEW_JOB_LIMIT = 50

export type ClusterOverviewPayload = {
  masterName: string
  masterOrigin: string
  latestWorkerVersion: string | null
  nodes: ClusterTypes.ClusterNodeSummary[]
  projects: ClusterTypes.ClusterProjectRecord[]
  joinTokens: ClusterTypes.ClusterJoinTokenSummary[]
  jobs: ClusterTypes.ClusterJobRecord[]
  agentCatalog: readonly ClusterTypes.ClusterAgentCatalogEntry[]
}

const activeStreamsByPlane = new WeakMap<ClusterControlPlane, Set<() => void>>()

export function getActiveClusterEventStreamCount(controlPlane: ClusterControlPlane): number {
  return activeStreamsByPlane.get(controlPlane)?.size ?? 0
}

export function closeClusterEventStreams(controlPlane: ClusterControlPlane): void {
  for (const close of activeStreamsByPlane.get(controlPlane) ?? []) {
    close()
  }
}

export async function buildClusterOverviewPayload(
  controlPlane: ClusterControlPlane,
  authStore: ServerAuthStore,
  masterOrigin: string
): Promise<ClusterOverviewPayload> {
  const artifact = await Promise.resolve(loadWorkerBundleArtifact())
  return {
    masterName: authStore.getServerName(),
    masterOrigin,
    latestWorkerVersion: artifact?.version ?? null,
    nodes: controlPlane.store.listNodes(),
    projects: controlPlane.store.listProjects(),
    joinTokens: controlPlane.store.listJoinTokens(),
    jobs: controlPlane.store.listJobs(OVERVIEW_JOB_LIMIT),
    agentCatalog: listClusterAgentCatalog()
  }
}

const clearOptionalTimer = (timer: NodeJS.Timeout | null): null => {
  if (timer) {
    clearTimeout(timer)
  }
  return null
}

export async function handleClusterEventsSseRequest(
  request: IncomingMessage,
  response: ServerResponse,
  controlPlane: ClusterControlPlane,
  authStore: ServerAuthStore,
  masterOrigin: string
): Promise<void> {
  if (response.destroyed || response.writableEnded) {
    return
  }
  request.socket?.setTimeout?.(0)
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Content-Type-Options': 'nosniff'
  })
  response.flushHeaders()

  let closed = false
  let keepaliveTimer: NodeJS.Timeout | null = null
  let overviewTimer: NodeJS.Timeout | null = null
  let logFlushTimer: NodeJS.Timeout | null = null
  const pendingLogs = new Map<string, { nodeId: string; lines: string[]; totalLines: number }>()

  const scheduleIdleKeepalive = (): void => {
    keepaliveTimer = clearOptionalTimer(keepaliveTimer)
    if (!closed) {
      keepaliveTimer = setTimeout(() => {
        keepaliveTimer = null
        writeRaw(': keepalive\n\n')
      }, SSE_KEEPALIVE_IDLE_MS)
      keepaliveTimer.unref()
    }
  }

  const writeRaw = (chunk: string): boolean => {
    if (closed || response.destroyed || response.writableEnded) {
      cleanup()
      return false
    }
    try {
      response.write(chunk)
      scheduleIdleKeepalive()
      return true
    } catch {
      cleanup()
      return false
    }
  }

  const writeEvent = (name: string, payload: unknown, prefix = ''): void => {
    writeRaw(`${prefix}event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`)
  }

  const flushJobLogs = (targetJobId?: string): void => {
    const ids = targetJobId ? [targetJobId] : [...pendingLogs.keys()]
    for (const jobId of ids) {
      const entry = pendingLogs.get(jobId)
      if (entry) {
        pendingLogs.delete(jobId)
        writeEvent('job-log', { jobId, ...entry })
      }
    }
    if (pendingLogs.size === 0) {
      logFlushTimer = clearOptionalTimer(logFlushTimer)
    }
  }

  const handleStateChange = (event: ClusterStateChangeEvent): void => {
    if (closed) {
      return
    }
    if (event.type === 'overview') {
      if (!overviewTimer) {
        overviewTimer = setTimeout(() => {
          overviewTimer = null
          void buildClusterOverviewPayload(controlPlane, authStore, masterOrigin)
            .then((payload) => !closed && writeEvent('overview', payload))
            .catch(() => {})
        }, SSE_OVERVIEW_COALESCE_MS)
        overviewTimer.unref()
      }
      return
    }
    if (event.type === 'job') {
      flushJobLogs(event.job.id)
      writeEvent('job', { job: event.job })
      return
    }
    const existing = pendingLogs.get(event.jobId)
    if (existing) {
      existing.lines.push(...event.lines)
      existing.totalLines = event.totalLines
    } else {
      pendingLogs.set(event.jobId, {
        nodeId: event.nodeId,
        lines: [...event.lines],
        totalLines: event.totalLines
      })
    }
    if ((pendingLogs.get(event.jobId)?.lines.length ?? 0) >= SSE_JOB_LOG_FLUSH_THRESHOLD) {
      flushJobLogs(event.jobId)
    } else if (!logFlushTimer) {
      logFlushTimer = setTimeout(() => flushJobLogs(), SSE_JOB_LOG_COALESCE_MS)
      logFlushTimer.unref()
    }
  }

  let streamSet = activeStreamsByPlane.get(controlPlane)
  if (!streamSet) {
    streamSet = new Set()
    activeStreamsByPlane.set(controlPlane, streamSet)
  }
  const unsubscribe = controlPlane.store.onStateChanged(handleStateChange)

  const cleanup = (): void => {
    if (closed) {
      return
    }
    closed = true
    unsubscribe()
    streamSet.delete(cleanup)
    keepaliveTimer = clearOptionalTimer(keepaliveTimer)
    overviewTimer = clearOptionalTimer(overviewTimer)
    logFlushTimer = clearOptionalTimer(logFlushTimer)
    pendingLogs.clear()
    request.off('close', cleanup)
    response.off('close', cleanup)
    response.off('error', cleanup)
    if (!response.destroyed && !response.writableEnded) {
      response.end()
    }
  }

  streamSet.add(cleanup)
  request.on('close', cleanup)
  response.on('close', cleanup)
  response.on('error', cleanup)

  const snapshot = await buildClusterOverviewPayload(controlPlane, authStore, masterOrigin)
  if (!closed) {
    writeEvent('snapshot', snapshot, 'retry: 3000\n')
  }
}
