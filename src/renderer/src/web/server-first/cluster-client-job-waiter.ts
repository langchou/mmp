import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { ClusterJobRecord } from './cluster-client-types'

const DEFAULT_JOB_WAIT_TIMEOUT_MS = 180_000
const JOB_FALLBACK_POLL_MS = 2_000

export type WaitForClusterJobOptions = {
  timeoutMs?: number
  signal?: AbortSignal
  onUpdate?: (job: ClusterJobRecord) => void
}

export type JobWaiterHost = {
  getKnownJob: (jobId: string) => ClusterJobRecord | null
  subscribeJob: (jobId: string, listener: (job: ClusterJobRecord) => void) => () => void
  isSseHealthy: () => boolean
  applyJobUpdate: (job: ClusterJobRecord) => void
  fetchJob: (jobId: string) => Promise<{ job: ClusterJobRecord }>
}

export function waitForClusterJobWithHost(
  host: JobWaiterHost,
  jobId: string,
  options: WaitForClusterJobOptions = {}
): Promise<ClusterJobRecord> {
  const existing = host.getKnownJob(jobId)
  if (existing) {
    options.onUpdate?.(existing)
    if (existing.status === 'succeeded' || existing.status === 'failed') {
      return Promise.resolve(existing)
    }
  }
  if (options.signal?.aborted) {
    return Promise.reject(new Error('Job wait aborted'))
  }

  return new Promise<ClusterJobRecord>((resolve, reject) => {
    let settled = false
    const timeoutMs = options.timeoutMs ?? DEFAULT_JOB_WAIT_TIMEOUT_MS

    const cleanup = (): void => {
      if (timeoutTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timeoutTimer)
      }
      disposeJobPoll()
      options.signal?.removeEventListener('abort', onAbort)
      unsubscribe()
    }

    const finish = (job: ClusterJobRecord): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      resolve(job)
    }

    const fail = (error: Error): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      reject(error)
    }

    const onAbort = (): void => fail(new Error('Job wait aborted'))

    const pollJobOnce = (): void => {
      void host
        .fetchJob(jobId)
        .then((res) => {
          if (!settled && res.job) {
            host.applyJobUpdate(res.job)
          }
        })
        .catch(() => {})
    }

    const unsubscribe = host.subscribeJob(jobId, (job) => {
      options.onUpdate?.(job)
      if (job.status === 'succeeded' || job.status === 'failed') {
        finish(job)
      }
    })

    const timeoutTimer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => {
            const latest = host.getKnownJob(jobId)
            if (latest) {
              finish(latest)
            } else {
              fail(new Error(`Timed out waiting for cluster job ${jobId}`))
            }
          }, timeoutMs)
        : null

    const disposeJobPoll = installWindowVisibilityInterval({
      run: () => {
        if (!host.isSseHealthy()) {
          pollJobOnce()
        }
      },
      intervalMs: JOB_FALLBACK_POLL_MS,
      slowWhileUnfocused: false
    })

    options.signal?.addEventListener('abort', onAbort, { once: true })
    pollJobOnce()
  })
}
