import React, { useState } from 'react'
import { ChevronDown, ChevronRight, FolderGit2, GitBranch, Plus, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ClusterNodeSummary } from '@/web/server-first/cluster-client'

type ClusterNodeFooterBarProps = {
  node: ClusterNodeSummary
  busy: boolean
  onAddLabel: (label: string) => Promise<void>
  onRemoveLabel: (label: string) => Promise<void>
}

export function ClusterNodeFooterBar({
  node,
  busy,
  onAddLabel,
  onRemoveLabel
}: ClusterNodeFooterBarProps): React.JSX.Element {
  const [addingLabel, setAddingLabel] = useState(false)
  const [labelDraft, setLabelDraft] = useState('')
  const [workloadsExpanded, setWorkloadsExpanded] = useState(false)

  const telemetry = node.telemetry
  const installedClis = (telemetry?.installedClis ?? []).filter((cli) => cli.installed)
  const cachedRepos = telemetry?.cachedRepos ?? []
  const worktrees = telemetry?.worktrees ?? []
  const workloadCount = cachedRepos.length + worktrees.length

  const handleSubmitLabel = async (event: React.FormEvent) => {
    event.preventDefault()
    const next = labelDraft.trim().toLowerCase()
    if (!next) {
      setAddingLabel(false)
      return
    }
    await onAddLabel(next)
    setLabelDraft('')
    setAddingLabel(false)
  }

  return (
    <div className="space-y-2 border-t border-border/60 bg-muted/15 px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">
            Agent CLI ({installedClis.length})
          </span>
          {installedClis.length > 0 ? (
            installedClis.map((cli) => (
              <Badge key={cli.id} variant="secondary">
                <span className="font-mono">
                  {cli.binary}
                  {cli.version ? ` v${cli.version}` : ''}
                </span>
              </Badge>
            ))
          ) : (
            <span className="text-[11px] text-muted-foreground">未检测到已装 CLI</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {node.labels.map((tag) => (
            <Badge key={tag} variant="outline">
              <span>{tag}</span>
              <button
                type="button"
                disabled={busy}
                aria-label={`删除标签 ${tag}`}
                className="rounded-full p-0.5 hover:bg-muted"
                onClick={() => void onRemoveLabel(tag)}
              >
                <X className="size-2.5" />
              </button>
            </Badge>
          ))}
          {addingLabel ? (
            <form className="flex items-center gap-1" onSubmit={(e) => void handleSubmitLabel(e)}>
              <div className="w-24">
                <Input
                  density="compact"
                  value={labelDraft}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  placeholder="gpu / prod"
                  autoFocus
                />
              </div>
              <Button type="submit" size="xs" variant="secondary" disabled={busy}>
                确定
              </Button>
            </form>
          ) : (
            <Button
              type="button"
              size="xs"
              variant="ghost-muted"
              disabled={busy}
              onClick={() => setAddingLabel(true)}
            >
              <Plus className="size-3" />
              标签
            </Button>
          )}
        </div>
      </div>

      {workloadCount > 0 ? (
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setWorkloadsExpanded((prev) => !prev)}
            className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            {workloadsExpanded ? (
              <ChevronDown className="size-3.5" />
            ) : (
              <ChevronRight className="size-3.5" />
            )}
            <span>
              节点仓库与 Worktree 明细 ({cachedRepos.length} 仓库 · {worktrees.length} Worktree)
            </span>
          </button>
          {workloadsExpanded ? (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {cachedRepos.map((repo) => (
                <div
                  key={repo.localPath}
                  className="flex items-center gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5 text-[11px]"
                >
                  <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">{repo.slug}</div>
                    <div className="truncate font-mono text-[10px] text-muted-foreground">
                      {repo.gitUrl ?? repo.localPath}
                    </div>
                  </div>
                </div>
              ))}
              {worktrees.map((wt) => (
                <div
                  key={wt.path}
                  className="flex items-center gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5 text-[11px]"
                >
                  <GitBranch className="size-3.5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">
                      {wt.repoSlug} / {wt.name}
                    </div>
                    <div className="truncate font-mono text-[10px] text-muted-foreground">
                      {wt.path}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
