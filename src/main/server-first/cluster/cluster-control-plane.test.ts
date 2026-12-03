import { mkdtempSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildWorkerJoinCommands, renderPosixJoinInstallerScript } from './cluster-join-script'
import {
  parseDarwinVmStatAvailableBytes,
  parseLinuxMeminfoAvailableBytes
} from './cluster-host-metrics'
import { normalizeGitRepoKey, selectNodeForWorkspace } from './cluster-scheduler'
import { ClusterStore, isValidGitUrl } from './cluster-store'
import { MASTER_BUILTIN_NODE_ID, type ClusterNodeSummary } from './cluster-types'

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
  it('persists hashed tokens with 0600 mode, enforces single-use/expiry, and authenticates workers', () => {
    let now = 1_700_000_000_000
    const dataDir = makeTempDir()
    const store = new ClusterStore({
      userDataPath: dataDir,
      masterName: 'MMP Master',
      now: () => now
    })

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
    if (process.platform !== 'win32') {
      expect(statSync(store.getStateFilePath()).mode & 0o777).toBe(0o600)
    }

    const reloaded = new ClusterStore({ userDataPath: dataDir, now: () => now })
    expect(reloaded.getNode(MASTER_BUILTIN_NODE_ID)?.cordoned).toBe(true)
    expect(reloaded.authenticateWorker(firstRedeem.node.id, firstRedeem.workerToken)?.name).toBe(
      'gpu-01'
    )
    expect(reloaded.authenticateWorker(firstRedeem.node.id, 'wrong-token')).toBeNull()
    expect(reloaded.removeWorkerNode(MASTER_BUILTIN_NODE_ID)).toBe(false)
    expect(reloaded.removeWorkerNode(firstRedeem.node.id)).toBe(true)
    expect(reloaded.authenticateWorker(firstRedeem.node.id, firstRedeem.workerToken)).toBeNull()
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
    expect(script).toContain('/api/cluster/worker-agent.mjs')
    expect(script).toContain('75')
  })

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
