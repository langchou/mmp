import { randomUUID } from 'node:crypto'
import {
  ClusterJobPersistence,
  MAX_JOB_LOG_LINE_LENGTH,
  MAX_JOB_LOG_LINES,
  MAX_STORED_JOBS
} from './cluster-job-persistence'
import type { ClusterJobPayload, ClusterJobRecord, ClusterJobStatus } from './cluster-types'

export type ClusterJobStatusPatch = {
  status?: ClusterJobStatus
  exitCode?: number | null
  error?: string | null
  result?: Record<string, unknown> | null
}

export type ClusterJobChangeEvent =
  | { type: 'job'; job: ClusterJobRecord }
  | { type: 'job-log'; jobId: string; nodeId: string; lines: string[]; totalLines: number }

export class ClusterJobStore {
  private readonly jobs: ClusterJobRecord[] = []
  private readonly listeners = new Set<(job: ClusterJobRecord) => void>()
  private readonly eventListeners = new Set<(event: ClusterJobChangeEvent) => void>()
  private readonly now: () => number
  private readonly persistence: ClusterJobPersistence | null
  private readonly readyPromise: Promise<void>
  private hydrated: boolean
  private dirtyBeforeHydrate = false
  private readonly dirtyLogsBeforeHydrate = new Set<string>()

  constructor(now: () => number, userDataPath?: string) {
    this.now = now
    this.persistence = userDataPath
      ? new ClusterJobPersistence({ userDataPath, now: this.now })
      : null
    this.hydrated = !this.persistence
    this.readyPromise = this.persistence ? this.hydrateFromDisk() : Promise.resolve()
  }

  ready(): Promise<void> {
    return this.readyPromise
  }

  async flush(): Promise<void> {
    await this.readyPromise
    await this.persistence?.flush()
  }

  create(nodeId: string, nodeName: string, payload: ClusterJobPayload): ClusterJobRecord {
    const job: ClusterJobRecord = {
      id: `job_${randomUUID().slice(0, 8)}`,
      nodeId,
      nodeName,
      kind: payload.kind,
      payload,
      status: 'queued',
      createdAt: this.now(),
      startedAt: null,
      finishedAt: null,
      exitCode: null,
      error: null,
      result: null,
      logs: []
    }
    this.jobs.unshift(job)
    const evictedIds =
      this.jobs.length > MAX_STORED_JOBS
        ? this.jobs.splice(MAX_STORED_JOBS).map((item) => item.id)
        : []
    this.persistIndex(evictedIds)
    this.emit(job)
    return this.clone(job)
  }

  updateStatus(jobId: string, patch: ClusterJobStatusPatch): ClusterJobRecord | null {
    const job = this.jobs.find((item) => item.id === jobId)
    if (!job) {
      return null
    }
    if (patch.status) {
      job.status = patch.status
      if (patch.status === 'running' && job.startedAt === null) {
        job.startedAt = this.now()
      }
      if ((patch.status === 'succeeded' || patch.status === 'failed') && job.finishedAt === null) {
        job.finishedAt = this.now()
      }
    }
    if (patch.exitCode !== undefined) {
      job.exitCode = patch.exitCode
    }
    if (patch.error !== undefined) {
      job.error = patch.error
    }
    if (patch.result !== undefined) {
      job.result = patch.result
    }
    this.persistIndex()
    if ((job.status === 'succeeded' || job.status === 'failed') && job.logs.length > 0) {
      this.persistLog(job.id, job.logs, true)
    }
    this.emit(job)
    return this.clone(job)
  }

  appendLog(jobId: string, chunk: string): void {
    const job = this.jobs.find((item) => item.id === jobId)
    if (!job || !chunk) {
      return
    }
    const lines = chunk.split(/\r?\n/).filter((line) => line.length > 0)
    if (lines.length === 0) {
      return
    }
    const appendedLines = lines.map((line) => line.slice(0, MAX_JOB_LOG_LINE_LENGTH))
    for (const line of appendedLines) {
      job.logs.push(line)
    }
    if (job.logs.length > MAX_JOB_LOG_LINES) {
      job.logs.splice(0, job.logs.length - MAX_JOB_LOG_LINES)
    }
    this.persistLog(job.id, job.logs, false)
    this.emit(job, appendedLines)
  }

