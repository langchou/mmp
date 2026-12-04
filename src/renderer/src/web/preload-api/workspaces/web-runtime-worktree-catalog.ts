import { relativePathInsideRoot } from '../../../../../shared/file-access/cross-platform-path'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { DetectedWorktreeListResult, Worktree } from '../../../../../shared/worktree/types'
import { useAppStore } from '@/store/index'
import { selectDetectedWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  callEnvironmentEnvelope,
  callEnvironmentResult,
  callRuntimeEnvelope,
  callRuntimeResult,
  withRuntimeWorktreeOwner
} from '../../runtime/client/web-runtime-calls'
import type {
  WebRuntimeEnvelopeCaller,
  WebRuntimeResultCaller
} from '../../runtime/client/web-runtime-calls'
import {
  assertKnownEnvironment,
  requireActiveEnvironment,
  requireActiveEnvironmentOrNull,
  webRuntimeState
} from '../../runtime/client/web-runtime-session'

const WEB_RUNTIME_WORKTREE_LIST_LIMIT = 10_000

function resolveEnvironmentCallers(
  expectedEnvironmentId: string,
  callResult?: WebRuntimeResultCaller,
  callEnvelope?: WebRuntimeEnvelopeCaller
): { callResult: WebRuntimeResultCaller; callEnvelope: WebRuntimeEnvelopeCaller } {
  const activeId = requireActiveEnvironmentOrNull()?.id
  if (callResult && callEnvelope) {
    return { callResult, callEnvelope }
  }
  if (activeId && expectedEnvironmentId === activeId) {
    return {
      callResult: callResult ?? callRuntimeResult,
      callEnvelope: callEnvelope ?? callRuntimeEnvelope
    }
  }
  return {
    callResult:
      callResult ??
      ((method, params, timeoutMs) =>
        callEnvironmentResult(expectedEnvironmentId, method, params, timeoutMs)),
    callEnvelope:
      callEnvelope ??
      ((method, params, timeoutMs) =>
        callEnvironmentEnvelope(expectedEnvironmentId, method, params, timeoutMs))
  }
}

export async function listAllRuntimeDetectedWorktrees(
  callResult?: WebRuntimeResultCaller,
  callEnvelope?: WebRuntimeEnvelopeCaller,
  useCache = true,
  expectedEnvironmentId = requireActiveEnvironment().id
): Promise<Worktree[]> {
  const isPrimary = expectedEnvironmentId === requireActiveEnvironmentOrNull()?.id
  if (
    useCache &&
    isPrimary &&
    webRuntimeState.cachedDetectedWorktrees &&
    Date.now() - webRuntimeState.cachedDetectedWorktrees.loadedAt < 5_000
  ) {
    return webRuntimeState.cachedDetectedWorktrees.worktrees
  }

  assertKnownEnvironment(expectedEnvironmentId)
  const callers = resolveEnvironmentCallers(expectedEnvironmentId, callResult, callEnvelope)
  const repos = (await callers.callResult<{ repos: Repo[] }>('repo.list')).repos
  const detectedLists = await Promise.all(
    repos.map((repo) =>
      callRuntimeDetectedWorktrees(
        repo.id,
        expectedEnvironmentId,
        callers.callResult,
        callers.callEnvelope
      )
    )
  )
  const worktrees = detectedLists.flatMap((result) => result.worktrees)
  assertKnownEnvironment(expectedEnvironmentId)
  if (useCache && isPrimary) {
    webRuntimeState.cachedDetectedWorktrees = { loadedAt: Date.now(), worktrees }
  }
  return worktrees
}

