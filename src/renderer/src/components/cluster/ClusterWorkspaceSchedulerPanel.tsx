import React, { useEffect, useMemo, useState } from 'react'
import { Cpu, FolderGit2, GitBranchPlus, Loader2, Plus, Server, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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

const EMPTY_NODES: ClusterNodeSummary[] = []
const EMPTY_PROJECTS: ClusterProjectRecord[] = []
const EMPTY_CATALOG: ClusterAgentCatalogEntry[] = []

type ClusterWorkspaceSchedulerPanelProps = {
  onClose: () => void
  onSwitchClassic?: () => void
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
    setSubmitting(true)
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
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleLaunch(e)} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
        <div className="flex items-center gap-2 text-xs">
          <Server className="size-4 text-primary" />
          <span className="font-medium text-foreground">
            集群在线节点 {onlineNodes.length}/{nodes.length}
          </span>
          <span className="text-muted-foreground">
            {onlineNodes.length <= 1 ? '（当前仅 Master 内置节点）' : '（Master 自动负载均衡）'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={() => setJoinDialogOpen(true)}
          >
            <Plus className="size-3" />
            接入远程主机
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            onClick={() => {
              onClose()
              openClusterPage()
            }}
          >
            管理集群
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-muted-foreground">
            项目仓库（集群共享，添加一次全节点可用）
          </label>
          {projects.length > 0 ? (
            <button
              type="button"
              className="text-xs text-primary hover:underline"
              onClick={() => {
                if (activeProject) {
                  setSelectedProjectId('')
                } else if (projects[0]) {
                  setSelectedProjectId(projects[0].id)
                }
              }}
            >
              {activeProject ? '+ 粘贴新仓库 URL' : '选择已有集群项目'}
            </button>
          ) : null}
        </div>

        {activeProject ? (
          <div className="flex flex-wrap gap-1.5">
            {projects.map((project) => {
              const selected = project.id === activeProject.id
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => {
                    setSelectedProjectId(project.id)
                    setBaseBranch(project.defaultBranch || 'main')
                  }}
                  className={
                    selected
                      ? 'inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/10 px-2.5 py-1.5 text-xs font-medium text-foreground'
                      : 'inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  }
                >
                  <FolderGit2 className="size-3.5" />
                  {project.name}
                </button>
              )
            })}
          </div>
        ) : (
          <Input
            density="compact"
            value={gitUrlDraft}
            onChange={(e) => setGitUrlDraft(e.target.value)}
            placeholder="https://github.com/org/repo.git 或 git@github.com:org/repo.git"
            autoFocus
          />
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-cluster-branch">
            Worktree 分支名（可选）
          </label>
          <Input
            id="mmp-cluster-branch"
            density="compact"
            value={branchName}
            onChange={(e) => setBranchName(e.target.value)}
            placeholder="留空自动生成独立分支"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-cluster-cli">
            编码 Agent CLI
          </label>
          <select
            id="mmp-cluster-cli"
            value={selectedCli}
            onChange={(e) => setSelectedCli(e.target.value)}
            className="h-7 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground focus:border-ring focus:outline-none"
          >
            {(catalog.length > 0
              ? catalog.slice(0, 12)
              : [
                  { id: 'claude', name: 'Claude Code' },
                  { id: 'codex', name: 'Codex CLI' },
                  { id: 'antigravity', name: 'Antigravity (agy)' }
                ]
            ).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-cluster-node">
            调度目标
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={autoInstallMissingCli}
              onChange={(e) => setAutoInstallMissingCli(e.target.checked)}
              className="size-3 rounded border-border accent-primary"
            />
            节点缺失 CLI 时自动下发安装
          </label>
        </div>
        <select
          id="mmp-cluster-node"
          value={preferredNodeId}
          onChange={(e) => setPreferredNodeId(e.target.value)}
          className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:border-ring focus:outline-none"
        >
          <option value="auto">自动调度（由 Master 按缓存与负载择优分配）</option>
          {nodes.map((node) => (
            <option key={node.id} value={node.id} disabled={node.status !== 'online'}>
              {node.name} · {node.status === 'online' ? '在线' : '离线'}
              {node.cordoned ? ' (已暂停调度)' : ''}
            </option>
          ))}
        </select>

        {decision ? (
          decision.ok ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card/70 px-3 py-2 text-xs">
              <Sparkles className="size-3.5 shrink-0 text-primary" />
              <span className="font-medium text-foreground">
                预计调度至：{decision.selectedNode.name}
              </span>
              <Badge variant="secondary">
                <span className="font-mono">评分 {decision.score}</span>
              </Badge>
              {decision.reasons.map((reason) => (
                <Badge key={reason} variant="outline">
                  {reason}
                </Badge>
              ))}
              {previewLoading ? (
                <Loader2 className="ml-auto size-3 animate-spin text-muted-foreground" />
              ) : null}
            </div>
          ) : (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {decision.message}
            </div>
          )
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        {onSwitchClassic ? (
          <Button type="button" variant="ghost-muted" size="sm" onClick={onSwitchClassic}>
            <Cpu className="size-3.5" />
            使用经典本机路径创建
          </Button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={submitting || !effectiveGitUrl || Boolean(decision && !decision.ok)}
          >
            {submitting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <GitBranchPlus className="size-3.5" />
            )}
            {submitting ? '正在调度并建 Worktree…' : '自动调度并创建'}
          </Button>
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
