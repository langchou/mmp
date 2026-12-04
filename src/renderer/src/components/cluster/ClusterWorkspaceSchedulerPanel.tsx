import React, { useEffect, useMemo, useState } from 'react'
import { Cpu, GitBranchPlus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  ClusterClientError,
  executeClusterSchedule,
  previewClusterSchedule,
  refreshSharedClusterOverview,
  upsertClusterProject,
  useClusterOverview,
  type ClusterAgentCatalogEntry,
  type ClusterNodeSummary,
  type ClusterProjectRecord,
  type ClusterScheduleDecision
} from '@/web/server-first/cluster-client'
import { openScheduledClusterWorkspace } from '@/web/server-first/cluster-scheduled-workspace-open'
import { ClusterJoinNodeDialog } from './ClusterJoinNodeDialog'
import { ClusterScheduleScorePreview } from './ClusterScheduleScorePreview'
import { ClusterSchedulerFields, type SchedulerCliOption } from './ClusterSchedulerFields'

const EMPTY_NODES: ClusterNodeSummary[] = []
const EMPTY_PROJECTS: ClusterProjectRecord[] = []
const EMPTY_CATALOG: ClusterAgentCatalogEntry[] = []

const FALLBACK_CLIS: SchedulerCliOption[] = [
  { id: 'claude', name: 'Claude Code', binary: 'claude', category: 'primary' },
  { id: 'codex', name: 'Codex', binary: 'codex', category: 'primary' },
  { id: 'antigravity', name: 'Antigravity', binary: 'agy', category: 'primary' }
]

type ClusterWorkspaceSchedulerPanelProps = {
  onClose: () => void
  onSwitchClassic?: () => void
}

async function runSchedulerSubmitTask(
  setSubmitting: (submitting: boolean) => void,
  task: () => Promise<void>
): Promise<void> {
  setSubmitting(true)
  try {
    await task()
  } finally {
    setSubmitting(false)
  }
}