export async function callRuntimeDetectedWorktrees(
  repoId: string,
  expectedEnvironmentId = requireActiveEnvironment().id,
  callResult?: WebRuntimeResultCaller,
  callEnvelope?: WebRuntimeEnvelopeCaller
): Promise<DetectedWorktreeListResult> {
  assertKnownEnvironment(expectedEnvironmentId)
  const callers = resolveEnvironmentCallers(expectedEnvironmentId, callResult, callEnvelope)
  const hostId = toRuntimeExecutionHostId(expectedEnvironmentId)
  const response = await callers.callEnvelope<DetectedWorktreeListResult>(
    'worktree.detectedList',
    { repo: repoId, acceptRepoCatalogKind: true },
    15_000
  )
  if (response.ok) {
    return {
      ...response.result,
      worktrees: response.result.worktrees.map((worktree) =>
        withRuntimeWorktreeOwner(worktree, hostId)
      )
    }
  }
  if (response.error.code !== 'method_not_found') {
    throw new Error(response.error.message)
  }

  assertKnownEnvironment(expectedEnvironmentId)
  const legacy = await callers.callResult<{ worktrees: Worktree[] }>(
    'worktree.list',
    { repo: repoId, limit: WEB_RUNTIME_WORKTREE_LIST_LIMIT },
    15_000
  )
  return toLegacyDetectedWorktreeResult(
    repoId,
    legacy.worktrees.map((worktree) => withRuntimeWorktreeOwner(worktree, hostId))
  )
}

export function toLegacyDetectedWorktreeResult(
  repoId: string,
  worktrees: Worktree[]
): DetectedWorktreeListResult {
  return {
    repoId,
    authoritative: true,
    source: 'session-fallback',
    worktrees: worktrees.map((worktree) => ({
      ...worktree,
      ownership: 'orca-managed',
      selectedCheckout: false,
      visible: true
    }))
  }
}

export function isMissingPathError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }
  return /\bENOENT\b|not found|no such file/i.test(error.message)
}

function findStoreWorktreeByPath(worktreePath: string): Worktree | null {
  try {
    const state = useAppStore.getState()
    const candidates: Worktree[] = [...state.allWorktrees()]
    for (const detected of Object.values(selectDetectedWorktreesByRepo(state))) {
      candidates.push(...detected.worktrees)
    }
    const match = candidates
      .filter((worktree) => Boolean(worktree.runtimeOwnerEnvironmentId))
      .map((worktree) => ({
        worktree,
        relativePath: relativePathInsideRoot(worktree.path, worktreePath)
      }))
      .filter((entry) => entry.relativePath !== null)
      .sort((a, b) => b.worktree.path.length - a.worktree.path.length)[0]
    return match?.worktree ?? null
  } catch {
    return null
  }
}

export async function resolveRuntimeWorktreeByPath(
  worktreePath: string,
  callResult?: WebRuntimeResultCaller,
  callEnvelope?: WebRuntimeEnvelopeCaller,
  useDetectedWorktreeCache = true,
  expectedEnvironmentId = requireActiveEnvironment().id
): Promise<Worktree> {
  if (!callResult && !callEnvelope) {
    const storeMatch = findStoreWorktreeByPath(worktreePath)
    if (storeMatch) {
      return storeMatch
    }
  }
  // Why: hidden-but-open worktrees must still resolve, but `worktree.list` is sidebar-visible only — resolve via detected rows.
  const worktrees = await listAllRuntimeDetectedWorktrees(
    callResult,
    callEnvelope,
    useDetectedWorktreeCache,
    expectedEnvironmentId
  )
  const match = worktrees
    .map((worktree) => ({
      worktree,
      relativePath: relativePathInsideRoot(worktree.path, worktreePath)
    }))
    .filter((entry) => entry.relativePath !== null)
    .sort((a, b) => b.worktree.path.length - a.worktree.path.length)[0]
  if (!match) {
    throw new Error(`No runtime worktree owns ${worktreePath}`)
  }
  return match.worktree
}

export async function resolveRuntimeFilePath(
  filePath: string,
  preferredWorktreePath?: string,
  callResult?: WebRuntimeResultCaller,
  callEnvelope?: WebRuntimeEnvelopeCaller,
  useDetectedWorktreeCache = true,
  expectedEnvironmentId = requireActiveEnvironment().id
): Promise<{ worktree: Worktree; relativePath: string }> {
  const worktree = preferredWorktreePath
    ? await resolveRuntimeWorktreeByPath(
        preferredWorktreePath,
        callResult,
        callEnvelope,
        useDetectedWorktreeCache,
        expectedEnvironmentId
      )
    : await resolveRuntimeWorktreeByPath(
        filePath,
        callResult,
        callEnvelope,
        useDetectedWorktreeCache,
        expectedEnvironmentId
      )
  const relativePath = relativePathInsideRoot(worktree.path, filePath)
  if (relativePath === null) {
    throw new Error(`File is outside runtime worktree: ${filePath}`)
  }
  return { worktree, relativePath }
}
