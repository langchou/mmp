import React, { useEffect, useMemo, useState } from 'react'
import { Cpu, GitBranchPlus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import {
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
import { ClusterJoinNodeDialog } from './ClusterJoinNodeDialog'
import { ClusterScheduleScorePreview } from './ClusterScheduleScorePreview'
import { ClusterSchedulerFields } from './ClusterSchedulerFields'

const EMPTY_NODES: ClusterNodeSummary[] = []
const EMPTY_PROJECTS: ClusterProjectRecord[] = []
const EMPTY_CATALOG: ClusterAgentCatalogEntry[] = []

const FALLBACK_CLIS: { id: string; name: string }[] = [
  { id: 'claude', name: 'Claude Code' },
  { id: 'codex', name: 'Codex' },
  { id: 'antigravity', name: 'Antigravity' }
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
      setSelectedProjectId(projects[0].id)
      setBaseBranch(projects[0].defaultBranch || 'main')
    }
  }, [projects, selectedProjectId, gitUrlDraft])

  const effectiveGitUrl = activeProject?.gitUrl ?? gitUrlDraft.trim()
  const cliOptions = useMemo(
    () =>
      catalog.length > 0
        ? catalog.slice(0, 6).map((item) => ({ id: item.id, name: item.name }))
        : FALLBACK_CLIS,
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
      toast.error('请先选择集群项目或输入 Git 仓库地址')
      return
    }
    await runSchedulerSubmitTask(setSubmitting, async () => {
      try {
        let projectId = activeProject?.id
        let projectName = activeProject?.name
        if (!activeProject) {
          const saved = await upsertClusterProject({
            gitUrl: effectiveGitUrl,
            defaultBranch: baseBranch.trim() || 'main',
            preferredCli: selectedCli || null
          })
          projectId = saved.project.id
          projectName = saved.project.name
        }

        const execution = await executeClusterSchedule({
          ...(projectId ? { projectId } : {}),
          ...(projectName ? { projectName } : {}),
          gitUrl: effectiveGitUrl,
          baseBranch: baseBranch.trim() || 'main',
          branchName: branchName.trim() || `feat-${Date.now().toString(36)}`,
          requiredCli: selectedCli || null,
          preferredNodeId: preferredNodeId === 'auto' ? null : preferredNodeId,
          autoInstallMissingCli
        })

        void refreshSharedClusterOverview()

        if (!execution.ok || !execution.decision.ok) {
          toast.error(execution.job.error || '调度创建工作区失败')
          return
        }

        const targetNode = execution.decision.selectedNode
        const repoPath = execution.hydrated?.repoPath
        if (targetNode.kind === 'master-builtin' && repoPath && window.api?.repos?.add) {
          try {
            const added = await window.api.repos.add({ path: repoPath })
            await useAppStore.getState().fetchReposForAllHosts()
            if ('repo' in added && added.repo?.id) {
              await useAppStore.getState().fetchWorktrees(added.repo.id)
            }
          } catch {
            // Repo registration failure should not mask a successful git hydration.
          }
        }

        toast.success(
          `已由 Master 调度至 ${targetNode.name} 并建好独立 Worktree (${execution.hydrated?.branchName ?? branchName})`
        )
        onClose()
        if (targetNode.kind === 'probe-worker') {
          openClusterPage()
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '调度创建工作区失败')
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
        branchName={branchName}
        preferredNodeId={preferredNodeId}
        selectedCli={selectedCli}
        cliOptions={cliOptions}
        autoInstallMissingCli={autoInstallMissingCli}
        onSelectProject={(project) => {
          if (project) {
            setSelectedProjectId(project.id)
            setBaseBranch(project.defaultBranch || 'main')
          } else {
            setSelectedProjectId('')
          }
        }}
        onGitUrlDraftChange={setGitUrlDraft}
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
            <span>经典本机路径</span>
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
            取消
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
            <span>{submitting ? '正在调度并建 Worktree…' : '自动调度并创建'}</span>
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
