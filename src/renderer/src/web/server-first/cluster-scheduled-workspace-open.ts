import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import {
  getRepoExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { DetectedWorktreeListResult, Worktree } from '../../../../shared/worktree/types'
import { createWebRuntimeSessionTerminalOnHost } from '@/runtime/hosted-terminals/creation/web-runtime-terminal-creation'
import { selectWebRuntimeSessionWorktree } from '@/runtime/web-session-tabs-sync/workspace-selection/web-runtime-session-workspace-selection'
import { useAppStore } from '@/store/index'
import {
  selectDetectedWorktreesByRepo,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { callEnvironmentEnvelope, callEnvironmentResult } from '../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../runtime/client/web-runtime-session'
import type { ClusterScheduleExecuteResponse } from './cluster-client-types'
import {
  ensureClusterWorkerRuntimeEnvironment,
  publishWebRuntimeEnvironmentsToStore
} from './cluster-worker-runtime-sync'

const CLI_AGENT_ALIASES: Readonly<Record<string, TuiAgent>> = {
  agy: 'antigravity',
  'claude-code': 'claude',
  auggie: 'aug',
  qwen: 'qwen-code'
}

function resolveTuiAgent(selectedCli: string | null): TuiAgent | undefined {
  const normalized = selectedCli?.trim().toLowerCase()
  if (!normalized) {
    return undefined
  }
  const mapped = CLI_AGENT_ALIASES[normalized] ?? normalized
  return isTuiAgent(mapped) ? mapped : undefined
}

function normalizePathForMatch(value: string): string {
  return value
    .replace(/\\/g, '/')
    .replace(/^\/private(\/(?:tmp|var)\/)/, '$1')
    .replace(/\/+$/, '')
}

function findMatchingWorktree(
  worktrees: readonly Worktree[],
  worktreePath: string | undefined,
  branchName: string,
  environmentId: string
): Worktree | null {
  const owned = worktrees.filter(
    (item) => !item.runtimeOwnerEnvironmentId || item.runtimeOwnerEnvironmentId === environmentId
  )
  if (worktreePath) {
    const normalizedTarget = normalizePathForMatch(worktreePath)
    const exact = owned.find((item) => normalizePathForMatch(item.path) === normalizedTarget)
    if (exact) {
      return exact
    }
  }
  return branchName
    ? (owned.find(
        (item) =>
          item.branch === branchName ||
          item.branch.replace(/^refs\/heads\//, '') === branchName ||
          item.displayName === branchName
      ) ?? null)
    : null
}

async function mountRepoOnEnvironment(
  environmentId: string,
  repoPath: string
): Promise<string | null> {
  let repoId: string | null = null
  const added = await callEnvironmentResult<{ repo: Repo } | { error: string }>(
    environmentId,
    'repo.add',
    { path: repoPath, kind: 'git' },
    15_000
  ).catch(() => null)
  if (added && 'repo' in added && added.repo?.id) {
    repoId = added.repo.id
  } else {
    const listed = await callEnvironmentResult<{ repos: Repo[] }>(
      environmentId,
      'repo.list',
      undefined,
      15_000
    ).catch(() => null)
    const normalizedRepo = normalizePathForMatch(repoPath)
    repoId = listed?.repos.find((r) => normalizePathForMatch(r.path) === normalizedRepo)?.id ?? null
  }
  if (repoId) {
    await callEnvironmentResult(
      environmentId,
      'repo.update',
      { repo: repoId, updates: { externalWorktreeVisibility: 'show' } },
      15_000
    ).catch(() => undefined)
  }
  return repoId
}

async function resolveHydratedWorktree(args: {
  environmentId: string
  executionHostId: ExecutionHostId
  repoId: string | null
  worktreePath: string | undefined
  branchName: string
}): Promise<Worktree | null> {
  const state = useAppStore.getState()
  const worktreesByRepo = selectWorktreesByRepo(state)
  const detectedWorktreesByRepo = selectDetectedWorktreesByRepo(state)
  const candidates: Worktree[] = [
    ...(args.repoId ? (worktreesByRepo[args.repoId] ?? []) : []),
    ...(args.repoId ? (detectedWorktreesByRepo[args.repoId]?.worktrees ?? []) : []),
    ...state.allWorktrees()
  ]
  const localMatch = findMatchingWorktree(
    candidates,
    args.worktreePath,
    args.branchName,
    args.environmentId
  )
  if (localMatch || !args.repoId) {
    return localMatch
  }
  const detected = await callEnvironmentEnvelope<DetectedWorktreeListResult>(
    args.environmentId,
    'worktree.detectedList',
    { repo: args.repoId, acceptRepoCatalogKind: true },
    15_000
  ).catch(() => null)
  return detected?.ok
    ? findMatchingWorktree(
        detected.result.worktrees,
        args.worktreePath,
        args.branchName,
        args.environmentId
      )
    : null
}

export async function openScheduledClusterWorkspace(options: {
  execution: ClusterScheduleExecuteResponse
  fallbackBranchName: string
  selectedCli: string | null
  onOpenClusterPage: () => void
}): Promise<void> {
  const { execution, fallbackBranchName, selectedCli, onOpenClusterPage } = options
  if (!execution.ok || !execution.decision.ok) {
    return
  }
  const targetNode = execution.decision.selectedNode
  let environmentId: string | null = null
  if (targetNode.kind === 'master-builtin') {
    environmentId = requireActiveEnvironmentOrNull()?.id ?? null
  } else {
    if (targetNode.runtimeBridge !== 'full') {
      onOpenClusterPage()
      return
    }
    const workerEnv = await ensureClusterWorkerRuntimeEnvironment(targetNode)
    if (!workerEnv) {
      onOpenClusterPage()
      return
    }
    environmentId = workerEnv.id
  }

  const repoPath = execution.hydrated?.repoPath
  if (!environmentId || !repoPath) {
    if (targetNode.kind === 'probe-worker') {
      onOpenClusterPage()
    }
    return
  }

  publishWebRuntimeEnvironmentsToStore()
  await useAppStore
    .getState()
    .refreshRuntimeEnvironmentStatus(environmentId)
    .catch(() => undefined)
  const executionHostId = toRuntimeExecutionHostId(environmentId)
  const addedRepoId = await mountRepoOnEnvironment(environmentId, repoPath)
  await useAppStore.getState().fetchReposForAllHosts()

  const normalizedRepo = normalizePathForMatch(repoPath)
  const resolvedRepoId =
    addedRepoId ??
    useAppStore
      .getState()
      .repos.find(
        (repo) =>
          getRepoExecutionHostId(repo) === executionHostId &&
          normalizePathForMatch(repo.path) === normalizedRepo
      )?.id ??
    null

  if (resolvedRepoId) {
    await useAppStore
      .getState()
      .fetchWorktrees(resolvedRepoId, { executionHostId, forceFresh: true })
  }
  const matched = await resolveHydratedWorktree({
    environmentId,
    executionHostId,
    repoId: resolvedRepoId,
    worktreePath: execution.hydrated?.worktreePath,
    branchName: execution.hydrated?.branchName || fallbackBranchName
  })
  if (!matched) {
    return
  }

  if (useAppStore.getState().activeView === 'cluster') {
    useAppStore.getState().closeClusterPage()
  }
  selectWebRuntimeSessionWorktree(matched.id, environmentId)

  const agent = resolveTuiAgent(selectedCli)
  const outcome = await createWebRuntimeSessionTerminalOnHost(
    {
      worktreeId: matched.id,
      environmentId,
      ...(agent ? { agent } : {}),
      activate: true,
      selectWorktree: true
    },
    { userAct: true, notifyFailure: !agent }
  )
  if (agent && outcome.status === 'failed') {
    await createWebRuntimeSessionTerminalOnHost(
      { worktreeId: matched.id, environmentId, activate: true, selectWorktree: true },
      { userAct: true }
    )
  }
}
