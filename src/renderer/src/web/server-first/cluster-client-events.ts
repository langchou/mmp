import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  waitForClusterJobWithHost,
  type WaitForClusterJobOptions
} from './cluster-client-job-waiter'
import { isServerFirstActive } from './server-bootstrap'
import type {
  ClusterJobLogEventPayload,
  ClusterJobRecord,
  ClusterOverviewResponse
} from './cluster-client-types'

export type { WaitForClusterJobOptions }

const MAX_CLIENT_JOBS = 50
const MAX_CLIENT_JOB_LOG_LINES = 250
const SSE_RECONNECT_BASE_MS = 5_000
const SSE_RECONNECT_MAX_MS = 30_000

export type OverviewSubscriber = { onChange: () => void; pollIntervalMs: number }
export type ClusterOverviewSnapshot = {
  overview: ClusterOverviewResponse | null
  error: string | null
}

function parseJsonEvent<T>(event: MessageEvent): T | null {
  if (typeof event.data !== 'string' || !event.data) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(event.data)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: validated JSON object frame from Master /api/cluster/events SSE schema.
    return parsed as T
  } catch {
    return null
  }
}

export function createClusterRealtimeClient(deps: {
  fetchOverview: () => Promise<ClusterOverviewResponse>
  fetchJob: (jobId: string) => Promise<{ job: ClusterJobRecord }>
}) {
  let sharedOverview: ClusterOverviewResponse | null = null
  let sharedError: string | null = null
  let currentSnapshot: ClusterOverviewSnapshot = { overview: null, error: null }
  let inflightRefresh: Promise<ClusterOverviewResponse | null> | null = null
  const overviewSubscribers = new Set<OverviewSubscriber>()
  const jobWatchers = new Map<string, Set<(job: ClusterJobRecord) => void>>()
  const knownJobsById = new Map<string, ClusterJobRecord>()

  let activeEventSource: EventSource | null = null
  let sseHealthy = false
  let sseReconnectAttempts = 0
  let sseReconnectTimer: number | null = null
  let activeFallbackIntervalMs: number | null = null
  let disposeFallbackPoll: (() => void) | null = null

  const hasAnyConsumer = (): boolean => overviewSubscribers.size > 0 || jobWatchers.size > 0

  const notifyOverviewListeners = (): void => {
    currentSnapshot = { overview: sharedOverview, error: sharedError }
    overviewSubscribers.forEach((subscriber) => subscriber.onChange())
  }

  const notifyJobWatchers = (job: ClusterJobRecord): void => {
    jobWatchers.get(job.id)?.forEach((notify) => notify(job))
  }

  const rememberJob = (job: ClusterJobRecord): void => {
    knownJobsById.set(job.id, job)
    if (knownJobsById.size > MAX_CLIENT_JOBS + 20) {
      const oldestKey = knownJobsById.keys().next().value
      if (oldestKey !== undefined) {
        knownJobsById.delete(oldestKey)
      }
    }
  }

  const applyOverviewSnapshot = (data: ClusterOverviewResponse): void => {
    sharedOverview = data
    sharedError = null
    for (const job of data.jobs) {
      rememberJob(job)
      notifyJobWatchers(job)
    }
    notifyOverviewListeners()
  }

  const applyJobUpdate = (job: ClusterJobRecord): void => {
    rememberJob(job)
    if (sharedOverview) {
      const existingIndex = sharedOverview.jobs.findIndex((item) => item.id === job.id)
      const nextJobs =
        existingIndex !== -1
          ? sharedOverview.jobs.map((item, idx) => (idx === existingIndex ? job : item))
          : [job, ...sharedOverview.jobs].slice(0, MAX_CLIENT_JOBS)
      sharedOverview = { ...sharedOverview, jobs: nextJobs }
    }
    notifyOverviewListeners()
    notifyJobWatchers(job)
  }

  const applyJobLogAppend = (payload: ClusterJobLogEventPayload): void => {
    if (!payload.jobId || !Array.isArray(payload.lines) || payload.lines.length === 0) {
      return
    }
    const existing = getKnownJob(payload.jobId)
    if (!existing) {
      return
    }
    applyJobUpdate({
      ...existing,
      logs: [...existing.logs, ...payload.lines].slice(-MAX_CLIENT_JOB_LOG_LINES)
    })
  }

  const getKnownJob = (jobId: string): ClusterJobRecord | null =>
    sharedOverview?.jobs.find((item) => item.id === jobId) ?? knownJobsById.get(jobId) ?? null

  const stopFallbackPolling = (): void => {
    disposeFallbackPoll?.()
    disposeFallbackPoll = null
    activeFallbackIntervalMs = null
  }

  const closeEventSource = (): void => {
    if (sseReconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(sseReconnectTimer)
    }
    sseReconnectTimer = null
    activeEventSource?.close()
    activeEventSource = null
    sseHealthy = false
  }

  const syncFallbackPolling = (): void => {
    if (!hasAnyConsumer() || !isServerFirstActive() || sseHealthy) {
      stopFallbackPolling()
      return
    }
    let minMs = Number.POSITIVE_INFINITY
    for (const subscriber of overviewSubscribers) {
      if (subscriber.pollIntervalMs > 0 && subscriber.pollIntervalMs < minMs) {
        minMs = subscriber.pollIntervalMs
      }
    }
    const nextIntervalMs = Number.isFinite(minMs) ? minMs : null
    if (nextIntervalMs === activeFallbackIntervalMs) {
      return
    }
    stopFallbackPolling()
    activeFallbackIntervalMs = nextIntervalMs
    if (nextIntervalMs !== null) {
      disposeFallbackPoll = installWindowVisibilityInterval({
        run: () => void refresh(),
        intervalMs: nextIntervalMs,
        slowWhileUnfocused: true
      })
    }
  }

  const scheduleSseReconnect = (): void => {
    if (sseReconnectTimer !== null || typeof window === 'undefined' || !hasAnyConsumer()) {
      return
    }
    const delayMs = Math.min(
      SSE_RECONNECT_MAX_MS,
      SSE_RECONNECT_BASE_MS * 2 ** Math.min(sseReconnectAttempts, 3)
    )
    sseReconnectAttempts += 1
    sseReconnectTimer = window.setTimeout(() => {
      sseReconnectTimer = null
      reconcileTransport()
    }, delayMs)
  }

  const openEventSource = (): void => {
    if (
      activeEventSource ||
      typeof EventSource === 'undefined' ||
      !isServerFirstActive() ||
      !hasAnyConsumer()
    ) {
      return
    }
    const source = new EventSource('/api/cluster/events', { withCredentials: true })
    activeEventSource = source

    const markHealthy = (): void => {
      sseHealthy = true
      sseReconnectAttempts = 0
      stopFallbackPolling()
    }

    const onFrame = <T>(eventName: string, handler: (payload: T) => void): void => {
      source.addEventListener(eventName, (event: MessageEvent) => {
        if (activeEventSource !== source) {
          return
        }
        const payload = parseJsonEvent<T>(event)
        if (payload) {
          handler(payload)
        }
      })
    }

    const handleOverviewFrame = (payload: ClusterOverviewResponse): void => {
      if (Array.isArray(payload.nodes)) {
        markHealthy()
        applyOverviewSnapshot(payload)
      }
    }

    source.addEventListener('open', () => activeEventSource === source && markHealthy())
    onFrame<ClusterOverviewResponse>('snapshot', handleOverviewFrame)
    onFrame<ClusterOverviewResponse>('overview', handleOverviewFrame)
    onFrame<{ job?: ClusterJobRecord }>('job', (payload) => {
      if (payload.job && typeof payload.job.id === 'string') {
        applyJobUpdate(payload.job)
      }
    })
    onFrame<ClusterJobLogEventPayload>('job-log', applyJobLogAppend)
    source.addEventListener('error', () => {
      if (activeEventSource !== source) {
        return
      }
      sseHealthy = false
      if (source.readyState === EventSource.CLOSED) {
        source.close()
        activeEventSource = null
        void refresh()
        scheduleSseReconnect()
      }
      syncFallbackPolling()
    })
  }

  const reconcileTransport = (): void => {
    if (!hasAnyConsumer() || !isServerFirstActive()) {
      closeEventSource()
      stopFallbackPolling()
      return
    }
    openEventSource()
    syncFallbackPolling()
  }

  const refresh = (): Promise<ClusterOverviewResponse | null> => {
    if (!isServerFirstActive()) {
      return Promise.resolve(null)
    }
    if (inflightRefresh) {
      return inflightRefresh
    }
    inflightRefresh = deps
      .fetchOverview()
      .then((data) => {
        applyOverviewSnapshot(data)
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

  const subscribeJob = (jobId: string, listener: (job: ClusterJobRecord) => void): (() => void) => {
    const watchers = jobWatchers.get(jobId) ?? new Set()
    watchers.add(listener)
    jobWatchers.set(jobId, watchers)
    reconcileTransport()
    return () => {
      watchers.delete(listener)
      if (watchers.size === 0) {
        jobWatchers.delete(jobId)
      }
      reconcileTransport()
    }
  }

  const waiterHost = {
    getKnownJob,
    subscribeJob,
    isSseHealthy: () => sseHealthy,
    applyJobUpdate,
    fetchJob: deps.fetchJob
  }

  return {
    getSnapshot: () => currentSnapshot,
    refresh,
    reset: () => {
      closeEventSource()
      stopFallbackPolling()
      sharedOverview = null
      sharedError = null
      knownJobsById.clear()
      notifyOverviewListeners()
    },
    addSubscriber: (subscriber: OverviewSubscriber) => {
      overviewSubscribers.add(subscriber)
      reconcileTransport()
      if (subscriber.pollIntervalMs <= 0 || sharedOverview === null) {
        void refresh()
      }
      return () => {
        overviewSubscribers.delete(subscriber)
        reconcileTransport()
      }
    },
    waitForJob: (jobId: string, options?: WaitForClusterJobOptions) =>
      waitForClusterJobWithHost(waiterHost, jobId, options),
    seedJob: applyJobUpdate
  }
}
