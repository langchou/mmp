import React, { useMemo, useState } from 'react'
import {
  ArrowUpCircle,
  CheckCircle2,
  FolderGit2,
  Loader2,
  Plus,
  RefreshCw,
  Server,
  TerminalSquare,
  Trash2,
  XCircle
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  deleteClusterProject,
  refreshSharedClusterOverview,
  upsertClusterProject,
  useClusterOverview,
  type ClusterAgentCatalogEntry,
  type ClusterJobRecord,
  type ClusterNodeSummary,
  type ClusterProjectRecord
} from '@/web/server-first/cluster-client'
import { ClusterAgentProvisionDialog } from './ClusterAgentProvisionDialog'
import { ClusterJoinNodeDialog } from './ClusterJoinNodeDialog'
import { ClusterNodeCard } from './ClusterNodeCard'

const EMPTY_NODES: ClusterNodeSummary[] = []
const EMPTY_PROJECTS: ClusterProjectRecord[] = []
const EMPTY_JOBS: ClusterJobRecord[] = []
const EMPTY_CATALOG: ClusterAgentCatalogEntry[] = []

function formatJobTitle(job: ClusterJobRecord): string {
  const agentId = typeof job.payload.agentId === 'string' ? job.payload.agentId : ''
  switch (job.kind) {
    case 'cli-install':
      return `下发安装 ${agentId}`
    case 'cli-upgrade':
      return `升级 ${agentId}`
    case 'cli-upgrade-all':
      return '升级全部已装 CLI'
    case 'worker-self-update':
      return '探针自更新'
    case 'workspace-hydrate':
      return `调度拉取工作区 ${typeof job.payload.projectName === 'string' ? job.payload.projectName : ''}`
    default:
      return job.kind
  }
}

