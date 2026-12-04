import { randomUUID } from 'node:crypto'
import type { ClusterJobPayload, ClusterJobRecord, ClusterJobStatus } from './cluster-types'

const MAX_STORED_JOBS = 120
const MAX_JOB_LOG_LINES = 250

export class ClusterJobStore {
  private readonly jobs: ClusterJobRecord[] = []
  private readonly listeners = new Set<(job: ClusterJobRecord) => void>()
  private readonly now: () => number

  constructor(now: () => number) {
    this.now = now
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
    if (this.jobs.length > MAX_STORED_JOBS) {
      this.jobs.length = MAX_STORED_JOBS
    }
    this.emit(job)
    return this.clone(job)
  }

  updateStatus(
    jobId: string,
    patch: {
      status?: ClusterJobStatus
      exitCode?: number | null
      error?: string | null
      result?: Record<string, unknown> | null
    }
  ): ClusterJobRecord | null {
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
    this.emit(job)
    return this.clone(job)
  }

  appendLog(jobId: string, chunk: string): void {
    const job = this.jobs.find((item) => item.id === jobId)
    if (!job || !chunk) {
      return
    }
    const lines = chunk.split(/\r?\n/).filter((line) => line.length > 0)
    for (const line of lines) {
      job.logs.push(line.slice(0, 1024))
    }
    if (job.logs.length > MAX_JOB_LOG_LINES) {
      job.logs.splice(0, job.logs.length - MAX_JOB_LOG_LINES)
    }
    this.emit(job)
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
      job.logs.push(`[cluster] ${reason}`.slice(0, 1024))
      if (job.logs.length > MAX_JOB_LOG_LINES) {
        job.logs.splice(0, job.logs.length - MAX_JOB_LOG_LINES)
      }
      this.emit(job)
      failed.push(this.clone(job))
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

  private emit(job: ClusterJobRecord): void {
    const snapshot = this.clone(job)
    for (const listener of this.listeners) {
      listener(snapshot)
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
