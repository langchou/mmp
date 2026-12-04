import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ServerAuthStore } from '../server-auth-store'
import { ClusterControlPlane } from './cluster-control-plane'
import {
  JOB_MASTER_RESTART_ERROR,
  MAX_JOB_LOG_LINES,
  MAX_STORED_JOBS
} from './cluster-job-persistence'
import { ClusterStore } from './cluster-store'
import { MASTER_BUILTIN_NODE_ID } from './cluster-types'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mmp-job-persist-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('ClusterJobPersistence & Master restart crash recovery invariants', () => {
  it('persists succeeded/failed jobs and streaming logs across Master restart with 0600 permissions', async () => {
    let now = 1_700_000_000_000
    const userDataPath = makeTempDir()
    const store1 = new ClusterStore({ userDataPath, now: () => now })
    await store1.ready()
    expect(store1.userDataPath).toBe(userDataPath)

    const succeeded = store1.createJob(MASTER_BUILTIN_NODE_ID, 'Master', {
      kind: 'cli-install',
      agentId: 'claude'
    })
    now += 1_000
    store1.updateJobStatus(succeeded.id, { status: 'running' })
    store1.appendJobLog(succeeded.id, 'step 1: downloading\nstep 2: installing')
    now += 2_000
    store1.updateJobStatus(succeeded.id, {
      status: 'succeeded',
      exitCode: 0,
      result: { installed: true, version: '2.1.0' }
    })

    const failed = store1.createJob('worker-1', 'Worker 1', {
      kind: 'workspace-hydrate',
      projectId: 'proj_1',
      projectName: 'mmp',
      gitUrl: 'https://github.com/acme/mmp.git',
      branchName: 'feat/p1',
      baseBranch: 'main'
    })
    store1.updateJobStatus(failed.id, { status: 'running' })
    store1.appendJobLog(failed.id, 'fatal: auth failed')
    store1.updateJobStatus(failed.id, {
      status: 'failed',
      exitCode: 128,
      error: 'git clone failed'
    })

    await store1.flush()

    const jobsDir = path.join(userDataPath, 'cluster-jobs')
    const indexPath = path.join(jobsDir, 'index.json')
    const logsDir = path.join(jobsDir, 'logs')
    const succeededLogPath = path.join(logsDir, `${succeeded.id}.log`)
    const failedLogPath = path.join(logsDir, `${failed.id}.log`)

    if (process.platform !== 'win32') {
      expect(statSync(jobsDir).mode & 0o777).toBe(0o700)
      expect(statSync(logsDir).mode & 0o777).toBe(0o700)
      expect(statSync(indexPath).mode & 0o777).toBe(0o600)
      expect(statSync(succeededLogPath).mode & 0o777).toBe(0o600)
      expect(statSync(failedLogPath).mode & 0o777).toBe(0o600)
    }

    const store2 = new ClusterStore({ userDataPath, now: () => now + 5_000 })
    await store2.ready()

    const reloadedSucceeded = store2.getJob(succeeded.id)
    expect(reloadedSucceeded).toMatchObject({
      id: succeeded.id,
      nodeId: MASTER_BUILTIN_NODE_ID,
      status: 'succeeded',
      exitCode: 0,
      error: null,
      result: { installed: true, version: '2.1.0' },
      logs: ['step 1: downloading', 'step 2: installing']
    })

    const reloadedFailed = store2.getJob(failed.id)
    expect(reloadedFailed).toMatchObject({
      id: failed.id,
      nodeId: 'worker-1',
      status: 'failed',
      exitCode: 128,
      error: 'git clone failed',
      logs: ['fatal: auth failed']
    })
  })

  it('recovers persisted queued and running jobs to failed on Master restart and persists recovered state', async () => {
    let now = 1_700_000_010_000
    const userDataPath = makeTempDir()
    const store1 = new ClusterStore({ userDataPath, now: () => now })
    await store1.ready()

    const queued = store1.createJob('worker-a', 'Worker A', { kind: 'cli-upgrade-all' })
    const running = store1.createJob('worker-a', 'Worker A', {
      kind: 'cli-upgrade',
      agentId: 'codex'
    })
    store1.updateJobStatus(running.id, { status: 'running' })
    store1.appendJobLog(running.id, 'upgrading codex...')

    const done = store1.createJob('worker-a', 'Worker A', { kind: 'worker-self-update' })
    store1.updateJobStatus(done.id, { status: 'succeeded', exitCode: 0 })
    await store1.flush()

    // Plant an orphan log file and stale temp file to prove startup GC cleans both safely.
    const jobsDir = path.join(userDataPath, 'cluster-jobs')
    const logsDir = path.join(jobsDir, 'logs')
    const orphanLogPath = path.join(logsDir, 'job_orphan99.log')
    const staleTmpPath = path.join(jobsDir, 'index.json.tmp-99999-deadbeef')
    writeFileSync(orphanLogPath, 'stale orphan line\n', { mode: 0o600 })
    writeFileSync(staleTmpPath, '{truncated', { mode: 0o600 })

    const restartTime = now + 30_000
    const store2 = new ClusterStore({ userDataPath, now: () => restartTime })
    await store2.ready()

    expect(store2.getJob(queued.id)).toMatchObject({
      status: 'failed',
      exitCode: 1,
      finishedAt: restartTime,
      error: JOB_MASTER_RESTART_ERROR
    })
    expect(store2.getJob(running.id)).toMatchObject({
      status: 'failed',
      exitCode: 1,
      finishedAt: restartTime,
      error: JOB_MASTER_RESTART_ERROR,
      logs: ['upgrading codex...']
    })
    expect(store2.getJob(done.id)).toMatchObject({
      status: 'succeeded',
      exitCode: 0,
      error: null
    })

    // Recovered state must already be persisted to disk and orphan/temp files swept.
    expect(existsSync(orphanLogPath)).toBe(false)
    expect(existsSync(staleTmpPath)).toBe(false)
    const persistedRaw = readFileSync(path.join(jobsDir, 'index.json'), 'utf8')
    expect(persistedRaw).toContain(JOB_MASTER_RESTART_ERROR)

    const store3 = new ClusterStore({ userDataPath, now: () => restartTime + 10_000 })
    await store3.ready()
    expect(store3.getJob(running.id)?.finishedAt).toBe(restartTime)
    expect(store3.getJob(queued.id)?.error).toBe(JOB_MASTER_RESTART_ERROR)
  })

  it('evicts oldest metadata past 120 jobs and garbage-collects evicted log files from disk', async () => {
    const userDataPath = makeTempDir()
    const store1 = new ClusterStore({ userDataPath })
    await store1.ready()

    const createdIds: string[] = []
    for (let i = 0; i < MAX_STORED_JOBS + 15; i += 1) {
      const job = store1.createJob(MASTER_BUILTIN_NODE_ID, 'Master', {
        kind: 'cli-install',
        agentId: `agent-${i}`
      })
      store1.appendJobLog(job.id, `log for job ${i}`)
      store1.updateJobStatus(job.id, { status: 'succeeded', exitCode: 0 })
      createdIds.push(job.id)
    }

    await store1.flush()

    const evictedIds = createdIds.slice(0, 15)
    const retainedIds = createdIds.slice(15)
    const logsDir = path.join(userDataPath, 'cluster-jobs', 'logs')
    const diskLogFiles = readdirSync(logsDir).filter((file) => file.endsWith('.log'))

    expect(store1.listJobs(MAX_STORED_JOBS + 50)).toHaveLength(MAX_STORED_JOBS)
    expect(diskLogFiles).toHaveLength(MAX_STORED_JOBS)
    for (const evictedId of evictedIds) {
      expect(existsSync(path.join(logsDir, `${evictedId}.log`))).toBe(false)
    }
    for (const retainedId of retainedIds) {
      expect(existsSync(path.join(logsDir, `${retainedId}.log`))).toBe(true)
    }

    const store2 = new ClusterStore({ userDataPath })
    await store2.ready()
    expect(store2.listJobs(MAX_STORED_JOBS + 50)).toHaveLength(MAX_STORED_JOBS)
    expect(store2.getJob(evictedIds[0])).toBeNull()
    const lastRetainedId = retainedIds.at(-1)
    expect(lastRetainedId).toBeDefined()
    expect(store2.getJob(lastRetainedId ?? '')?.logs).toEqual([
      `log for job ${MAX_STORED_JOBS + 14}`
    ])
  })

  it('caps persisted job logs strictly at 250 lines and flushes debounced logs on stopAsync()', async () => {
    const userDataPath = makeTempDir()
    const authStore = new ServerAuthStore({ userDataPath, env: {} })
    const controlPlane = new ClusterControlPlane({ userDataPath, authStore })
    await Promise.all([authStore.ready(), controlPlane.store.ready()])

    const job = controlPlane.store.createJob('worker-log', 'Worker Log', {
      kind: 'cli-install',
      agentId: 'claude'
    })
    controlPlane.store.updateJobStatus(job.id, { status: 'running' })
    const totalLines = MAX_JOB_LOG_LINES + 90
    for (let i = 1; i <= totalLines; i += 1) {
      controlPlane.store.appendJobLog(job.id, `line-${i}`)
    }

    const logPath = path.join(userDataPath, 'cluster-jobs', 'logs', `${job.id}.log`)
    // Streaming appends coalesce behind the 1s debounce window rather than writing synchronously.
    expect(existsSync(logPath)).toBe(false)

    // Graceful shutdown must cancel the 1s debounce timer and flush all 250 trailing lines.
    await controlPlane.stopAsync()

    const diskLines = readFileSync(logPath, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.length > 0)
    expect(diskLines).toHaveLength(MAX_JOB_LOG_LINES)
    expect(diskLines[0]).toBe(`line-${totalLines - MAX_JOB_LOG_LINES + 1}`)
    expect(diskLines.at(-1)).toBe(`line-${totalLines}`)

    const reloaded = new ClusterStore({ userDataPath })
    await reloaded.ready()
    const recoveredJob = reloaded.getJob(job.id)
    expect(recoveredJob?.status).toBe('failed')
    expect(recoveredJob?.error).toBe(JOB_MASTER_RESTART_ERROR)
    expect(recoveredJob?.logs).toHaveLength(MAX_JOB_LOG_LINES)
    expect(recoveredJob?.logs[0]).toBe(`line-${totalLines - MAX_JOB_LOG_LINES + 1}`)
    expect(recoveredJob?.logs[MAX_JOB_LOG_LINES - 1]).toBe(`line-${totalLines}`)
  })

  it('handles corrupt index.json gracefully without crashing Master startup', async () => {
    const userDataPath = makeTempDir()
    const jobsDir = path.join(userDataPath, 'cluster-jobs')
    mkdirSync(jobsDir, { recursive: true })
    writeFileSync(path.join(jobsDir, 'index.json'), '{not-valid-json', { mode: 0o600 })

    const store = new ClusterStore({ userDataPath })
    await store.ready()
    expect(store.listJobs()).toEqual([])
  })
})