export function ClusterWorkspaceSchedulerPanel({
  onClose,
  onSwitchClassic
}: ClusterWorkspaceSchedulerPanelProps): React.JSX.Element {
  const t = useTranslate()
  const { overview } = useClusterOverview({ pollIntervalMs: 5_000 })
  const openClusterPage = useAppStore((s) => s.openClusterPage)
  const [joinDialogOpen, setJoinDialogOpen] = useState(false)

  const nodes = overview?.nodes ?? EMPTY_NODES
  const projects = overview?.projects ?? EMPTY_PROJECTS
  const catalog = overview?.agentCatalog ?? EMPTY_CATALOG
  const onlineNodes = useMemo(() => nodes.filter((node) => node.status === 'online'), [nodes])

  const [selectedProjectId, setSelectedProjectId] = useState<string>('')
  const [gitUrlDraft, setGitUrlDraft] = useState('')
  const [branchName, setBranchName] = useState('')
  const [baseBranch, setBaseBranch] = useState('main')
  const [preferredNodeId, setPreferredNodeId] = useState<string>('auto')
  const [selectedCli, setSelectedCli] = useState<string>('claude')
  const [autoInstallMissingCli, setAutoInstallMissingCli] = useState(true)
  const [decision, setDecision] = useState<ClusterScheduleDecision | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const activeProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  )

  useEffect(() => {
    if (!selectedProjectId && projects.length > 0 && !gitUrlDraft.trim()) {
      const first = projects[0]
      setSelectedProjectId(first.id)
      setBaseBranch(first.defaultBranch || 'main')
      if (first.preferredCli) {
        setSelectedCli(first.preferredCli)
      }
    }
  }, [projects, selectedProjectId, gitUrlDraft])

  const effectiveGitUrl = activeProject?.gitUrl ?? gitUrlDraft.trim()
  const cliOptions = useMemo<SchedulerCliOption[]>(
    () => (catalog.length > 0 ? catalog : FALLBACK_CLIS),
    [catalog]
  )

  useEffect(() => {
    if (nodes.length === 0) {
      return
    }
    let cancelled = false
    setPreviewLoading(true)
    const timer = window.setTimeout(() => {
      void previewClusterSchedule({
        ...(activeProject ? { projectId: activeProject.id } : {}),
        ...(effectiveGitUrl ? { gitUrl: effectiveGitUrl } : {}),
        requiredCli: selectedCli || null,
        preferredNodeId: preferredNodeId === 'auto' ? null : preferredNodeId,
        autoInstallMissingCli
      })
        .then((result) => {
          if (!cancelled) {
            setDecision(result)
          }
        })
        .finally(() => {
          if (!cancelled) {
            setPreviewLoading(false)
          }
        })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [activeProject, effectiveGitUrl, selectedCli, preferredNodeId, autoInstallMissingCli, nodes])

  const handleLaunch = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!effectiveGitUrl) {
      toast.error(
        t(
          'mmp.cluster.scheduler.missingGitUrl',
          'Select a cluster project or enter a Git repository URL first'
        )
      )
      return
    }
    await runSchedulerSubmitTask(setSubmitting, async () => {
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

        const execution = await executeClusterSchedule({
          ...(projectId ? { projectId } : {}),
          ...(projectName ? { projectName } : {}),
          gitUrl: effectiveGitUrl,
          baseBranch: normalizedBaseBranch,
          branchName: fallbackBranchName,
          requiredCli: selectedCli || null,
          preferredNodeId: preferredNodeId === 'auto' ? null : preferredNodeId,
          autoInstallMissingCli
        })

        void refreshSharedClusterOverview()

        if (!execution.ok || !execution.decision.ok) {
          toast.error(
            execution.job.error ||
              t('mmp.cluster.scheduler.launchFailed', 'Failed to schedule workspace')
          )
          return
        }

        const targetNode = execution.decision.selectedNode
        await openScheduledClusterWorkspace({
          execution,
          fallbackBranchName,
          selectedCli: selectedCli || null,
          onOpenClusterPage: openClusterPage
        })

        toast.success(
          t(
            'mmp.cluster.scheduler.launchSuccess',
            'Scheduled on {{nodeName}} with worktree {{branch}}',
            {
              nodeName: targetNode.name,
              branch: execution.hydrated?.branchName ?? fallbackBranchName
            }
          )
        )
        onClose()
      } catch (err) {
        const message =
          err instanceof ClusterClientError
            ? err.job?.error || err.message
            : err instanceof Error
              ? err.message
              : ''
        toast.error(
          message || t('mmp.cluster.scheduler.launchFailed', 'Failed to schedule workspace')
        )
      }
    })
  }

  return (
    <form onSubmit={(e) => void handleLaunch(e)} className="space-y-4">
      <ClusterSchedulerFields
        nodes={nodes}
        onlineNodeCount={onlineNodes.length}
        projects={projects}
        activeProject={activeProject}
        gitUrlDraft={gitUrlDraft}
        baseBranch={baseBranch}
        branchName={branchName}
        preferredNodeId={preferredNodeId}
        selectedCli={selectedCli}
        cliOptions={cliOptions}
        autoInstallMissingCli={autoInstallMissingCli}
        onSelectProject={(project) => {
          if (project) {
            setSelectedProjectId(project.id)
            setBaseBranch(project.defaultBranch || 'main')
            if (project.preferredCli) {
              setSelectedCli(project.preferredCli)
            }
          } else {
            setSelectedProjectId('')
          }
        }}
        onGitUrlDraftChange={setGitUrlDraft}
        onBaseBranchChange={setBaseBranch}
        onBranchNameChange={setBranchName}
        onPreferredNodeIdChange={setPreferredNodeId}
        onSelectCli={setSelectedCli}
        onAutoInstallMissingCliChange={setAutoInstallMissingCli}
        onOpenJoinDialog={() => setJoinDialogOpen(true)}
        onManageCluster={() => {
          onClose()
          openClusterPage()
        }}
      />

      <ClusterScheduleScorePreview decision={decision} loading={previewLoading} />

      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        {onSwitchClassic ? (
          <button
            type="button"
            onClick={onSwitchClassic}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Cpu className="size-3.5" />
            <span>{t('mmp.cluster.scheduler.classicLocalPath', 'Classic local path')}</span>
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="inline-flex cursor-pointer items-center rounded-full px-3.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            {t('mmp.common.cancel', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting || !effectiveGitUrl || Boolean(decision && !decision.ok)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <GitBranchPlus className="size-3.5" />
            )}
            <span>
              {submitting
                ? t('mmp.cluster.scheduler.submitting', 'Scheduling & creating worktree…')
                : t('mmp.cluster.scheduler.submit', 'Auto-schedule & create')}
            </span>
          </button>
        </div>
      </div>

      <ClusterJoinNodeDialog
        open={joinDialogOpen}
        onOpenChange={setJoinDialogOpen}
        onlineNodeCount={onlineNodes.length}
      />
    </form>
  )
}
