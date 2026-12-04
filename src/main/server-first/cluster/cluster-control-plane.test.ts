import { execFile, spawn } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  NODE_RUNTIME_ASSETS,
  NODE_RUNTIME_PIN
} from '../../../shared/node-runtime/node-runtime-pin'
import { ServerAuthStore } from '../server-auth-store'
import { ClusterControlPlane } from './cluster-control-plane'
import {
  parseDarwinVmStatAvailableBytes,
  parseLinuxMeminfoAvailableBytes
} from './cluster-host-metrics'
import { buildWorkerJoinCommands, renderPosixJoinInstallerScript } from './cluster-join-script'
import { handlePublicClusterRoute } from './cluster-public-http'
import { normalizeGitRepoKey, selectNodeForWorkspace } from './cluster-scheduler'
import { ClusterStore, isValidGitUrl } from './cluster-store'
import { MASTER_BUILTIN_NODE_ID, type ClusterNodeSummary } from './cluster-types'
import { renderPosixRunnerScriptLines } from './cluster-worker-service-script'

const execFileAsync = promisify(execFile)

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mmp-cluster-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeNode(overrides: Partial<ClusterNodeSummary>): ClusterNodeSummary {
  return {
    id: 'worker-a',
    name: 'Worker A',
    kind: 'probe-worker',
    status: 'online',
    cordoned: false,
    labels: ['linux', 'x64'],
    agentVersion: '0.2.0',
    runtimeBridge: 'probe-only',
    createdAt: 1000,
    lastSeenAt: 2000,
    telemetry: {
      hostname: 'worker-a',
      platform: 'linux',
      arch: 'x64',
      cpuCores: 8,
      loadAvg1m: 0.5,
      memTotalBytes: 16 * 1024 ** 3,
      memFreeBytes: 12 * 1024 ** 3,
      diskTotalBytes: 100 * 1024 ** 3,
      diskFreeBytes: 60 * 1024 ** 3,
      uptimeSeconds: 1000,
      activeWorkspaces: 0,
      installedClis: [
        {
          id: 'claude',
          name: 'Claude Code',
          binary: 'claude',
          installed: true,
          version: '2.1.326',
          path: '/usr/local/bin/claude'
        }
      ],
      cachedRepos: [],
      collectedAt: 2000
    },
    ...overrides
  }
}

