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
import { useTranslate, type Translate } from '@/i18n/use-translate'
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

function formatBridgeLabel(mode: ClusterNodeSummary['runtimeBridge'], t: Translate): string {
  if (mode === 'builtin') {
    return t('mmp.cluster.node.masterBuiltin', 'Master Built-in')
  }
  return mode === 'full'
    ? t('mmp.cluster.node.bridgeFull', 'Full Runtime Bridge')
    : t('mmp.cluster.node.bridgeProbe', 'Probe Only')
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
  const t = useTranslate()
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
                ? t('mmp.cluster.node.masterBuiltin', 'Master Built-in')
                : node.agentVersion
                  ? t('mmp.cluster.node.workerVersion', 'Worker v{{version}}', {
                      version: node.agentVersion
                    })
                  : t('mmp.cluster.node.workerProbe', 'Worker Probe')}
            </span>
            {node.status === 'offline' ? (
              <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-2xs text-muted-foreground">
                {t('mmp.cluster.status.offline', 'Offline')}
              </span>
            ) : null}
            {node.status === 'updating' ? (
              <span className="inline-flex items-center rounded-full border border-status-warning-border bg-status-warning-background px-2.5 py-0.5 text-2xs font-medium text-status-warning-text">
                {t('mmp.cluster.status.updating', 'Updating')}
              </span>
            ) : null}
            {node.cordoned ? (
              <span className="inline-flex items-center rounded-full border border-status-warning-border bg-status-warning-background px-2.5 py-0.5 text-2xs font-medium text-status-warning-text">
                {t('mmp.cluster.status.cordoned', 'Cordoned')}
              </span>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
            <span>{telemetry?.hostname ?? node.id}</span>
            <span aria-hidden="true">·</span>
            <span>
              {telemetry
                ? `${telemetry.platform}/${telemetry.arch}`
                : t('mmp.cluster.node.awaitingProbe', 'Awaiting probe report')}
            </span>
            {telemetry ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {t('mmp.cluster.node.uptimeInline', 'Uptime {{uptime}}', {
                    uptime: formatUptime(telemetry.uptimeSeconds, t)
                  })}
                </span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>
              {t('mmp.cluster.node.heartbeatInline', 'Heartbeat {{age}}', {
                age: formatRelativeAge(node.lastSeenAt, t)
              })}
            </span>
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
            <span>{t('mmp.cluster.node.manageAgents', 'Agents')}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runMutation(
                async () => {
                  await updateClusterNode(node.id, { cordoned: !node.cordoned })
                  toast.success(
                    node.cordoned
                      ? t('mmp.cluster.node.uncordonSuccess', '{{name}} resumed scheduling', {
                          name: node.name
                        })
                      : t(
                          'mmp.cluster.node.cordonSuccess',
                          '{{name}} cordoned (existing workloads preserved)',
                          { name: node.name }
                        )
                  )
                },
                t('mmp.cluster.node.cordonError', 'Failed to toggle scheduling state')
              )
            }
            title={
              node.cordoned
                ? t('mmp.cluster.node.uncordonTitle', 'Resume scheduling new workspaces')
                : t('mmp.cluster.node.cordonTitle', 'Pause scheduling (keep active workspaces)')
            }
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            {node.cordoned ? (
              <>
                <PlayCircle className="size-3.5" />
                <span>{t('mmp.cluster.node.uncordon', 'Uncordon')}</span>
              </>
            ) : (
              <>
                <PauseCircle className="size-3.5" />
                <span>{t('mmp.cluster.node.cordon', 'Cordon')}</span>
              </>
            )}
          </button>
          {node.kind === 'probe-worker' ? (
            <>
              <button
                type="button"
                disabled={busy || node.status !== 'online'}
                onClick={() =>
                  void runMutation(
                    async () => {
                      const res = await dispatchClusterNodeJob(node.id, {
                        kind: 'worker-self-update'
                      })
                      onJobDispatched(res.job.id)
                      toast.success(
                        t(
                          'mmp.cluster.node.selfUpdateDispatched',
                          'Dispatched probe self-update to {{name}}',
                          {
                            name: node.name
                          }
                        )
                      )
                    },
                    t('mmp.cluster.node.selfUpdateError', 'Failed to trigger probe self-update')
                  )
                }
                title={t(
                  'mmp.cluster.node.selfUpdateTitle',
                  'Fetch latest worker script from Master and restart smoothly'
                )}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors disabled:pointer-events-none disabled:opacity-50',
                  needsProbeUpdate
                    ? 'border-status-success-border bg-status-success-background font-medium text-status-success hover:bg-accent'
                    : 'border-border bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'
                )}
              >
                <RefreshCw className="size-3" />
                <span>
                  {needsProbeUpdate
                    ? t('mmp.cluster.node.upgradeToVersion', 'Upgrade v{{version}}', {
                        version: latestWorkerVersion
                      })
                    : t('mmp.cluster.node.selfUpdate', 'Self-update')}
                </span>
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label={t('mmp.cluster.node.removeAria', 'Remove node {{name}}', {
                  name: node.name
                })}
                onClick={() =>
                  void runMutation(
                    async () => {
                      await removeClusterNode(node.id)
                      toast.success(
                        t('mmp.cluster.node.removedSuccess', 'Removed node {{name}}', {
                          name: node.name
                        })
                      )
                    },
                    t('mmp.cluster.node.removeError', 'Failed to remove node')
                  )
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
              title={t('mmp.cluster.metrics.cpuLoad', 'CPU Load')}
              icon={<Cpu className="size-3.5" />}
              rightBadge={`${telemetry.cpuCores} vCPU`}
              heroValue={cpuPct !== null ? `${cpuPct.toFixed(1)}%` : '—'}
              heroSuffix={
                telemetry.loadAvg1m !== null ? `Load ${telemetry.loadAvg1m.toFixed(2)}` : undefined
              }
              percent={cpuPct}
              rows={[
                {
                  label: t('mmp.cluster.metrics.loadTriplet', 'Load 1/5/15'),
                  value: formatLoadTriplet(telemetry),
                  mono: true
                },
                {
                  label: t('mmp.cluster.metrics.platform', 'Platform'),
                  value: `${telemetry.platform}/${telemetry.arch}`,
                  mono: true
                },
                {
                  label: t('mmp.cluster.metrics.uptime', 'Uptime'),
                  value: formatUptime(telemetry.uptimeSeconds, t)
                }
              ]}
            />
          </div>

          <div className="@2xl:pl-6">
            <ClusterNodeResourceTile
              title={t('mmp.cluster.metrics.memory', 'Memory Usage')}
              icon={<MemoryStick className="size-3.5" />}
              rightBadge={mem.usedPct !== null ? `${mem.usedPct}%` : '—'}
              heroValue={formatBytesGiB(mem.used)}
              heroSuffix={`/ ${formatBytesGiB(mem.total)}`}
              percent={mem.usedPct}
              rows={[
                {
                  label: t('mmp.cluster.metrics.available', 'Available'),
                  value: formatBytesGiB(mem.available),
                  mono: true
                },
                {
                  label: t('mmp.cluster.metrics.activeWorkspaces', 'Workspaces'),
                  value: String(telemetry.activeWorkspaces),
                  mono: true
                },
                {
                  label: t('mmp.cluster.metrics.bridgeMode', 'Mode'),
                  value: formatBridgeLabel(node.runtimeBridge, t)
                }
              ]}
            />
          </div>

          <div className="@2xl:pl-6">
            <ClusterNodeResourceTile
              title={t('mmp.cluster.metrics.storage', 'Storage')}
              icon={<HardDrive className="size-3.5" />}
              rightBadge={disk.usedPct !== null ? `${disk.usedPct}%` : '—'}
              heroValue={formatBytesGiB(disk.used)}
              heroSuffix={disk.total ? `/ ${formatBytesGiB(disk.total)}` : undefined}
              percent={disk.usedPct}
              rows={[
                {
                  label: t('mmp.cluster.metrics.freeSpace', 'Free'),
                  value: formatBytesGiB(disk.free),
                  mono: true
                },
                {
                  label: t('mmp.cluster.metrics.cachedRepos', 'Cached Repos'),
                  value: String(cachedRepos.length),
                  mono: true
                },
                {
                  label: t('mmp.cluster.metrics.dataDir', 'Mount'),
                  value: telemetry.diskMountPath ?? '—',
                  mono: true
                }
              ]}
            />
          </div>
        </div>
      ) : (
        <div className="px-5 py-5 text-xs text-muted-foreground">
          {t(
            'mmp.cluster.node.awaitingTelemetry',
            'Waiting for probe telemetry (CPU, memory, disk, and installed Agent CLIs)…'
          )}
        </div>
      )}

      <ClusterNodeFooterBar
        node={node}
        busy={busy}
        onAddLabel={(next) =>
          runMutation(
            () =>
              updateClusterNode(node.id, { labels: [...node.labels, next] }).then(() => undefined),
            t('mmp.cluster.node.addLabelError', 'Failed to add label')
          )
        }
        onRemoveLabel={(target) =>
          runMutation(
            () =>
              updateClusterNode(node.id, {
                labels: node.labels.filter((item) => item !== target)
              }).then(() => undefined),
            t('mmp.cluster.node.removeLabelError', 'Failed to remove label')
          )
        }
      />
    </article>
  )
}
