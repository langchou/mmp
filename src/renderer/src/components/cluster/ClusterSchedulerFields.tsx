import React from 'react'
import { FolderGit2, Plus } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import type { ClusterNodeSummary, ClusterProjectRecord } from '@/web/server-first/cluster-client'

type ClusterSchedulerFieldsProps = {
  nodes: readonly ClusterNodeSummary[]
  onlineNodeCount: number
  projects: readonly ClusterProjectRecord[]
  activeProject: ClusterProjectRecord | null
  gitUrlDraft: string
  branchName: string
  preferredNodeId: string
  selectedCli: string
  cliOptions: readonly { id: string; name: string }[]
  autoInstallMissingCli: boolean
  onSelectProject: (project: ClusterProjectRecord | null) => void
  onGitUrlDraftChange: (value: string) => void
  onBranchNameChange: (value: string) => void
  onPreferredNodeIdChange: (value: string) => void
  onSelectCli: (cliId: string) => void
  onAutoInstallMissingCliChange: (checked: boolean) => void
  onOpenJoinDialog: () => void
  onManageCluster: () => void
}

export function ClusterSchedulerFields({
  nodes,
  onlineNodeCount,
  projects,
  activeProject,
  gitUrlDraft,
  branchName,
  preferredNodeId,
  selectedCli,
  cliOptions,
  autoInstallMissingCli,
  onSelectProject,
  onGitUrlDraftChange,
  onBranchNameChange,
  onPreferredNodeIdChange,
  onSelectCli,
  onAutoInstallMissingCliChange,
  onOpenJoinDialog,
  onManageCluster
}: ClusterSchedulerFieldsProps): React.JSX.Element {
  return (
    <>
      <div className="mmp-bento-card flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-3">
        <div className="flex items-center gap-2 text-xs">
          <span
            aria-hidden="true"
            className="size-3 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
          />
          <span className="font-medium text-foreground tabular-nums">
            集群在线 {onlineNodeCount}/{nodes.length}
          </span>
          <span className="text-muted-foreground">
            {onlineNodeCount <= 1 ? '仅 Master 内置节点' : 'Master 自动负载均衡'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenJoinDialog}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-secondary/70 px-3 py-1 text-2xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            <Plus className="size-3" />
            <span>接入主机</span>
          </button>
          <button
            type="button"
            onClick={onManageCluster}
            className="inline-flex cursor-pointer items-center rounded-full border border-transparent bg-secondary/50 px-3 py-1 text-2xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            管理集群
          </button>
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
              className="cursor-pointer text-xs text-foreground underline-offset-4 hover:underline"
              onClick={() => onSelectProject(activeProject ? null : (projects[0] ?? null))}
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
                  onClick={() => onSelectProject(project)}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors',
                    selected
                      ? 'border-border bg-accent font-medium text-foreground'
                      : 'border-transparent bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'
                  )}
                >
                  <FolderGit2 className="size-3.5" />
                  <span>{project.name}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <Input
            density="compact"
            value={gitUrlDraft}
            onChange={(e) => onGitUrlDraftChange(e.target.value)}
            placeholder="https://github.com/org/repo.git 或 git@github.com:org/repo.git"
            autoFocus
          />
        )}
      </div>

      <div className="space-y-2">
        <label className="text-xs font-medium text-muted-foreground">编码 Agent CLI</label>
        <div className="flex flex-wrap gap-1.5">
          {cliOptions.map((item) => {
            const active = selectedCli === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectCli(item.id)}
                className={cn(
                  'inline-flex cursor-pointer items-center rounded-full border px-3 py-1 text-xs transition-colors',
                  active
                    ? 'border-border bg-accent font-medium text-foreground'
                    : 'border-transparent bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'
                )}
              >
                {item.name}
              </button>
            )
          })}
        </div>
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
            onChange={(e) => onBranchNameChange(e.target.value)}
            placeholder="留空自动生成独立分支"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-cluster-node">
            调度目标节点
          </label>
          <select
            id="mmp-cluster-node"
            value={preferredNodeId}
            onChange={(e) => onPreferredNodeIdChange(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:border-ring focus:outline-none"
          >
            <option value="auto">自动择优（按缓存与算力）</option>
            {nodes.map((node) => (
              <option key={node.id} value={node.id} disabled={node.status !== 'online'}>
                {node.name} · {node.status === 'online' ? '在线' : '离线'}
                {node.cordoned ? ' (已暂停调度)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Checkbox
          id="mmp-cluster-auto-install-cli"
          checked={autoInstallMissingCli}
          onCheckedChange={(checked) => onAutoInstallMissingCliChange(checked === true)}
        />
        <label
          htmlFor="mmp-cluster-auto-install-cli"
          className="cursor-pointer text-xs text-muted-foreground"
        >
          节点缺失所需 CLI 时自动远程下发安装
        </label>
      </div>
    </>
  )
}
