import React from 'react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { useTranslate } from '@/i18n/use-translate'
import type { ClusterNodeSummary } from '@/web/server-first/cluster-client'
import {
  ClusterUsageBar,
  formatBytesGiB,
  resolveCpuUsedPct,
  resolveDiskStats,
  resolveMemoryStats
} from './ClusterResourceTiles'

export type ClusterCapacitySummary = {
  onlineCount: number
  updatingCount: number
  offlineCount: number
  cordonedCount: number
  schedulableCount: number
  totalCores: number
  avgCpuPct: number | null
  memTotal: number
  memUsed: number
  memAvail: number
  memUsedPct: number | null
  diskTotal: number
  diskFree: number
  diskUsed: number
  diskUsedPct: number | null
  activeWorkspaces: number
  cachedRepos: number
  lastCollectedAt: number | null
}

export function computeClusterCapacitySummary(
  nodes: readonly ClusterNodeSummary[]
): ClusterCapacitySummary {
  const online = nodes.filter((n) => n.status === 'online')
  const updating = nodes.filter((n) => n.status === 'updating')
  const offline = nodes.filter((n) => n.status === 'offline')
  const cordoned = nodes.filter((n) => n.cordoned)
  const schedulable = online.filter((n) => !n.cordoned)

  let totalCores = 0
  let weightedCpuSum = 0
  let cpuWeight = 0
  let memTotal = 0
  let memUsed = 0
  let memAvail = 0
  let diskTotal = 0
  let diskFree = 0
  let diskUsed = 0
  let activeWorkspaces = 0
  let cachedRepos = 0
  let lastCollectedAt = 0

  for (const node of online) {
    const t = node.telemetry
    if (!t) {
      continue
    }
    totalCores += t.cpuCores
    const cpuPct = resolveCpuUsedPct(t)
    if (cpuPct !== null) {
      weightedCpuSum += cpuPct * t.cpuCores
      cpuWeight += t.cpuCores
    }
    const m = resolveMemoryStats(t)
    memTotal += m.total
    memUsed += m.used
    memAvail += m.available
    const d = resolveDiskStats(t)
    if (d.total !== null && d.free !== null && d.used !== null) {
      diskTotal += d.total
      diskFree += d.free
      diskUsed += d.used
    }
    activeWorkspaces += t.activeWorkspaces
    cachedRepos += t.cachedRepos.length
    if (t.collectedAt > lastCollectedAt) {
      lastCollectedAt = t.collectedAt
    }
  }

  return {
    onlineCount: online.length,
    updatingCount: updating.length,
    offlineCount: offline.length,
    cordonedCount: cordoned.length,
    schedulableCount: schedulable.length,
    totalCores,
    avgCpuPct: cpuWeight > 0 ? Math.round((weightedCpuSum / cpuWeight) * 10) / 10 : null,
    memTotal,
    memUsed,
    memAvail,
    memUsedPct: memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null,
    diskTotal,
    diskFree,
    diskUsed,
    diskUsedPct: diskTotal > 0 ? Math.round((diskUsed / diskTotal) * 100) : null,
    activeWorkspaces,
    cachedRepos,
    lastCollectedAt: lastCollectedAt || null
  }
}

type ClusterHeroSectionProps = {
  masterName: string
  totalNodes: number
  projectCount: number
  summary: ClusterCapacitySummary
}

