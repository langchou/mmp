import React, { useState } from 'react'
import { ChevronDown, ChevronRight, FolderGit2, GitBranch, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ClusterNodeSummary } from '@/web/server-first/cluster-client'
import { formatBytesGiB } from './ClusterResourceTiles'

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
  const t = useTranslate()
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
    <div className="space-y-2.5 border-t border-border/60 px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-2xs font-medium text-muted-foreground">
            {t('mmp.cluster.node.agentCliCount', 'Agent CLI ({{count}})', {
              count: installedClis.length
            })}
          </span>
          {installedClis.length > 0 ? (
            installedClis.map((cli) => (
              <span
                key={cli.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 font-mono text-2xs text-foreground"
              >
                <span
                  aria-hidden="true"
                  className="size-1.5 shrink-0 rounded-full bg-status-success"
                />
                <span>
                  {cli.binary}
                  {cli.version ? ` v${cli.version}` : ''}
                </span>
              </span>
            ))
          ) : (
            <span className="text-2xs text-muted-foreground">
              {t('mmp.cluster.node.noInstalledClis', 'No installed CLI detected')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {node.labels.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/60 px-2.5 py-0.5 text-2xs text-foreground"
            >
              <span>{tag}</span>
              <button
                type="button"
                disabled={busy}
                aria-label={t('mmp.cluster.node.removeLabel', 'Remove label {{tag}}', { tag })}
                className="cursor-pointer rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                onClick={() => void onRemoveLabel(tag)}
              >
                <X className="size-2.5" />
              </button>
            </span>
          ))}
          {addingLabel ? (
            <form className="flex items-center gap-1.5" onSubmit={(e) => void handleSubmitLabel(e)}>
              <div className="w-24">
                <Input
                  density="compact"
                  value={labelDraft}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  placeholder={t('mmp.cluster.node.labelPlaceholder', 'gpu / prod')}
                  autoFocus
                />
              </div>
              <Button type="submit" size="xs" variant="secondary" disabled={busy}>
                {t('mmp.common.confirm', 'Confirm')}
              </Button>
            </form>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setAddingLabel(true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-secondary/50 px-2.5 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50"
            >
              <Plus className="size-3" />
              <span>{t('mmp.cluster.node.addLabel', 'Label')}</span>
            </button>
          )}
        </div>
      </div>

      {workloadCount > 0 ? (
        <div>
          <button
            type="button"
            onClick={() => setWorkloadsExpanded((prev) => !prev)}
            className="flex cursor-pointer items-center gap-1 text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {workloadsExpanded ? (
              <ChevronDown className="size-3.5" />
            ) : (
              <ChevronRight className="size-3.5" />
            )}
            <span>
              {t(
                'mmp.cluster.node.workloadsSummary',
                'Cached repositories & worktrees ({{repos}} repos · {{worktrees}} worktrees)',
                { repos: cachedRepos.length, worktrees: worktrees.length }
              )}
            </span>
          </button>
          {workloadsExpanded ? (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {cachedRepos.map((repo) => (
                <div
                  key={repo.localPath}
                  className="flex items-center gap-2.5 rounded-xl border border-border bg-secondary/35 px-3 py-2 text-2xs"
                >
                  <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">{repo.slug}</div>
                    <div className="truncate font-mono text-3xs text-muted-foreground">
                      {repo.gitUrl ?? repo.localPath}
                    </div>
                  </div>
                </div>
              ))}
              {worktrees.map((wt) => (
                <div
                  key={wt.path}
                  className="flex items-center gap-2.5 rounded-xl border border-border bg-secondary/35 px-3 py-2 text-2xs"
                >
                  <GitBranch className="size-3.5 shrink-0 text-status-success" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">
                      {wt.repoSlug} / {wt.name}
                    </div>
                    <div className="truncate font-mono text-3xs text-muted-foreground">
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

export function ClusterFloatingStatusCapsule({
  onlineCount,
  totalCount,
  avgCpuPct,
  memAvailBytes,
  onRefresh
}: {
  onlineCount: number
  totalCount: number
  avgCpuPct: number | null
  memAvailBytes: number
  onRefresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const cpuHeadroomPct =
    avgCpuPct !== null
      ? Math.max(0, Math.min(100, Math.round(100 - avgCpuPct)))
      : onlineCount > 0
        ? 100
        : 0
  const healthy = onlineCount > 0 && cpuHeadroomPct > 15

  return (
    <button
      type="button"
      onClick={onRefresh}
      title={t('mmp.cluster.capsule.refreshTitle', 'Click to refresh live cluster telemetry')}
      className="mmp-status-capsule inline-flex cursor-pointer items-center gap-2.5 rounded-full border border-border bg-card/90 px-4 py-2 text-xs transition-colors hover:bg-accent"
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-3.5 shrink-0 rounded-full border-2',
          healthy
            ? 'border-status-success bg-status-success-background'
            : 'border-status-warning bg-status-warning-background'
        )}
      />
      <span className="text-muted-foreground">{t('mmp.cluster.capsule.headroom', 'Headroom')}</span>
      <span className="font-semibold text-foreground tabular-nums">{cpuHeadroomPct}%</span>
      <span className="text-muted-foreground tabular-nums">
        {t('mmp.cluster.capsule.onlineNodes', '{{online}}/{{total}} online', {
          online: onlineCount,
          total: totalCount
        })}
      </span>
      {memAvailBytes > 0 ? (
        <span className="hidden text-muted-foreground tabular-nums sm:inline">
          {t('mmp.cluster.capsule.freeMemory', '· Free RAM {{memory}}', {
            memory: formatBytesGiB(memAvailBytes)
          })}
        </span>
      ) : null}
    </button>
  )
}
