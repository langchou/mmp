import { randomBytes } from 'node:crypto'
import { chmod, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ClusterJobPayload, ClusterJobRecord, ClusterJobStatus } from './cluster-types'

export const MAX_STORED_JOBS = 120
export const MAX_JOB_LOG_LINES = 250
export const MAX_JOB_LOG_LINE_LENGTH = 1024
export const JOB_MASTER_RESTART_ERROR = 'Interrupted by Master restart'

const INDEX_VERSION = 1
const LOG_DEBOUNCE_MS = 1000
const SAFE_JOB_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/
const HYDRATE_KEYS = ['projectId', 'projectName', 'gitUrl', 'branchName', 'baseBranch']

type PersistedJobMeta = Omit<ClusterJobRecord, 'logs'>

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isEnoent = (e: unknown): boolean =>
  Boolean(e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT')
const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

function isJobPayload(v: unknown): v is ClusterJobPayload {
  if (!isRecord(v)) {
    return false
  }
  switch (v.kind) {
    case 'cli-install':
    case 'cli-upgrade':
      return typeof v.agentId === 'string'
    case 'cli-upgrade-all':
      return true
    case 'worker-self-update':
      return v.targetVersion === undefined || typeof v.targetVersion === 'string'
    case 'workspace-hydrate':
      return HYDRATE_KEYS.every((k) => typeof v[k] === 'string')
    default:
      return false
  }
}

function parseJobMeta(v: unknown): PersistedJobMeta | null {
  if (
    !isRecord(v) ||
    typeof v.id !== 'string' ||
    !SAFE_JOB_ID_RE.test(v.id) ||
    !isJobPayload(v.payload)
  ) {
    return null
  }
  const s = v.status
  const status: ClusterJobStatus | null =
    s === 'queued' || s === 'running' || s === 'succeeded' || s === 'failed' ? s : null
  const createdAt = numOrNull(v.createdAt)
  if (
    !status ||
    createdAt === null ||
    typeof v.nodeId !== 'string' ||
    typeof v.nodeName !== 'string'
  ) {
    return null
  }
  return {
    id: v.id,
    nodeId: v.nodeId,
    nodeName: v.nodeName,
    kind: v.payload.kind,
    payload: structuredClone(v.payload),
    status,
    createdAt,
    startedAt: numOrNull(v.startedAt),
    finishedAt: numOrNull(v.finishedAt),
    exitCode: numOrNull(v.exitCode),
    error: typeof v.error === 'string' ? v.error : null,
    result: isRecord(v.result) ? structuredClone(v.result) : null
  }
}

function toMeta(job: ClusterJobRecord): PersistedJobMeta {
  const { logs, ...meta } = job
  void logs
  return structuredClone(meta)
}

async function writePrivateAtomic(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (process.platform !== 'win32') {
    await chmod(dir, 0o700)
  }
  const tmp = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  try {
    await writeFile(tmp, content, { encoding: 'utf8', mode: 0o600 })
    if (process.platform !== 'win32') {
      await chmod(tmp, 0o600)
    }
    await rename(tmp, filePath)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

async function sweepDir(dirPath: string, shouldRemove: (entry: string) => boolean): Promise<void> {
  try {
    for (const entry of await readdir(dirPath)) {
      if (shouldRemove(entry)) {
        await unlink(path.join(dirPath, entry)).catch(() => {})
      }
    }
  } catch (error) {
    if (!isEnoent(error)) {
      console.warn(`[cluster-jobs] Failed to scan ${dirPath}:`, error)
    }
  }
}

export class ClusterJobPersistence {
  private readonly jobsDir: string
  private readonly indexPath: string
  private readonly logsDir: string
  private readonly now: () => number
  private pendingIndex: PersistedJobMeta[] | null = null
  private readonly pendingLogs = new Map<string, string[]>()
  private pendingGcActiveIds: Set<string> | null = null
  private logTimer: NodeJS.Timeout | null = null
  private logFlushDue = false
  private drainPromise: Promise<void> | null = null

  constructor(options: { userDataPath: string; now?: () => number }) {
    this.jobsDir = path.join(options.userDataPath, 'cluster-jobs')
    this.indexPath = path.join(this.jobsDir, 'index.json')
    this.logsDir = path.join(this.jobsDir, 'logs')
    this.now = options.now ?? (() => Date.now())
  }

  async loadJobs(): Promise<{ jobs: ClusterJobRecord[]; recovered: boolean }> {
    await sweepDir(this.jobsDir, (entry) => entry.startsWith('index.json.tmp-'))
    const rawMeta = await this.readPersistedIndex()
    let recovered = false
    const now = this.now()
    const jobs = await Promise.all(
      rawMeta.map(async (meta): Promise<ClusterJobRecord> => {
        if (meta.status === 'queued' || meta.status === 'running') {
          Object.assign(meta, {
            status: 'failed' as const,
            exitCode: 1,
            finishedAt: now,
            error: JOB_MASTER_RESTART_ERROR
          })
          recovered = true
        }
        return { ...meta, logs: await this.readLogLines(meta.id) }
      })
    )
    if (recovered) {
      await this.writeIndexSafe(jobs.map(toMeta))
    }
    const activeIds = new Set(jobs.map((job) => job.id))
    await sweepDir(this.logsDir, (entry) => this.isOrphanLog(entry, activeIds))
    return { jobs, recovered }
  }

  scheduleIndexWrite(jobs: readonly ClusterJobRecord[]): void {
    this.pendingIndex = jobs.slice(0, MAX_STORED_JOBS).map(toMeta)
    this.startDrain()
  }

  scheduleLogWrite(jobId: string, lines: readonly string[], immediate = false): void {
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      return
    }
    this.pendingLogs.set(jobId, lines.slice(-MAX_JOB_LOG_LINES))
    if (immediate) {
      this.flushLogsNow()
    } else if (!this.logTimer) {
      this.logTimer = setTimeout(() => {
        this.logTimer = null
        this.logFlushDue = true
        this.startDrain()
      }, LOG_DEBOUNCE_MS)
      this.logTimer.unref()
    }
  }

  scheduleEvictionGc(evictedIds: readonly string[], activeIds: readonly string[]): void {
    for (const id of evictedIds) {
      this.pendingLogs.delete(id)
    }
    this.pendingGcActiveIds = new Set(activeIds.filter((id) => SAFE_JOB_ID_RE.test(id)))
    this.startDrain()
  }

  async flush(): Promise<void> {
    while (this.logTimer || this.hasWork() || this.pendingLogs.size > 0 || this.drainPromise) {
      this.flushLogsNow()
      if (this.hasWork()) {
        this.startDrain()
      }
      await this.drainPromise
    }
  }

  private flushLogsNow(): void {
    if (this.logTimer) {
      clearTimeout(this.logTimer)
      this.logTimer = null
    }
    if (this.pendingLogs.size > 0) {
      this.logFlushDue = true
      this.startDrain()
    }
  }

  private hasWork(): boolean {
    return (
      this.pendingIndex !== null ||
      (this.logFlushDue && this.pendingLogs.size > 0) ||
      this.pendingGcActiveIds !== null
    )
  }

  private startDrain(): void {
    if (!this.drainPromise) {
      this.drainPromise = this.drainLoop().finally(() => {
        this.drainPromise = null
      })
    }
  }

  private async drainLoop(): Promise<void> {
    while (this.hasWork()) {
      if (this.pendingIndex !== null) {
        const snapshot = this.pendingIndex
        this.pendingIndex = null
        await this.writeIndexSafe(snapshot)
      }
      if (this.logFlushDue) {
        this.logFlushDue = false
        for (const [jobId, lines] of Array.from(this.pendingLogs.entries())) {
          this.pendingLogs.delete(jobId)
          if (!this.pendingGcActiveIds || this.pendingGcActiveIds.has(jobId)) {
            const bounded = lines
              .slice(-MAX_JOB_LOG_LINES)
              .map((l) => l.slice(0, MAX_JOB_LOG_LINE_LENGTH))
            await writePrivateAtomic(
              path.join(this.logsDir, `${jobId}.log`),
              bounded.length > 0 ? `${bounded.join('\n')}\n` : ''
            ).catch((error) =>
              console.warn(`[cluster-jobs] Failed to persist log ${jobId}:`, error)
            )
          }
        }
      }
      if (this.pendingGcActiveIds !== null) {
        const activeIds = this.pendingGcActiveIds
        this.pendingGcActiveIds = null
        await sweepDir(this.logsDir, (entry) => this.isOrphanLog(entry, activeIds))
      }
    }
  }

  private isOrphanLog(entry: string, activeIds: ReadonlySet<string>): boolean {
    const id = entry.endsWith('.log') ? entry.slice(0, -4) : null
    return (
      entry.includes('.tmp-') || (id !== null && !activeIds.has(id) && !this.pendingLogs.has(id))
    )
  }

  private async readPersistedIndex(): Promise<PersistedJobMeta[]> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.indexPath, 'utf8'))
      if (!isRecord(parsed) || parsed.version !== INDEX_VERSION || !Array.isArray(parsed.jobs)) {
        return []
      }
      const seen = new Set<string>()
      return parsed.jobs
        .map(parseJobMeta)
        .filter((m): m is PersistedJobMeta => Boolean(m && !seen.has(m.id) && seen.add(m.id)))
        .slice(0, MAX_STORED_JOBS)
    } catch (error) {
      if (!isEnoent(error)) {
        console.warn('[cluster-jobs] Could not load job index, starting fresh:', error)
      }
      return []
    }
  }

  private async readLogLines(jobId: string): Promise<string[]> {
    try {
      const raw = await readFile(path.join(this.logsDir, `${jobId}.log`), 'utf8')
      return raw
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => l.slice(0, MAX_JOB_LOG_LINE_LENGTH))
        .slice(-MAX_JOB_LOG_LINES)
    } catch (error) {
      if (!isEnoent(error)) {
        console.warn(`[cluster-jobs] Could not read log for ${jobId}:`, error)
      }
      return []
    }
  }

  private writeIndexSafe(jobs: PersistedJobMeta[]): Promise<void> {
    return writePrivateAtomic(
      this.indexPath,
      `${JSON.stringify({ version: INDEX_VERSION, jobs }, null, 2)}\n`
    ).catch((error) => console.warn('[cluster-jobs] Failed to persist job index:', error))
  }
}
