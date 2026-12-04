import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ServerAuthStore } from '../server-auth-store'
import { ClusterControlPlane } from './cluster-control-plane'
import { closeClusterEventStreams, getActiveClusterEventStreamCount } from './cluster-events-sse'
import { handleClusterHttpRequest } from './cluster-http-handler'
import { MASTER_BUILTIN_NODE_ID } from './cluster-types'

const execFileAsync = promisify(execFile)

const tempDirs: string[] = []
const activeServers: { server: Server; controlPlane: ClusterControlPlane }[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const entry of activeServers.splice(0)) {
    closeClusterEventStreams(entry.controlPlane)
    entry.controlPlane.stop()
    await entry.controlPlane.flush()
    await new Promise<void>((resolve) => entry.server.close(() => resolve()))
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

type ParsedSseFrame = {
  event: string
  data: Record<string, unknown>
}

function createSseReader(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) {
    throw new Error('SSE response has no readable body')
  }
  const decoder = new TextDecoder()
  let buffer = ''
  const queue: ParsedSseFrame[] = []

  const parseBufferedFrames = (): void => {
    while (true) {
      const boundary = buffer.indexOf('\n\n')
      if (boundary === -1) {
        break
      }
      const block = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      let eventName = 'message'
      const dataLines: string[] = []
      for (const line of block.split('\n')) {
        if (!line || line.startsWith(':')) {
          continue
        }
        if (line.startsWith('event:')) {
          eventName = line.slice('event:'.length).trim()
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice('data:'.length).trim())
        }
      }
      if (dataLines.length > 0) {
        const parsed: unknown = JSON.parse(dataLines.join('\n'))
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          queue.push({ event: eventName, data: Object.fromEntries(Object.entries(parsed)) })
        }
      }
    }
  }

  const nextFrame = async (timeoutMs = 5_000): Promise<ParsedSseFrame> => {
    if (queue.length > 0) {
      const shifted = queue.shift()
      if (shifted) {
        return shifted
      }
    }
    const deadline = Date.now() + timeoutMs
    while (queue.length === 0) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        throw new Error('Timed out waiting for next SSE frame')
      }
      const readResult = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('SSE read timeout')), remaining)
        )
      ])
      if (readResult.done) {
        throw new Error('SSE stream ended unexpectedly')
      }
      buffer += decoder.decode(readResult.value, { stream: true })
      parseBufferedFrames()
    }
    const frame = queue.shift()
    if (!frame) {
      throw new Error('Missing parsed SSE frame')
    }
    return frame
  }

  const nextMatching = async (
    predicate: (frame: ParsedSseFrame) => boolean,
    timeoutMs = 5_000
  ): Promise<ParsedSseFrame> => {
    const deadline = Date.now() + timeoutMs
    while (true) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        throw new Error('Timed out waiting for matching SSE frame')
      }
      const frame = await nextFrame(remaining)
      if (predicate(frame)) {
        return frame
      }
    }
  }

  return { nextFrame, nextMatching }
}

