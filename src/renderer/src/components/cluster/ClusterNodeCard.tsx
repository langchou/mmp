import React, { useState } from 'react'
import {
  Cpu,
  HardDrive,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Wrench,
  X
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  dispatchClusterNodeJob,
  refreshSharedClusterOverview,
  removeClusterNode,
  updateClusterNode,
  type ClusterNodeSummary
} from '@/web/server-first/cluster-client'

type ClusterNodeCardProps = {
  node: ClusterNodeSummary
  latestWorkerVersion: string | null
  onManageAgents: (node: ClusterNodeSummary) => void
  onJobDispatched: (jobId: string) => void
}

function formatGiB(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '-'
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

export function ClusterNodeCard({
  node,
  latestWorkerVersion,
  onManageAgents,
  onJobDispatched
}: ClusterNodeCardProps): React.JSX.Element {
  const [addingLabel, setAddingLabel] = useState(false)
  const [labelDraft, setLabelDraft] = useState('')
  const [busy, setBusy] = useState(false)

  const telemetry = node.telemetry
  const installedClis = (telemetry?.installedClis ?? []).filter((cli) => cli.installed)
  const memUsedPct =
    telemetry && telemetry.memTotalBytes > 0
      ? Math.round(
          ((telemetry.memTotalBytes - telemetry.memFreeBytes) / telemetry.memTotalBytes) * 100
        )
      : null
  const needsProbeUpdate =
    node.kind === 'probe-worker' &&
    latestWorkerVersion !== null &&
    node.agentVersion !== null &&
    node.agentVersion !== latestWorkerVersion

  const handleToggleCordon = async () => {
    setBusy(true)
    try {
      await updateClusterNode(node.id, { cordoned: !node.cordoned })
      toast.success(
        node.cordoned
          ? `${node.name} 已恢复调度`
          : `${node.name} 已设为仅控制面 / 暂停调度 (Cordon)`
      )
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '切换调度状态失败')
    } finally {
      setBusy(false)
    }
  }

  const handleAddLabel = async () => {
    const next = labelDraft.trim().toLowerCase()
    if (!next) {
      setAddingLabel(false)
      return
    }
    setBusy(true)
    try {
      await updateClusterNode(node.id, { labels: [...node.labels, next] })
      setLabelDraft('')
      setAddingLabel(false)
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '添加标签失败')
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveLabel = async (target: string) => {
    setBusy(true)
    try {
      await updateClusterNode(node.id, { labels: node.labels.filter((item) => item !== target) })
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '移除标签失败')
    } finally {
      setBusy(false)
    }
  }

  const handleSelfUpdate = async () => {
    setBusy(true)
    try {
      const res = await dispatchClusterNodeJob(node.id, { kind: 'worker-self-update' })
      onJobDispatched(res.job.id)
      toast.success(`已向 ${node.name} 下发探针自更新`)
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '触发自更新失败')
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveNode = async () => {
    setBusy(true)
    try {
      await removeClusterNode(node.id)
      toast.success(`已移除节点 ${node.name}`)
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '移除节点失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-ring/40">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Server className="size-4 shrink-0 text-muted-foreground" />
            <h3 className="truncate text-sm font-semibold text-foreground">{node.name}</h3>
            <Badge variant={node.status === 'online' ? 'default' : 'secondary'}>
              {node.status === 'online' ? '在线' : node.status === 'updating' ? '更新中' : '离线'}
            </Badge>
            {node.kind === 'master-builtin' ? (
              <Badge variant="outline">Master 内置节点</Badge>
            ) : (
              <Badge variant="outline">
                Worker 探针 {node.agentVersion ? `v${node.agentVersion}` : ''}
              </Badge>
            )}
            {node.cordoned ? <Badge variant="warning">暂停调度 (Cordon)</Badge> : null}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {telemetry
              ? `${telemetry.platform}/${telemetry.arch} · ${telemetry.cpuCores} 核${telemetry.loadAvg1m !== null ? ` · Load ${telemetry.loadAvg1m}` : ''} · 活跃工作区 ${telemetry.activeWorkspaces} · 缓存仓库 ${telemetry.cachedRepos.length}`
              : '等待节点上报实时资源画像…'}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy || node.status !== 'online'}
            onClick={() => onManageAgents(node)}
          >
            <Wrench className="size-3" />
            Agent 管理
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            disabled={busy}
            onClick={() => void handleToggleCordon()}
            title={node.cordoned ? '恢复接收调度任务' : '暂停调度（仅保留控制面或现有任务）'}
          >
            {node.cordoned ? (
              <>
                <PlayCircle className="size-3.5" />
                恢复调度
              </>
            ) : (
              <>
                <PauseCircle className="size-3.5" />
                暂停调度
              </>
            )}
          </Button>
          {node.kind === 'probe-worker' ? (
            <>
              <Button
                type="button"
                size="xs"
                variant={needsProbeUpdate ? 'secondary' : 'ghost-muted'}
                disabled={busy || node.status !== 'online'}
                onClick={() => void handleSelfUpdate()}
                title="拉取 Master 最新探针脚本并自动重启"
              >
                <RefreshCw className="size-3" />
                {needsProbeUpdate ? `更新至 v${latestWorkerVersion}` : '自更新'}
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted-destructive"
                disabled={busy}
                aria-label={`移除节点 ${node.name}`}
                onClick={() => void handleRemoveNode()}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {telemetry ? (
        <div className="grid gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Cpu className="size-3.5" />
              内存可用
            </span>
            <span className="font-mono text-foreground">
              {formatGiB(telemetry.memFreeBytes)} / {formatGiB(telemetry.memTotalBytes)}
              {memUsedPct !== null ? ` (${memUsedPct}%)` : ''}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <HardDrive className="size-3.5" />
              磁盘可用
            </span>
            <span className="font-mono text-foreground">
              {formatGiB(telemetry.diskFreeBytes)} / {formatGiB(telemetry.diskTotalBytes)}
            </span>
          </div>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-muted-foreground">
          已检测编码 Agent CLI ({installedClis.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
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
            <span className="text-xs text-muted-foreground">
              暂未检测到已安装的官方 CLI，可点击右上角「Agent 管理」一键远程安装。
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
        <span className="text-[11px] text-muted-foreground">标签:</span>
        {node.labels.map((tag) => (
          <Badge key={tag} variant="outline">
            <span>{tag}</span>
            <button
              type="button"
              aria-label={`删除标签 ${tag}`}
              className="rounded-full p-0.5 hover:bg-muted"
              onClick={() => void handleRemoveLabel(tag)}
            >
              <X className="size-2.5" />
            </button>
          </Badge>
        ))}
        {addingLabel ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              void handleAddLabel()
            }}
          >
            <div className="w-28">
              <Input
                density="compact"
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value)}
                placeholder="gpu / home"
                autoFocus
              />
            </div>
            <Button type="submit" size="xs" variant="secondary">
              添加
            </Button>
          </form>
        ) : (
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            onClick={() => setAddingLabel(true)}
          >
            <Plus className="size-3" />
            标签
          </Button>
        )}
      </div>
    </div>
  )
}
