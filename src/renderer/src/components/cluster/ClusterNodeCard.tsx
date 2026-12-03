import React, { useState } from 'react'
import {
  Cpu,
  HardDrive,
  MemoryStick,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Trash2,
  Wrench
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  dispatchClusterNodeJob,
  refreshSharedClusterOverview,
  removeClusterNode,
  updateClusterNode,
  type ClusterNodeSummary
} from '@/web/server-first/cluster-client'
import { ClusterNodeFooterBar } from './ClusterNodeFooterBar'
import {
  ClusterNodeResourceTile,
  NodeStatusDot,
  formatBytesGiB,
  formatLoadTriplet,
  formatRelativeAge,
  formatUptime,
  resolveCpuUsedPct,
  resolveDiskStats,
  resolveMemoryStats,
  usageBadgeTextClass
} from './ClusterResourceTiles'

type ClusterNodeCardProps = {
  node: ClusterNodeSummary
  latestWorkerVersion: string | null
  onManageAgents: (node: ClusterNodeSummary) => void
  onJobDispatched: (jobId: string) => void
}

function formatBridgeLabel(mode: ClusterNodeSummary['runtimeBridge']): string {
  switch (mode) {
    case 'builtin':
      return 'Master 内置执行'
    case 'full':
      return '全隧道运行桥接'
    default:
      return '轻量反向探针'
  }
}

export function ClusterNodeCard({
  node,
  latestWorkerVersion,
  onManageAgents,
  onJobDispatched
}: ClusterNodeCardProps): React.JSX.Element {
  const [busy, setBusy] = useState(false)

  const telemetry = node.telemetry
  const cachedRepos = telemetry?.cachedRepos ?? []
  const cpuPct = telemetry ? resolveCpuUsedPct(telemetry) : null
  const mem = telemetry ? resolveMemoryStats(telemetry) : null
  const disk = telemetry ? resolveDiskStats(telemetry) : null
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
          : `${node.name} 已暂停调度（仅控制面 / 保持现有任务）`
      )
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '切换调度状态失败')
    } finally {
      setBusy(false)
    }
  }

  const handleAddLabel = async (next: string) => {
    setBusy(true)
    try {
      await updateClusterNode(node.id, { labels: [...node.labels, next] })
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
    <article className="@container overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-ring/40">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <NodeStatusDot status={node.status} cordoned={node.cordoned} />
            <h3 className="truncate text-sm font-semibold text-foreground">{node.name}</h3>
            <Badge variant="hostContext">
              {node.kind === 'master-builtin'
                ? 'Master 内置'
                : `Worker ${node.agentVersion ? `v${node.agentVersion}` : '探针'}`}
            </Badge>
            {node.status === 'offline' ? <Badge variant="outline">离线</Badge> : null}
            {node.status === 'updating' ? <Badge variant="secondary">自更新中</Badge> : null}
            {node.cordoned ? <Badge variant="warning">暂停调度</Badge> : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
            <span>{telemetry?.hostname ?? node.id}</span>
            <span aria-hidden="true">·</span>
            <span>{telemetry ? `${telemetry.platform}/${telemetry.arch}` : '等待探针上报'}</span>
            {telemetry ? (
              <>
                <span aria-hidden="true">·</span>
                <span>运行 {formatUptime(telemetry.uptimeSeconds)}</span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>心跳 {formatRelativeAge(node.lastSeenAt)}</span>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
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
            title={node.cordoned ? '恢复接收新工作区调度' : '暂停调度（保持现有工作区不受影响）'}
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
                title="从 Master 拉取最新探针版本并自动平滑重启"
              >
                <RefreshCw className="size-3" />
                {needsProbeUpdate ? `升级 v${latestWorkerVersion}` : '自更新'}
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

      {telemetry && mem && disk ? (
        <div className="grid gap-3 p-4 @2xl:grid-cols-3">
          <ClusterNodeResourceTile
            title="CPU 负载"
            icon={<Cpu className="size-3.5" />}
            rightBadge={`${telemetry.cpuCores} vCPU`}
            rightBadgeClass={usageBadgeTextClass(cpuPct)}
            heroValue={cpuPct !== null ? `${cpuPct.toFixed(1)}%` : '—'}
            heroSuffix={
              telemetry.loadAvg1m !== null ? `Load ${telemetry.loadAvg1m.toFixed(2)}` : undefined
            }
            percent={cpuPct}
            rows={[
              { label: 'Load 1/5/15', value: formatLoadTriplet(telemetry), mono: true },
              { label: '架构平台', value: `${telemetry.platform}/${telemetry.arch}`, mono: true },
              { label: '运行时长', value: formatUptime(telemetry.uptimeSeconds) }
            ]}
          />

          <ClusterNodeResourceTile
            title="内存占用"
            icon={<MemoryStick className="size-3.5" />}
            rightBadge={mem.usedPct !== null ? `${mem.usedPct}%` : '—'}
            rightBadgeClass={usageBadgeTextClass(mem.usedPct)}
            heroValue={formatBytesGiB(mem.used)}
            heroSuffix={`/ ${formatBytesGiB(mem.total)}`}
            percent={mem.usedPct}
            rows={[
              { label: '真实可用', value: formatBytesGiB(mem.available), mono: true },
              { label: '活跃工作区', value: `${telemetry.activeWorkspaces} 个`, mono: true },
              { label: '连接模式', value: formatBridgeLabel(node.runtimeBridge) }
            ]}
          />

          <ClusterNodeResourceTile
            title="存储空间"
            icon={<HardDrive className="size-3.5" />}
            rightBadge={disk.usedPct !== null ? `${disk.usedPct}%` : '—'}
            rightBadgeClass={usageBadgeTextClass(disk.usedPct)}
            heroValue={formatBytesGiB(disk.used)}
            heroSuffix={disk.total ? `/ ${formatBytesGiB(disk.total)}` : undefined}
            percent={disk.usedPct}
            rows={[
              { label: '可用空间', value: formatBytesGiB(disk.free), mono: true },
              { label: '缓存仓库', value: `${cachedRepos.length} 个`, mono: true },
              { label: '数据目录', value: telemetry.diskMountPath ?? '—', mono: true }
            ]}
          />
        </div>
      ) : (
        <div className="px-4 py-4 text-xs text-muted-foreground">
          等待该主机探针上报 CPU、内存、磁盘与 Agent CLI 画像…
        </div>
      )}

      <ClusterNodeFooterBar
        node={node}
        busy={busy}
        onAddLabel={handleAddLabel}
        onRemoveLabel={handleRemoveLabel}
      />
    </article>
  )
}
