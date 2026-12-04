import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'
import {
  ClusterClientError,
  executeClusterScheduleAsync,
  refreshSharedClusterOverview,
  upsertClusterProject,
  waitForClusterJobViaClient,
  type ClusterHydratedWorkspaceResult,
  type ClusterJobRecord,
  type ClusterProjectRecord,
  type ClusterScheduleExecuteResponse
} from '@/web/server-first/cluster-client'
import { openScheduledClusterWorkspace } from '@/web/server-first/cluster-scheduled-workspace-open'

function extractHydratedResult(
  result: Record<string, unknown> | null
): ClusterHydratedWorkspaceResult | null {
  if (!result) {
    return null
  }
  return {
    ...(typeof result.repoPath === 'string' ? { repoPath: result.repoPath } : {}),
    ...(typeof result.worktreePath === 'string' ? { worktreePath: result.worktreePath } : {}),
    ...(typeof result.branchName === 'string' ? { branchName: result.branchName } : {}),
    ...(typeof result.baseBranch === 'string' ? { baseBranch: result.baseBranch } : {})
  }
}

export async function launchAsyncClusterWorkspace(options: {
  activeProject: ClusterProjectRecord | null
  effectiveGitUrl: string
  baseBranch: string
  branchName: string
  selectedCli: string
  preferredNodeId: string
  autoInstallMissingCli: boolean
  signal: AbortSignal
  t: Translate
  onNodeName: (name: string | null) => void
  onHydrateJob: (job: ClusterJobRecord | null) => void
  onCliJob: (job: ClusterJobRecord | null) => void
  onOpenClusterPage: () => void
  onClose: () => void
}): Promise<void> {
  const {
    activeProject,
    effectiveGitUrl,
    baseBranch,
    branchName,
    selectedCli,
    preferredNodeId,
    autoInstallMissingCli,
    signal,
    t,
    onNodeName,
    onHydrateJob,
    onCliJob,
    onOpenClusterPage,
    onClose
  } = options

  onNodeName(null)
  onHydrateJob(null)
  onCliJob(null)

  try {
    let projectId = activeProject?.id
    let projectName = activeProject?.name
    const normalizedBaseBranch = baseBranch.trim() || 'main'
    const fallbackBranchName = branchName.trim() || `feat-${Date.now().toString(36)}`
    if (!activeProject) {
      const saved = await upsertClusterProject({
        gitUrl: effectiveGitUrl,
        defaultBranch: normalizedBaseBranch,
        preferredCli: selectedCli || null
      })
      projectId = saved.project.id
      projectName = saved.project.name
    }

    const dispatched = await executeClusterScheduleAsync({
      ...(projectId ? { projectId } : {}),
      ...(projectName ? { projectName } : {}),
      gitUrl: effectiveGitUrl,
      baseBranch: normalizedBaseBranch,
      branchName: fallbackBranchName,
      requiredCli: selectedCli || null,
      preferredNodeId: preferredNodeId === 'auto' ? null : preferredNodeId,
      autoInstallMissingCli
    })

    if (!dispatched.ok || !dispatched.decision.ok) {
      toast.error(
        dispatched.job.error ||
          t('mmp.cluster.scheduler.launchFailed', 'Failed to schedule workspace')
      )
      return
    }

    const targetNode = dispatched.decision.selectedNode
    onNodeName(targetNode.name)
    onHydrateJob(dispatched.job)
    onCliJob(dispatched.cliInstallJob ?? null)

    const [finalHydrateJob, finalCliJob] = await Promise.all([
      waitForClusterJobViaClient(dispatched.job.id, { signal, onUpdate: onHydrateJob }),
      dispatched.cliInstallJob
        ? waitForClusterJobViaClient(dispatched.cliInstallJob.id, { signal, onUpdate: onCliJob })
        : Promise.resolve(null)
    ])

    void refreshSharedClusterOverview()

    if (finalHydrateJob.status !== 'succeeded') {
      toast.error(
        finalHydrateJob.error ||
          t('mmp.cluster.scheduler.launchFailed', 'Failed to schedule workspace')
      )
      return
    }
    if (finalCliJob && finalCliJob.status === 'failed') {
      toast.warning(
        finalCliJob.error ||
          t(
            'mmp.cluster.scheduler.cliAutoInstallFailed',
            'CLI auto-install failed; opening workspace shell instead'
          )
      )
    }

    const completedExecution: ClusterScheduleExecuteResponse = {
      ...dispatched,
      ok: true,
      job: finalHydrateJob,
      ...(finalCliJob ? { cliInstallJob: finalCliJob } : {}),
      hydrated: extractHydratedResult(finalHydrateJob.result)
    }

    await openScheduledClusterWorkspace({
      execution: completedExecution,
      fallbackBranchName,
      selectedCli: selectedCli || null,
      onOpenClusterPage
    })

    toast.success(
      t(
        'mmp.cluster.scheduler.launchSuccess',
        'Scheduled on {{nodeName}} with worktree {{branch}}',
        {
          nodeName: targetNode.name,
          branch: completedExecution.hydrated?.branchName ?? fallbackBranchName
        }
      )
    )
    onClose()
  } catch (err) {
    if (signal.aborted) {
      return
    }
    const message =
      err instanceof ClusterClientError
        ? err.job?.error || err.message
        : err instanceof Error
          ? err.message
          : ''
    toast.error(message || t('mmp.cluster.scheduler.launchFailed', 'Failed to schedule workspace'))
  }
}
