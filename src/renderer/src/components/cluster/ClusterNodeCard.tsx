import React, { useState } from 'react'
import { Cpu, HardDrive, MemoryStick } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  refreshSharedClusterOverview,
  updateClusterNode,
  type ClusterNodeSummary
} from '@/web/server-first/cluster-client'
import { ClusterNodeFooterBar } from './ClusterNodeFooterBar'
import { ClusterNodeHeader } from './ClusterNodeHeader'
import {
  ClusterNodeResourceTile,
  formatBytesGiB,
  formatLoadTriplet,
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

  const runMutation = (fn: () => Promise<void>, fallbackError: string) =>
    runNodeBusyMutation(setBusy, fn, fallbackError)

  return (
    <article className="mmp-bento-card @container overflow-hidden rounded-2xl border border-border bg-card transition-colors">
      <ClusterNodeHeader
        node={node}
        busy={busy}
        latestWorkerVersion={latestWorkerVersion}
        runMutation={runMutation}
        onManageAgents={onManageAgents}
        onJobDispatched={onJobDispatched}
      />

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