export default function ClusterPage(): React.JSX.Element {
  const { overview, loading, error, refresh } = useClusterOverview({ pollIntervalMs: 4_000 })
  const [joinDialogOpen, setJoinDialogOpen] = useState(false)
  const [provisionOpen, setProvisionOpen] = useState(false)
  const [provisionNode, setProvisionNode] = useState<ClusterNodeSummary | null>(null)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)

  const [gitUrl, setGitUrl] = useState('')
  const [defaultBranch, setDefaultBranch] = useState('main')
  const [requiredLabels, setRequiredLabels] = useState('')
  const [savingProject, setSavingProject] = useState(false)

  const nodes = overview?.nodes ?? EMPTY_NODES
  const projects = overview?.projects ?? EMPTY_PROJECTS
  const jobs = overview?.jobs ?? EMPTY_JOBS
  const catalog = overview?.agentCatalog ?? EMPTY_CATALOG

  const onlineNodes = useMemo(() => nodes.filter((node) => node.status === 'online'), [nodes])
  const totalCores = useMemo(
    () => onlineNodes.reduce((sum, node) => sum + (node.telemetry?.cpuCores ?? 0), 0),
    [onlineNodes]
  )
  const activeJob = useMemo(
    () => jobs.find((job) => job.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  )

  const handleAddProject = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!gitUrl.trim()) {
      return
    }
    setSavingProject(true)
    try {
      const labels = requiredLabels
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
      const res = await upsertClusterProject({
        gitUrl: gitUrl.trim(),
        defaultBranch: defaultBranch.trim() || 'main',
        requiredLabels: labels
      })
      toast.success(`集群项目 ${res.project.name} 已注册，全集群节点均可自动调度`)
      setGitUrl('')
      setRequiredLabels('')
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '添加集群项目失败')
    } finally {
      setSavingProject(false)
    }
  }

  const handleDeleteProject = async (projectId: string, name: string) => {
    try {
      await deleteClusterProject(projectId)
      toast.success(`已从集群项目池移除 ${name}`)
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除集群项目失败')
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
        <div>
          <div className="flex items-center gap-2">
            <Server className="size-4 text-primary" />
            <h1 className="text-base font-semibold text-foreground">集群节点与算力调度</h1>
            <Badge variant="secondary">
              {onlineNodes.length}/{nodes.length} 在线
            </Badge>
            {totalCores > 0 ? <Badge variant="outline">总计 {totalCores} vCPU</Badge> : null}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            每台接入的主机都是集群 Worker，由 Master 统一调度项目 Worktree、下发安装与升级 Agent
            CLI。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}>
            <RefreshCw className="size-3.5" />
            刷新
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setProvisionNode(null)
              setProvisionOpen(true)
            }}
          >
            <ArrowUpCircle className="size-3.5" />
            全集群升级 / 下发 Agent
          </Button>
          <Button type="button" size="sm" onClick={() => setJoinDialogOpen(true)}>
            <Plus className="size-3.5" />
            接入节点
          </Button>
        </div>
      </div>

      <div className="scrollbar-sleek flex-1 space-y-6 overflow-y-auto px-6 py-5">
        {error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
            无法加载集群状态：{error}
          </div>
        ) : null}

        {loading && nodes.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            正在读取集群节点状态…
          </div>
        ) : null}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              节点列表 ({nodes.length})
            </h2>
            {nodes.length <= 1 ? (
              <Button
                type="button"
                variant="link"
                size="inlineText"
                onClick={() => setJoinDialogOpen(true)}
              >
                + 通过一行命令或 Docker 接入更多远程主机
              </Button>
            ) : null}
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {nodes.map((node) => (
              <ClusterNodeCard
                key={node.id}
                node={node}
                latestWorkerVersion={overview?.latestWorkerVersion ?? null}
                onManageAgents={(target) => {
                  setProvisionNode(target)
                  setProvisionOpen(true)
                }}
                onJobDispatched={(jobId) => setSelectedJobId(jobId)}
              />
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <div>
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              集群项目池 ({projects.length})
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              添加一次 Git 仓库，创建工作区时 Master 会自动挑选最空闲或已有缓存的节点拉取并创建独立
              Worktree。
            </p>
          </div>

          <form
            onSubmit={(e) => void handleAddProject(e)}
            className="grid gap-2 rounded-xl border border-border bg-card/60 p-3 sm:grid-cols-[1fr_110px_140px_auto]"
          >
            <Input
              density="compact"
              value={gitUrl}
              onChange={(e) => setGitUrl(e.target.value)}
              placeholder="粘贴 Git 仓库地址（https://github.com/org/repo.git 或 git@...）"
            />
            <Input
              density="compact"
              value={defaultBranch}
              onChange={(e) => setDefaultBranch(e.target.value)}
              placeholder="默认分支"
            />
            <Input
              density="compact"
              value={requiredLabels}
              onChange={(e) => setRequiredLabels(e.target.value)}
              placeholder="标签约束 (如 gpu)"
            />
            <Button type="submit" size="xs" disabled={savingProject || !gitUrl.trim()}>
              {savingProject ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Plus className="size-3.5" />
              )}
              添加到集群
            </Button>
          </form>

          {projects.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {projects.map((project) => (
                <div
                  key={project.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate text-sm font-medium text-foreground">
                        {project.name}
                      </span>
                      <Badge variant="outline">
                        <span className="font-mono">{project.defaultBranch}</span>
                      </Badge>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                      {project.gitUrl}
                    </p>
                    {project.requiredLabels.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {project.requiredLabels.map((lbl) => (
                          <Badge key={lbl} variant="secondary">
                            {lbl}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost-muted-destructive"
                    aria-label={`移除项目 ${project.name}`}
                    onClick={() => void handleDeleteProject(project.id, project.name)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        {jobs.length > 0 ? (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              下发与更新任务 ({jobs.length})
            </h2>
            <div className="grid gap-3 lg:grid-cols-[320px_1fr]">
              <div className="scrollbar-sleek max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {jobs.slice(0, 15).map((job) => {
                  const selected = activeJob?.id === job.id
                  return (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => setSelectedJobId(job.id)}
                      className={
                        selected
                          ? 'flex w-full items-center justify-between gap-2 rounded-lg border border-ring/50 bg-accent px-3 py-2 text-left text-xs'
                          : 'flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left text-xs hover:bg-muted/50'
                      }
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-foreground">
                          {formatJobTitle(job)}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {job.nodeName}
                        </div>
                      </div>
                      {job.status === 'running' || job.status === 'queued' ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
                      ) : job.status === 'succeeded' ? (
                        <CheckCircle2 className="size-3.5 shrink-0 text-primary" />
                      ) : (
                        <XCircle className="size-3.5 shrink-0 text-destructive" />
                      )}
                    </button>
                  )
                })}
              </div>

              {activeJob ? (
                <div className="flex min-h-48 flex-col rounded-xl border border-border bg-muted/40 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-border/60 pb-2 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <TerminalSquare className="size-3.5 text-muted-foreground" />
                      {formatJobTitle(activeJob)} · {activeJob.nodeName}
                    </div>
                    <Badge
                      variant={
                        activeJob.status === 'failed'
                          ? 'destructive'
                          : activeJob.status === 'succeeded'
                            ? 'default'
                            : 'secondary'
                      }
                    >
                      {activeJob.status}
                    </Badge>
                  </div>
                  {activeJob.error ? (
                    <p className="mb-2 text-xs text-destructive">{activeJob.error}</p>
                  ) : null}
                  <pre className="scrollbar-sleek max-h-52 flex-1 overflow-auto font-mono text-[11px] leading-relaxed text-foreground/90 whitespace-pre-wrap">
                    {activeJob.logs.length > 0 ? activeJob.logs.join('\n') : '等待任务输出日志…'}
                  </pre>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>

      <ClusterJoinNodeDialog
        open={joinDialogOpen}
        onOpenChange={setJoinDialogOpen}
        onlineNodeCount={onlineNodes.length}
      />
      <ClusterAgentProvisionDialog
        open={provisionOpen}
        onOpenChange={setProvisionOpen}
        targetNode={provisionNode}
        onlineNodeCount={onlineNodes.length}
        catalog={catalog}
        onJobDispatched={(jobId) => setSelectedJobId(jobId)}
      />
    </div>
  )
}
