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
import { cn } from '@/lib/class-names'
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
  resolveMemoryStats
} from './ClusterResourceTiles'

type ClusterNodeCardProps = {
  node: ClusterNodeSummary
  latestWorkerVersion: string | null
  onManageAgents: (node: ClusterNodeSummary) => void
  onJobDispatched: (jobId: string) => void
}

function formatBridgeLabel(mode: ClusterNodeSummary['runtimeBridge']): string {
  if (mode === 'builtin') {
    return 'Master 内置'
  }
  return mode === 'full' ? '全隧道桥接' : '轻量探针'
}

async function runNodeBusyMutation(
  setBusy: (busy: boolean) => void,
  fn: () => Promise<void>,
  fallbackError: string
): Promise<void> {
  setBusy(true)
  try {
    await fn()
    void refreshSharedClusterOverview()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : fallbackError)
  } finally {
    setBusy(false)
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

  const runMutation = (fn: () => Promise<void>, fallbackError: string) =>
    runNodeBusyMutation(setBusy, fn, fallbackError)

  return (
    <article className="mmp-bento-card @container overflow-hidden rounded-2xl border border-border bg-card transition-colors">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <NodeStatusDot status={node.status} cordoned={node.cordoned} />
            <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
              {node.name}
            </h3>
            <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-2xs font-medium text-muted-foreground">
              {node.kind === 'master-builtin'
                ? 'Master 内置'
                : `Worker ${node.agentVersion ? `v${node.agentVersion}` : '探针'}`}
            </span>
            {node.status === 'offline' ? (
              <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-2xs text-muted-foreground">
                离线
              </span>
            ) : null}
            {node.status === 'updating' ? (
              <span className="inline-flex items-center rounded-full border border-status-warning-border bg-status-warning-background px-2.5 py-0.5 text-2xs font-medium text-status-warning-text">
                自更新中
              </span>
            ) : null}
            {node.cordoned ? (
              <span className="inline-flex items-center rounded-full border border-status-warning-border bg-status-warning-background px-2.5 py-0.5 text-2xs font-medium text-status-warning-text">
                暂停调度
              </span>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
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
          <button
            type="button"
            disabled={busy || node.status !== 'online'}
            onClick={() => onManageAgents(node)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
          >
            <Wrench className="size-3.5" />
            <span>Agent 管理</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runMutation(async () => {
                await updateClusterNode(node.id, { cordoned: !node.cordoned })
                toast.success(
                  node.cordoned
                    ? `${node.name} 已恢复调度`
                    : `${node.name} 已暂停调度（保持现有任务）`
                )
              }, '切换调度状态失败')
            }
            title={node.cordoned ? '恢复接收新工作区调度' : '暂停调度（保持现有工作区不受影响）'}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            {node.cordoned ? (
              <>
                <PlayCircle className="size-3.5" />
                <span>恢复调度</span>
              </>
            ) : (
              <>
                <PauseCircle className="size-3.5" />
                <span>暂停调度</span>
              </>
            )}
          </button>
          {node.kind === 'probe-worker' ? (
            <>
              <button
                type="button"
                disabled={busy || node.status !== 'online'}
                onClick={() =>
                  void runMutation(async () => {
                    const res = await dispatchClusterNodeJob(node.id, {
                      kind: 'worker-self-update'
                    })
                    onJobDispatched(res.job.id)
                    toast.success(`已向 ${node.name} 下发探针自更新`)
                  }, '触发自更新失败')
                }
                title="从 Master 拉取最新探针版本并自动平滑重启"
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors disabled:pointer-events-none disabled:opacity-50',
                  needsProbeUpdate
                    ? 'border-status-success-border bg-status-success-background font-medium text-status-success hover:bg-accent'
                    : 'border-border bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'
                )}
              >
                <RefreshCw className="size-3" />
                <span>{needsProbeUpdate ? `升级 v${latestWorkerVersion}` : '自更新'}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label={`移除节点 ${node.name}`}
                onClick={() =>
                  void runMutation(async () => {
                    await removeClusterNode(node.id)
                    toast.success(`已移除节点 ${node.name}`)
                  }, '移除节点失败')
                }
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/50 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive disabled:pointer-events-none disabled:opacity-50"
              >
                <Trash2 className="size-3.5" />
              </button>
            </>
          ) : null}
        </div>
      </div>

      {telemetry && mem && disk ? (
        <div className="grid gap-6 px-5 py-4 @2xl:grid-cols-3 @2xl:divide-x @2xl:divide-border/50">
          <div>
            <ClusterNodeResourceTile
              title="CPU 负载"
              icon={<Cpu className="size-3.5" />}
              rightBadge={`${telemetry.cpuCores} vCPU`}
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
          </div>

          <div className="@2xl:pl-6">
            <ClusterNodeResourceTile
              title="内存占用"
              icon={<MemoryStick className="size-3.5" />}
              rightBadge={mem.usedPct !== null ? `${mem.usedPct}%` : '—'}
              heroValue={formatBytesGiB(mem.used)}
              heroSuffix={`/ ${formatBytesGiB(mem.total)}`}
              percent={mem.usedPct}
              rows={[
                { label: '真实可用', value: formatBytesGiB(mem.available), mono: true },
                { label: '活跃工作区', value: `${telemetry.activeWorkspaces} 个`, mono: true },
                { label: '连接模式', value: formatBridgeLabel(node.runtimeBridge) }
              ]}
            />
          </div>

          <div className="@2xl:pl-6">
            <ClusterNodeResourceTile
              title="存储空间"
              icon={<HardDrive className="size-3.5" />}
              rightBadge={disk.usedPct !== null ? `${disk.usedPct}%` : '—'}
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
        </div>
      ) : (
        <div className="px-5 py-5 text-xs text-muted-foreground">
          等待该主机探针上报 CPU、内存、磁盘与 Agent CLI 画像…
        </div>
      )}

      <ClusterNodeFooterBar
        node={node}
        busy={busy}
        onAddLabel={(next) =>
          runMutation(
            () =>
              updateClusterNode(node.id, { labels: [...node.labels, next] }).then(() => undefined),
            '添加标签失败'
          )
        }
        onRemoveLabel={(target) =>
          runMutation(
            () =>
              updateClusterNode(node.id, {
                labels: node.labels.filter((item) => item !== target)
              }).then(() => undefined),
            '移除标签失败'
          )
        }
      />
    </article>
  )
}