describe('ClusterStore security & persistence invariants', () => {
  it('persists hashed tokens with 0600 mode, enforces single-use/expiry, and authenticates workers', async () => {
    let now = 1_700_000_000_000
    const dataDir = makeTempDir()
    const store = new ClusterStore({
      userDataPath: dataDir,
      masterName: 'MMP Master',
      now: () => now
    })
    await store.ready()

    // Master built-in node exists by default and is uncordoned (3A).
    const initialMaster = store.getNode(MASTER_BUILTIN_NODE_ID)
    expect(initialMaster?.kind).toBe('master-builtin')
    expect(initialMaster?.cordoned).toBe(false)

    // Toggle Cordon on built-in master node.
    const cordoned = store.updateNodeConfig(MASTER_BUILTIN_NODE_ID, {
      cordoned: true,
      labels: ['master', 'control']
    })
    expect(cordoned?.cordoned).toBe(true)
    expect(cordoned?.labels).toEqual(['master', 'control'])

    // Single-use token succeeds once, fails second time.
    const { token, summary } = store.createJoinToken({
      label: 'GPU Box',
      defaultLabels: ['GPU', 'Home-Lab'],
      ttlSeconds: 600,
      singleUse: true
    })
    expect(summary.defaultLabels).toEqual(['gpu', 'home-lab'])

    const firstRedeem = store.redeemJoinToken({
      joinToken: token,
      name: 'gpu-01',
      labels: ['cuda'],
      agentVersion: '0.2.0'
    })
    expect(firstRedeem.ok).toBe(true)
    if (!firstRedeem.ok) {
      throw new Error('Expected redeem to succeed')
    }
    expect(firstRedeem.node.labels).toEqual(['gpu', 'home-lab', 'cuda'])

    const secondRedeem = store.redeemJoinToken({ joinToken: token, name: 'gpu-02' })
    expect(secondRedeem.ok).toBe(false)
    if (!secondRedeem.ok) {
      expect(secondRedeem.code).toBe('token_exhausted')
    }

    // Expired token is rejected.
    const expiring = store.createJoinToken({ ttlSeconds: 300 })
    now += 400_000
    const expiredRedeem = store.redeemJoinToken({ joinToken: expiring.token })
    expect(expiredRedeem.ok).toBe(false)
    if (!expiredRedeem.ok) {
      expect(expiredRedeem.code).toBe('expired_token')
    }

    // Verify 0600 permissions and reload persistence from disk.
    await store.flush()
    if (process.platform !== 'win32') {
      expect(statSync(store.getStateFilePath()).mode & 0o777).toBe(0o600)
    }

    const reloaded = new ClusterStore({ userDataPath: dataDir, now: () => now })
    await reloaded.ready()
    expect(reloaded.getNode(MASTER_BUILTIN_NODE_ID)?.cordoned).toBe(true)
    expect(reloaded.authenticateWorker(firstRedeem.node.id, firstRedeem.workerToken)?.name).toBe(
      'gpu-01'
    )
    expect(reloaded.authenticateWorker(firstRedeem.node.id, 'wrong-token')).toBeNull()
    expect(reloaded.removeWorkerNode(MASTER_BUILTIN_NODE_ID)).toBe(false)
    expect(reloaded.removeWorkerNode(firstRedeem.node.id)).toBe(true)
    await reloaded.flush()
    expect(reloaded.authenticateWorker(firstRedeem.node.id, firstRedeem.workerToken)).toBeNull()
  })

  it('immediately fails in-flight queued/running jobs and unblocks waitForJobCompletion on worker offline or removal', async () => {
    const dataDir = makeTempDir()
    const authStore = new ServerAuthStore({ userDataPath: dataDir, env: {} })
    const controlPlane = new ClusterControlPlane({ userDataPath: dataDir, authStore })
    await Promise.all([authStore.ready(), controlPlane.store.ready()])

    try {
      const { token } = controlPlane.store.createJoinToken({ label: 'Disconnect Test' })
      const joined = controlPlane.store.redeemJoinToken({ joinToken: token, name: 'worker-drop' })
      expect(joined.ok).toBe(true)
      if (!joined.ok) {
        return
      }
      const workerId = joined.node.id
      controlPlane.store.setNodeLiveState(workerId, { status: 'online' })

      const runningJob = controlPlane.store.createJob(workerId, 'worker-drop', {
        kind: 'cli-install',
        agentId: 'claude'
      })
      controlPlane.store.updateJobStatus(runningJob.id, { status: 'running' })
      const queuedJob = controlPlane.store.createJob(workerId, 'worker-drop', {
        kind: 'cli-upgrade-all'
      })
      const finishedJob = controlPlane.store.createJob(workerId, 'worker-drop', {
        kind: 'cli-upgrade-all'
      })
      controlPlane.store.updateJobStatus(finishedJob.id, { status: 'succeeded', exitCode: 0 })

      // Bounded 500ms timeout proves disconnect fails active jobs immediately rather than waiting out the 10s poll.
      const waitPromise = controlPlane.waitForJobCompletion(runningJob.id, 500)
      controlPlane.store.setNodeLiveState(workerId, { status: 'offline' })
      const settled = await waitPromise

      expect(settled?.status).toBe('failed')
      expect(settled?.error).toContain('disconnected')
      expect(controlPlane.store.getJob(queuedJob.id)?.status).toBe('failed')
      expect(controlPlane.store.getJob(finishedJob.id)?.status).toBe('succeeded')

      // Removal also immediately fails active jobs on that node.
      const removalJob = controlPlane.store.createJob(workerId, 'worker-drop', {
        kind: 'cli-install',
        agentId: 'codex'
      })
      const removalWait = controlPlane.waitForJobCompletion(removalJob.id, 10_000)
      expect(controlPlane.store.removeWorkerNode(workerId)).toBe(true)
      const removedSettled = await removalWait
      expect(removedSettled?.status).toBe('failed')
      expect(removedSettled?.error).toContain('removed')
    } finally {
      controlPlane.stop()
      await controlPlane.flush()
    }
  })

  it('rejects git option injection and control chars in cluster project URLs', () => {
    expect(isValidGitUrl('--upload-pack=evil')).toBe(false)
    expect(isValidGitUrl('https://github.com/org/repo.git\nmalicious')).toBe(false)
    expect(isValidGitUrl('https://github.com/org/repo.git')).toBe(true)
    expect(isValidGitUrl('git@github.com:org/repo.git')).toBe(true)
    expect(normalizeGitRepoKey('git@github.com:Org/Repo.git')).toBe('github.com/org/repo')
    expect(normalizeGitRepoKey('https://github.com/org/repo/')).toBe('github.com/org/repo')
  })
})