export function ClusterHeroSection({
  masterName,
  totalNodes,
  projectCount,
  summary
}: ClusterHeroSectionProps): React.JSX.Element {
  const t = useTranslate()
  const cpuHeadroomPct =
    summary.avgCpuPct !== null
      ? Math.max(0, Math.min(100, Math.round(100 - summary.avgCpuPct)))
      : summary.onlineCount > 0
        ? 100
        : 0

  return (
    <section className="grid items-stretch gap-6 lg:grid-cols-12">
      <div className="flex flex-col justify-between gap-4 lg:col-span-7">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span className="font-medium text-foreground/90">
              {t('mmp.cluster.hero.computeHeadroom', 'Cluster Compute Headroom')}
            </span>
            <span className="tabular-nums">
              {t(
                'mmp.cluster.hero.schedulableSummary',
                'Schedulable {{schedulable}}/{{total}} · {{cores}} vCPU',
                {
                  schedulable: summary.schedulableCount,
                  total: totalNodes,
                  cores: summary.totalCores
                }
              )}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-semibold tracking-tight text-foreground tabular-nums">
                {cpuHeadroomPct}%
              </span>
              <span className="text-xs text-muted-foreground">
                {t('mmp.cluster.hero.availableSuffix', 'available')}
              </span>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t('mmp.cluster.hero.usedPct', 'Used {{pct}}', {
                pct: summary.avgCpuPct !== null ? `${summary.avgCpuPct.toFixed(1)}%` : '0%'
              })}
            </span>
          </div>

          <ClusterUsageBar
            percent={summary.onlineCount > 0 ? cpuHeadroomPct : null}
            invertVitality
          />
        </div>

        <div className="grid grid-cols-3 gap-6 pt-1">
          <div className="min-w-0 space-y-1">
            <div className="truncate text-xs text-muted-foreground">
              {t('mmp.cluster.hero.vcpuTitle', 'Cluster vCPU Cores')}
            </div>
            <div className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
              {summary.totalCores > 0
                ? t('mmp.cluster.hero.coreCount', '{{count}} Core', { count: summary.totalCores })
                : '—'}
            </div>
            <div className="truncate text-2xs text-muted-foreground tabular-nums">
              {t('mmp.cluster.hero.onlineWeighted', '{{count}} online weighted', {
                count: summary.onlineCount
              })}
            </div>
          </div>

          <div className="min-w-0 space-y-1">
            <div className="truncate text-xs text-muted-foreground">
              {t('mmp.cluster.hero.memoryPool', 'Available Memory Pool')}
            </div>
            <div className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
              {summary.memTotal > 0 ? formatBytesGiB(summary.memAvail) : '—'}
            </div>
            <div className="truncate text-2xs text-muted-foreground tabular-nums">
              {summary.memTotal > 0
                ? t('mmp.cluster.hero.memoryTotal', 'Total {{total}}', {
                    total: formatBytesGiB(summary.memTotal)
                  })
                : t('mmp.cluster.hero.awaitingTelemetry', 'Awaiting node telemetry')}
            </div>
          </div>

          <div className="min-w-0 space-y-1">
            <div className="truncate text-xs text-muted-foreground">
              {t('mmp.cluster.hero.freeStorage', 'Free Storage')}
            </div>
            <div className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
              {summary.diskTotal > 0 ? formatBytesGiB(summary.diskFree) : '—'}
            </div>
            <div className="truncate text-2xs text-muted-foreground tabular-nums">
              {summary.diskUsedPct !== null
                ? t('mmp.cluster.hero.storageDetail', 'Used {{usedPct}}% · Cached {{repos}}', {
                    usedPct: summary.diskUsedPct,
                    repos: summary.cachedRepos
                  })
                : t('mmp.cluster.hero.awaitingTelemetry', 'Awaiting node telemetry')}
            </div>
          </div>
        </div>
      </div>

      <div className="mmp-bento-card flex flex-col justify-between gap-5 rounded-2xl border border-border bg-card p-5 lg:col-span-5">
        <div>
          <div className="text-xs text-muted-foreground">
            {t('mmp.cluster.hero.controlPlaneTopology', 'Control Plane Topology')}
          </div>
          <div className="mt-1 truncate text-lg font-semibold tracking-tight text-foreground">
            {masterName}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-muted-foreground">
            {t('mmp.cluster.hero.statusBreakdownLabel', 'Online / Cordoned / Offline')}
          </span>
          <span className="font-semibold text-foreground tabular-nums">
            {summary.onlineCount} / {summary.cordonedCount} / {summary.offlineCount}
          </span>
        </div>

        <div className="flex items-end justify-between gap-4">
          <div className="mmp-silver-emblem flex h-11 w-16 shrink-0 items-center justify-center rounded-lg border border-border">
            <MmpBrandMark className="size-5" />
          </div>
          <div className="min-w-0 text-right">
            <div className="text-2xs text-muted-foreground">
              {t('mmp.cluster.hero.workloadsPoolLabel', 'Active Workspaces / Projects')}
            </div>
            <div className="mt-0.5 text-base font-semibold tracking-tight text-foreground tabular-nums">
              {t(
                'mmp.cluster.hero.workloadsPoolCount',
                '{{workspaces}} workspaces · {{projects}} projects',
                { workspaces: summary.activeWorkspaces, projects: projectCount }
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