  failActiveJobsForNode(nodeId: string, reason: string): ClusterJobRecord[] {
    const failed: ClusterJobRecord[] = []
    for (const job of this.jobs) {
      if (job.nodeId !== nodeId || (job.status !== 'queued' && job.status !== 'running')) {
        continue
      }
      job.status = 'failed'
      job.finishedAt = this.now()
      job.exitCode = null
      job.error = reason
      job.logs.push(`[cluster] ${reason}`.slice(0, MAX_JOB_LOG_LINE_LENGTH))
      if (job.logs.length > MAX_JOB_LOG_LINES) {
        job.logs.splice(0, job.logs.length - MAX_JOB_LOG_LINES)
      }
      this.emit(job)
      failed.push(this.clone(job))
    }
    if (failed.length > 0) {
      this.persistIndex()
      for (const job of failed) {
        this.persistLog(job.id, job.logs, true)
      }
    }
    return failed
  }

  list(limit = 40): ClusterJobRecord[] {
    return this.jobs
      .slice(0, Math.max(1, Math.min(MAX_STORED_JOBS, limit)))
      .map((job) => this.clone(job))
  }

  get(jobId: string): ClusterJobRecord | null {
    const job = this.jobs.find((item) => item.id === jobId)
    return job ? this.clone(job) : null
  }

  subscribe(listener: (job: ClusterJobRecord) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  subscribeEvents(listener: (event: ClusterJobChangeEvent) => void): () => void {
    this.eventListeners.add(listener)
    return () => {
      this.eventListeners.delete(listener)
    }
  }

  private async hydrateFromDisk(): Promise<void> {
    if (!this.persistence) {
      return
    }
    const { jobs: loadedJobs } = await this.persistence.loadJobs()
    const existingIds = new Set(this.jobs.map((job) => job.id))
    for (const loaded of loadedJobs) {
      if (!existingIds.has(loaded.id)) {
        this.jobs.push(loaded)
      }
    }
    const evictedIds =
      this.jobs.length > MAX_STORED_JOBS
        ? this.jobs.splice(MAX_STORED_JOBS).map((item) => item.id)
        : []
    this.hydrated = true
    if (this.dirtyBeforeHydrate || evictedIds.length > 0) {
      this.persistence.scheduleIndexWrite(this.jobs)
      for (const jobId of this.dirtyLogsBeforeHydrate) {
        const job = this.jobs.find((item) => item.id === jobId)
        if (job && job.logs.length > 0) {
          this.persistence.scheduleLogWrite(job.id, job.logs, false)
        }
      }
      this.dirtyLogsBeforeHydrate.clear()
      if (evictedIds.length > 0) {
        this.persistence.scheduleEvictionGc(
          evictedIds,
          this.jobs.map((job) => job.id)
        )
      }
    }
  }

  private persistIndex(evictedIds: readonly string[] = []): void {
    if (!this.persistence) {
      return
    }
    if (!this.hydrated) {
      this.dirtyBeforeHydrate = true
      return
    }
    this.persistence.scheduleIndexWrite(this.jobs)
    if (evictedIds.length > 0) {
      this.persistence.scheduleEvictionGc(
        evictedIds,
        this.jobs.map((job) => job.id)
      )
    }
  }

  private persistLog(jobId: string, lines: readonly string[], immediate: boolean): void {
    if (!this.persistence) {
      return
    }
    if (!this.hydrated) {
      this.dirtyBeforeHydrate = true
      this.dirtyLogsBeforeHydrate.add(jobId)
      return
    }
    this.persistence.scheduleLogWrite(jobId, lines, immediate)
  }

  private emit(job: ClusterJobRecord, appendedLines?: string[]): void {
    const snapshot = this.listeners.size > 0 || !appendedLines ? this.clone(job) : null
    if (snapshot) {
      for (const listener of this.listeners) {
        listener(snapshot)
      }
    }
    if (this.eventListeners.size === 0) {
      return
    }
    const event: ClusterJobChangeEvent = appendedLines
      ? {
          type: 'job-log',
          jobId: job.id,
          nodeId: job.nodeId,
          lines: appendedLines,
          totalLines: job.logs.length
        }
      : { type: 'job', job: snapshot ?? this.clone(job) }
    for (const listener of this.eventListeners) {
      listener(event)
    }
  }

  private clone(job: ClusterJobRecord): ClusterJobRecord {
    return {
      ...job,
      logs: [...job.logs],
      result: job.result ? { ...job.result } : null
    }
  }
}