describe('selectNodeForWorkspace K8s-style scheduler', () => {
  it('excludes cordoned/offline nodes, enforces label selectors, and prefers cached repo locality', () => {
    const masterCordoned = makeNode({
      id: MASTER_BUILTIN_NODE_ID,
      name: 'Master',
      kind: 'master-builtin',
      cordoned: true,
      labels: ['master', 'gpu']
    })
    const workerCold = makeNode({
      id: 'worker-cold',
      name: 'Cold GPU',
      labels: ['linux', 'gpu']
    })
    const workerCached = makeNode({
      id: 'worker-cached',
      name: 'Cached GPU',
      labels: ['linux', 'gpu'],
      telemetry: {
        ...makeNode({}).telemetry!,
        activeWorkspaces: 1,
        cachedRepos: [
          {
            slug: 'mmp',
            gitUrl: 'git@github.com:acme/mmp.git',
            localPath: '/data/cluster-repos/mmp',
            updatedAt: 2000
          }
        ]
      }
    })
    const workerOffline = makeNode({
      id: 'worker-off',
      name: 'Offline GPU',
      status: 'offline',
      labels: ['linux', 'gpu']
    })

    const decision = selectNodeForWorkspace(
      [masterCordoned, workerCold, workerCached, workerOffline],
      {
        gitUrl: 'https://github.com/acme/mmp.git',
        requiredCli: 'claude',
        requiredLabels: ['gpu']
      }
    )

    expect(decision.ok).toBe(true)
    if (!decision.ok) {
      throw new Error('Expected schedule decision to succeed')
    }
    expect(decision.selectedNode.id).toBe('worker-cached')
    expect(decision.reasons).toContain('已缓存仓库')
    expect(decision.needsCliInstall).toBe(false)
    const masterCandidate = decision.candidates.find((c) => c.nodeId === MASTER_BUILTIN_NODE_ID)
    expect(masterCandidate?.eligible).toBe(false)
  })

  it('flags needsCliInstall when no online node has the requested CLI yet', () => {
    const worker = makeNode({
      id: 'worker-no-codex',
      name: 'No Codex'
    })
    const decision = selectNodeForWorkspace([worker], {
      requiredCli: 'codex',
      autoInstallMissingCli: true
    })
    expect(decision.ok).toBe(true)
    if (!decision.ok) {
      throw new Error('Expected fallback decision to succeed')
    }
    expect(decision.selectedNode.id).toBe('worker-no-codex')
    expect(decision.needsCliInstall).toBe(true)
  })

  it('builds safe curl and docker one-line join commands and installer script', () => {
    const cmds = buildWorkerJoinCommands({
      masterOrigin: 'https://mmp.example.com/',
      joinToken: 'mmp_join_abc123',
      labels: ['mac', 'gpu']
    })
    expect(cmds.curlCommand).toContain('https://mmp.example.com/join.sh')
    expect(cmds.curlCommand).toContain('--token mmp_join_abc123')
    expect(cmds.curlCommand).toContain('--labels mac,gpu')
    expect(cmds.dockerCommand).toContain('MMP_MASTER_URL=https://mmp.example.com')
    expect(cmds.dockerCommand).toContain('MMP_JOIN_TOKEN=mmp_join_abc123')

    const script = renderPosixJoinInstallerScript('https://mmp.example.com')
    expect(script).toContain('/api/cluster/worker-manifest')
    expect(script).toContain('/api/cluster/worker-agent.mjs')
    expect(script).toContain(NODE_RUNTIME_PIN.version)
    expect(script).toContain(NODE_RUNTIME_ASSETS['linux-x64-glibc'].archiveSha256)
    expect(script).toContain('WORKER_MODE="auto"')
    expect(script).toContain('MMP_JOIN_TOKEN="$JOIN_TOKEN" "$NODE_BIN" "$JOBS_PATH"')
    expect(script).toContain('wait "$CHILD_PID" || CODE=$?')
    expect(script).toContain('trap handle_stop INT TERM')
    // Daemon launch must never embed --token in process argv.
    const launchSection = script.slice(script.indexOf('set -- "$NODE_BIN" "$AGENT_PATH"'))
    expect(launchSection).not.toContain('--token')
  })

  it.skipIf(process.platform === 'win32')(
    'restarts cleanly on exit 75 under POSIX sh set -eu and enrolls via mmp-worker-jobs.mjs --enroll',
    async () => {
      const sandbox = makeTempDir()
      const runnerPath = path.join(sandbox, 'run-worker.sh')
      const runnerScript = renderPosixRunnerScriptLines().slice(1, -2).join('\n')
      writeFileSync(runnerPath, `${runnerScript}\n`, { mode: 0o755 })
      chmodSync(runnerPath, 0o755)

      // Fake worker exits 75 once, then writes count=2 and exits 0.
      const fakeAgentPath = path.join(sandbox, 'fake-agent.mjs')
      const countFile = path.join(sandbox, 'run-count.txt')
      writeFileSync(
        fakeAgentPath,
        [
          "import { existsSync, readFileSync, writeFileSync } from 'node:fs'",
          `const p = ${JSON.stringify(countFile)}`,
          "const n = (existsSync(p) ? Number(readFileSync(p, 'utf8')) : 0) + 1",
          'writeFileSync(p, String(n))',
          'process.exit(n === 1 ? 75 : 0)'
        ].join('\n'),
        { mode: 0o755 }
      )

      await execFileAsync('/bin/sh', [runnerPath, process.execPath, fakeAgentPath, sandbox], {
        timeout: 15_000
      })
      expect(readFileSync(countFile, 'utf8').trim()).toBe('2')

      // Verify synchronous --enroll CLI writes 0600 worker-config.json without --token in argv.
      const masterDataDir = makeTempDir()
      const authStore = new ServerAuthStore({ userDataPath: masterDataDir, env: {} })
      const controlPlane = new ClusterControlPlane({ userDataPath: masterDataDir, authStore })
      await Promise.all([authStore.ready(), controlPlane.store.ready()])
      const { token } = controlPlane.store.createJoinToken({ label: 'Enroll CLI Test' })

      const server = createServer((req, res) => {
        const addr = server.address()
        const port = typeof addr === 'object' && addr ? addr.port : 0
        const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
        void handlePublicClusterRoute(
          pathname,
          (req.method ?? 'GET').toUpperCase(),
          req,
          res,
          controlPlane,
          `http://127.0.0.1:${port}`
        ).then((handled) => {
          if (!handled && !res.writableEnded) {
            res.statusCode = 404
            res.end()
          }
        })
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
      try {
        const addr = server.address()
        const port = typeof addr === 'object' && addr ? addr.port : 0
        const workerDataDir = makeTempDir()
        const jobsScriptPath = path.resolve(
          process.cwd(),
          'deploy/server-first/worker/mmp-worker-jobs.mjs'
        )
        await execFileAsync(
          process.execPath,
          [
            jobsScriptPath,
            '--enroll',
            '--data-dir',
            workerDataDir,
            '--master',
            `http://127.0.0.1:${port}`,
            '--name',
            'cli-enrolled-worker',
            '--labels',
            'mac,enroll-test',
            '--mode',
            'auto'
          ],
          {
            timeout: 15_000,
            env: { ...process.env, MMP_JOIN_TOKEN: token }
          }
        )
        const configPath = path.join(workerDataDir, 'worker-config.json')
        expect(statSync(configPath).mode & 0o777).toBe(0o600)
        const parsedConfig: unknown = JSON.parse(readFileSync(configPath, 'utf8'))
        const config = parsedConfig && typeof parsedConfig === 'object' ? parsedConfig : {}
        const configMasterUrl =
          'masterUrl' in config && typeof config.masterUrl === 'string' ? config.masterUrl : ''
        const configWorkerId =
          'workerId' in config && typeof config.workerId === 'string' ? config.workerId : ''
        const configWorkerToken =
          'workerToken' in config && typeof config.workerToken === 'string'
            ? config.workerToken
            : ''
        expect(configMasterUrl).toBe(`http://127.0.0.1:${port}`)
        expect(controlPlane.store.authenticateWorker(configWorkerId, configWorkerToken)?.name).toBe(
          'cli-enrolled-worker'
        )

        // Rendered /join.sh must pass strict POSIX sh syntax check.
        const joinScriptPath = path.join(sandbox, 'join.sh')
        writeFileSync(joinScriptPath, renderPosixJoinInstallerScript(`http://127.0.0.1:${port}`), {
          mode: 0o755
        })
        await execFileAsync('/bin/sh', ['-n', joinScriptPath], { timeout: 5_000 })

        // SIGTERM sent to run-worker.sh must forward SIGTERM to child node without leaving an orphan.
        const childPidFile = path.join(sandbox, 'child.pid')
        const sleeperAgent = path.join(sandbox, 'sleeper-agent.mjs')
        writeFileSync(
          sleeperAgent,
          [
            "import { writeFileSync } from 'node:fs'",
            `writeFileSync(${JSON.stringify(childPidFile)}, String(process.pid))`,
            'process.on("SIGTERM", () => process.exit(0))',
            'setInterval(() => {}, 10_000)'
          ].join('\n'),
          { mode: 0o755 }
        )
        const runnerChild = spawn(
          '/bin/sh',
          [runnerPath, process.execPath, sleeperAgent, sandbox],
          {
            stdio: 'ignore'
          }
        )
        let nodeChildPid = 0
        await vi.waitFor(
          () => {
            nodeChildPid = Number(readFileSync(childPidFile, 'utf8').trim())
            expect(nodeChildPid).toBeGreaterThan(0)
          },
          { timeout: 5_000, interval: 50 }
        )
        const exitPromise = new Promise<number | null>((resolve) =>
          runnerChild.once('exit', (code) => resolve(code))
        )
        runnerChild.kill('SIGTERM')
        expect(await exitPromise).toBe(0)
        // Confirm child node process is no longer alive.
        expect(() => process.kill(nodeChildPid, 0)).toThrow()

        // performSelfUpdate rejects missing/mismatched jobsSha256 without overwriting agent file.
        const badServer = createServer((req, res) => {
          const url = req.url ?? '/'
          if (url === '/api/cluster/worker-manifest') {
            res.setHeader('Content-Type', 'application/json')
            res.end(
              JSON.stringify({
                version: '9.9.9',
                sha256: 'a'.repeat(64),
                jobsSha256: 'b'.repeat(64)
              })
            )
            return
          }
          res.end('// tampered content\n')
        })
        await new Promise<void>((resolve) => badServer.listen(0, '127.0.0.1', () => resolve()))
        try {
          const badAddr = badServer.address()
          const badPort = typeof badAddr === 'object' && badAddr ? badAddr.port : 0
          const { executeWorkerJob } = await import(jobsScriptPath)
          const targetEntry = path.join(sandbox, 'untouched-worker.mjs')
          writeFileSync(targetEntry, '// original\n')
          const rawOutcome: unknown = await executeWorkerJob(
            {
              masterUrl: `http://127.0.0.1:${badPort}`,
              dataDir: sandbox,
              entryFile: targetEntry,
              currentVersion: '0.3.0'
            },
            { kind: 'worker-self-update' },
            () => {}
          )
          const outcomeOk =
            rawOutcome && typeof rawOutcome === 'object' && 'ok' in rawOutcome
              ? rawOutcome.ok
              : null
          const outcomeError =
            rawOutcome &&
            typeof rawOutcome === 'object' &&
            'error' in rawOutcome &&
            typeof rawOutcome.error === 'string'
              ? rawOutcome.error
              : ''
          expect(outcomeOk).toBe(false)
          expect(outcomeError).toMatch(/SHA-256 mismatch/i)
          expect(readFileSync(targetEntry, 'utf8')).toBe('// original\n')
        } finally {
          await new Promise<void>((resolve) => badServer.close(() => resolve()))
        }
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()))
        controlPlane.stop()
        await controlPlane.flush()
      }
    }
  )

  it('parses real available memory from macOS vm_stat and Linux /proc/meminfo', () => {
    const darwinSample = [
      'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
      'Pages free:                                     5602.',
      'Pages active:                                 266151.',
      'Pages inactive:                               264943.',
      'Pages speculative:                               296.'
    ].join('\n')
    expect(parseDarwinVmStatAvailableBytes(darwinSample)).toBe((5602 + 264943 + 296) * 16384)

    const linuxSample = [
      'MemTotal:       16384000 kB',
      'MemFree:          512000 kB',
      'MemAvailable:    8192000 kB'
    ].join('\n')
    expect(parseLinuxMeminfoAvailableBytes(linuxSample)).toBe(8192000 * 1024)
  })
})