async function startClusterTestServer() {
  const dataDir = makeTempDir('mmp-sse-master-')
  const authStore = new ServerAuthStore({
    userDataPath: dataDir,
    env: { MMP_ADMIN_PASSWORD: 'TestPassword123!' }
  })
  const controlPlane = new ClusterControlPlane({
    userDataPath: dataDir,
    authStore,
    masterName: 'Test Master'
  })
  await Promise.all([authStore.ready(), controlPlane.store.ready()])
  const login = await authStore.login({ username: 'admin', password: 'TestPassword123!' })
  if (!login.ok) {
    throw new Error('Failed to authenticate test admin')
  }

  const server = createServer((req, res) => {
    void handleClusterHttpRequest(req, res, { controlPlane, authStore }).then((handled) => {
      if (!handled && !res.writableEnded) {
        res.statusCode = 404
        res.end()
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  activeServers.push({ server, controlPlane })

  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    sessionToken: login.token,
    controlPlane,
    authStore
  }
}

describe('Cluster SSE events stream & async schedule dispatch', () => {
  it('enforces authentication and HTTP method guards on /api/cluster/events', async () => {
    const { baseUrl, sessionToken } = await startClusterTestServer()

    const unauth = await fetch(`${baseUrl}/api/cluster/events`)
    expect(unauth.status).toBe(401)
    const unauthBody: unknown = await unauth.json()
    expect(unauthBody).toMatchObject({ error: 'unauthorized' })

    const badMethod = await fetch(`${baseUrl}/api/cluster/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sessionToken}` }
    })
    expect(badMethod.status).toBe(405)
    expect(badMethod.headers.get('allow')).toBe('GET')
  })

  it('streams initial snapshot, real-time overview/job/job-log mutations, and cleans up on disconnect', async () => {
    const { baseUrl, sessionToken, controlPlane } = await startClusterTestServer()
    const controller = new AbortController()

    const response = await fetch(`${baseUrl}/api/cluster/events`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
      signal: controller.signal
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('no-cache, no-transform')
    expect(response.headers.get('x-accel-buffering')).toBe('no')

    const sse = createSseReader(response)
    const snapshot = await sse.nextFrame()
    expect(snapshot.event).toBe('snapshot')
    expect(snapshot.data.masterName).toBe('MMP Server')
    expect(Array.isArray(snapshot.data.nodes)).toBe(true)
    expect(getActiveClusterEventStreamCount(controlPlane)).toBe(1)

    // Mutate node name + add project + mint join token -> coalesced overview push.
    controlPlane.store.updateNodeConfig(MASTER_BUILTIN_NODE_ID, { name: 'Renamed Master' })
    controlPlane.store.upsertProject({
      gitUrl: 'https://github.com/acme/demo.git',
      name: 'demo-app',
      preferredCli: 'claude'
    })
    controlPlane.store.createJoinToken({ label: 'GPU Worker' })

    const overviewFrame = await sse.nextMatching(
      (frame) =>
        frame.event === 'overview' &&
        Array.isArray(frame.data.projects) &&
        frame.data.projects.length === 1
    )
    expect(overviewFrame.data.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: MASTER_BUILTIN_NODE_ID, name: 'Renamed Master' })
      ])
    )
    expect(overviewFrame.data.joinTokens).toEqual(
      expect.arrayContaining([expect.objectContaining({ label: 'GPU Worker' })])
    )

    // Job lifecycle + streaming log frames arrive in order.
    const job = controlPlane.store.createJob(MASTER_BUILTIN_NODE_ID, 'Renamed Master', {
      kind: 'cli-install',
      agentId: 'claude'
    })
    const createdFrame = await sse.nextMatching(
      (frame) =>
        frame.event === 'job' &&
        typeof frame.data.job === 'object' &&
        frame.data.job !== null &&
        'id' in frame.data.job &&
        frame.data.job.id === job.id
    )
    expect(createdFrame.data.job).toMatchObject({ id: job.id, status: 'queued' })

    controlPlane.store.updateJobStatus(job.id, { status: 'running' })
    controlPlane.store.appendJobLog(job.id, 'downloading binary\ninstalling claude')
    controlPlane.store.updateJobStatus(job.id, { status: 'succeeded', exitCode: 0 })

    const logFrame = await sse.nextMatching(
      (frame) => frame.event === 'job-log' && frame.data.jobId === job.id
    )
    expect(logFrame.data.lines).toEqual(['downloading binary', 'installing claude'])

    const finishedFrame = await sse.nextMatching(
      (frame) =>
        frame.event === 'job' &&
        typeof frame.data.job === 'object' &&
        frame.data.job !== null &&
        'status' in frame.data.job &&
        frame.data.job.status === 'succeeded'
    )
    expect(finishedFrame.data.job).toMatchObject({ id: job.id, status: 'succeeded', exitCode: 0 })

    // Disconnect client and verify zero leaked SSE stream subscriptions.
    controller.abort()
    await vi.waitFor(
      () => {
        expect(getActiveClusterEventStreamCount(controlPlane)).toBe(0)
      },
      { timeout: 3_000, interval: 25 }
    )
  })

  it('returns 202 Accepted immediately for async schedule execution and streams job completion', async () => {
    const { baseUrl, sessionToken, controlPlane } = await startClusterTestServer()

    // Create a real local git repository so workspace-hydrate runs end-to-end.
    const repoDir = makeTempDir('mmp-sse-repo-')
    await execFileAsync('git', ['init', '-b', 'main', repoDir])
    await execFileAsync('git', ['-C', repoDir, 'config', 'user.email', 'test@mmp.local'])
    await execFileAsync('git', ['-C', repoDir, 'config', 'user.name', 'MMP Test'])
    writeFileSync(path.join(repoDir, 'README.md'), '# Async Schedule Test\n')
    await execFileAsync('git', ['-C', repoDir, 'add', 'README.md'])
    await execFileAsync('git', ['-C', repoDir, 'commit', '-m', 'init'])

    const sseController = new AbortController()
    const sseRes = await fetch(`${baseUrl}/api/cluster/events`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
      signal: sseController.signal
    })
    const sse = createSseReader(sseRes)
    await sse.nextFrame() // initial snapshot

    const asyncRes = await fetch(`${baseUrl}/api/cluster/schedule`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        gitUrl: repoDir,
        projectName: 'async-demo',
        baseBranch: 'main',
        branchName: 'feat/async-hydrate',
        execute: true,
        async: true
      })
    })
    expect(asyncRes.status).toBe(202)
    const asyncBodyRaw: unknown = await asyncRes.json()
    const asyncBody =
      asyncBodyRaw && typeof asyncBodyRaw === 'object' && !Array.isArray(asyncBodyRaw)
        ? Object.fromEntries(Object.entries(asyncBodyRaw))
        : {}
    const asyncDecision =
      asyncBody.decision &&
      typeof asyncBody.decision === 'object' &&
      !Array.isArray(asyncBody.decision)
        ? Object.fromEntries(Object.entries(asyncBody.decision))
        : {}
    const asyncJob =
      asyncBody.job && typeof asyncBody.job === 'object' && !Array.isArray(asyncBody.job)
        ? Object.fromEntries(Object.entries(asyncBody.job))
        : {}
    expect(asyncBody.ok).toBe(true)
    expect(asyncBody.async).toBe(true)
    expect(asyncDecision.ok).toBe(true)
    expect(asyncJob.kind).toBe('workspace-hydrate')
    expect(typeof asyncJob.id).toBe('string')

    // Confirm completion arrives over SSE with hydrated worktree path on disk.
    const doneFrame = await sse.nextMatching(
      (frame) =>
        frame.event === 'job' &&
        typeof frame.data.job === 'object' &&
        frame.data.job !== null &&
        'id' in frame.data.job &&
        frame.data.job.id === asyncJob.id &&
        'status' in frame.data.job &&
        frame.data.job.status === 'succeeded',
      15_000
    )
    const completedJob =
      doneFrame.data.job &&
      typeof doneFrame.data.job === 'object' &&
      !Array.isArray(doneFrame.data.job)
        ? Object.fromEntries(Object.entries(doneFrame.data.job))
        : {}
    const completedResult =
      completedJob.result &&
      typeof completedJob.result === 'object' &&
      !Array.isArray(completedJob.result)
        ? Object.fromEntries(Object.entries(completedJob.result))
        : {}
    expect(completedJob.status).toBe('succeeded')
    expect(completedResult.branchName).toBe('feat/async-hydrate')
    expect(typeof completedResult.worktreePath).toBe('string')
    expect(
      existsSync(
        typeof completedResult.worktreePath === 'string' ? completedResult.worktreePath : ''
      )
    ).toBe(true)

    // Blocking mode (async omitted) remains backwards-compatible and returns 200.
    const syncRes = await fetch(`${baseUrl}/api/cluster/schedule`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        gitUrl: repoDir,
        projectName: 'async-demo',
        baseBranch: 'main',
        branchName: 'feat/sync-hydrate',
        execute: true
      })
    })
    expect(syncRes.status).toBe(200)
    const syncBodyRaw: unknown = await syncRes.json()
    const syncBody =
      syncBodyRaw && typeof syncBodyRaw === 'object' && !Array.isArray(syncBodyRaw)
        ? Object.fromEntries(Object.entries(syncBodyRaw))
        : {}
    const syncHydrated =
      syncBody.hydrated &&
      typeof syncBody.hydrated === 'object' &&
      !Array.isArray(syncBody.hydrated)
        ? Object.fromEntries(Object.entries(syncBody.hydrated))
        : {}
    expect(syncBody.ok).toBe(true)
    expect(syncHydrated.branchName).toBe('feat/sync-hydrate')
    expect(
      existsSync(typeof syncHydrated.worktreePath === 'string' ? syncHydrated.worktreePath : '')
    ).toBe(true)

    sseController.abort()
    await vi.waitFor(() => expect(getActiveClusterEventStreamCount(controlPlane)).toBe(0), {
      timeout: 3_000,
      interval: 25
    })
  })
})
