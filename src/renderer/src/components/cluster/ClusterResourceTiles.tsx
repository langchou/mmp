import React from 'react'
import type { Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ClusterNodeStatus, ClusterNodeTelemetry } from '@/web/server-first/cluster-client'

const GIB = 1024 * 1024 * 1024
const MIB = 1024 * 1024

export function formatBytesGiB(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return '—'
  }
  if (bytes < GIB && bytes >= MIB) {
    return `${Math.round(bytes / MIB)} MB`
  }
  return `${(bytes / GIB).toFixed(1)} GB`
}

export function formatUptime(seconds: number | null | undefined, t: Translate): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '—'
  }
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor((seconds % 86_400) / 3_600)
  const minutes = Math.floor((seconds % 3_600) / 60)
  if (days > 0) {
    return t('mmp.cluster.time.uptimeDaysHours', '{{days}}d {{hours}}h', { days, hours })
  }
  if (hours > 0) {
    return t('mmp.cluster.time.uptimeHoursMinutes', '{{hours}}h {{minutes}}m', { hours, minutes })
  }
  return t('mmp.cluster.time.uptimeMinutes', '{{minutes}}m', { minutes: Math.max(1, minutes) })
}

export function formatRelativeAge(timestampMs: number | null | undefined, t: Translate): string {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return '—'
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000))
  if (diffSec < 5) {
    return t('mmp.cluster.time.justNow', 'just now')
  }
  if (diffSec < 60) {
    return t('mmp.cluster.time.secondsAgo', '{{count}}s ago', { count: diffSec })
  }
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) {
    return t('mmp.cluster.time.minutesAgo', '{{count}}m ago', { count: diffMin })
  }
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) {
    return t('mmp.cluster.time.hoursAgo', '{{count}}h ago', { count: diffHours })
  }
  return t('mmp.cluster.time.daysAgo', '{{count}}d ago', { count: Math.floor(diffHours / 24) })
}

export function formatLoadTriplet(telemetry: ClusterNodeTelemetry): string {
  const parts = [telemetry.loadAvg1m, telemetry.loadAvg5m, telemetry.loadAvg15m]
  if (parts.every((item) => item === null || item === undefined)) {
    return '—'
  }
  return parts.map((item) => (typeof item === 'number' ? item.toFixed(2) : '—')).join(' / ')
}

export function resolveCpuUsedPct(telemetry: ClusterNodeTelemetry): number | null {
  if (typeof telemetry.cpuUsedPct === 'number' && Number.isFinite(telemetry.cpuUsedPct)) {
    return Math.min(100, Math.max(0, Math.round(telemetry.cpuUsedPct * 10) / 10))
  }
  if (telemetry.loadAvg1m !== null && telemetry.cpuCores > 0) {
    return Math.min(100, Math.max(0, Math.round((telemetry.loadAvg1m / telemetry.cpuCores) * 100)))
  }
  return null
}

export function resolveMemoryStats(telemetry: ClusterNodeTelemetry): {
  total: number
  available: number
  used: number
  usedPct: number | null
} {
  const total = telemetry.memTotalBytes
  const available = Math.min(
    total,
    Math.max(0, telemetry.memAvailableBytes ?? telemetry.memFreeBytes)
  )
  const used =
    typeof telemetry.memUsedBytes === 'number' && Number.isFinite(telemetry.memUsedBytes)
      ? Math.min(total, Math.max(0, telemetry.memUsedBytes))
      : Math.max(0, total - available)
  const usedPct = total > 0 ? Math.round((used / total) * 100) : null
  return { total, available, used, usedPct }
}

export function resolveDiskStats(telemetry: ClusterNodeTelemetry): {
  total: number | null
  free: number | null
  used: number | null
  usedPct: number | null
} {
  const total = telemetry.diskTotalBytes
  const free = telemetry.diskFreeBytes
  const used =
    typeof telemetry.diskUsedBytes === 'number' && Number.isFinite(telemetry.diskUsedBytes)
      ? telemetry.diskUsedBytes
      : total !== null && free !== null
        ? Math.max(0, total - free)
        : null
  const usedPct = total && used !== null && total > 0 ? Math.round((used / total) * 100) : null
  return { total, free, used, usedPct }
}

export function NodeStatusDot({
  status,
  cordoned
}: {
  status: ClusterNodeStatus
  cordoned: boolean
}): React.JSX.Element {
  const isHealthy = status === 'online' && !cordoned
  const isWarning = status === 'online' || status === 'updating'

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-3.5 shrink-0 rounded-full border-2 transition-colors',
        isHealthy
          ? 'border-status-success bg-status-success-background'
          : isWarning
            ? 'border-status-warning bg-status-warning-background'
            : 'border-muted-foreground/50 bg-transparent'
      )}
    />
  )
}

export function ClusterUsageBar({
  percent,
  invertVitality = false
}: {
  percent: number | null
  invertVitality?: boolean
}): React.JSX.Element {
  const clamped = percent === null ? 0 : Math.min(100, Math.max(0, percent))
  const isCritical = percent !== null && (invertVitality ? percent <= 15 : percent >= 85)
  const isWarning =
    percent !== null && !isCritical && (invertVitality ? percent <= 30 : percent >= 70)

  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-300',
          percent === null
            ? 'bg-muted-foreground/30'
            : isCritical
              ? 'bg-destructive'
              : isWarning
                ? 'bg-status-warning'
                : 'mmp-vitality-bar bg-status-success'
        )}
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}

export function ClusterNodeResourceTile({
  title,
  icon,
  rightBadge,
  heroValue,
  heroSuffix,
  percent,
  rows
}: {
  title: string
  icon: React.ReactNode
  rightBadge: string
  heroValue: string
  heroSuffix?: string
  percent: number | null
  rows: { label: string; value: string; mono?: boolean }[]
}): React.JSX.Element {
  const isCritical = percent !== null && percent >= 85
  const isWarning = percent !== null && !isCritical && percent >= 70

  return (
    <div className="flex flex-col justify-between gap-2.5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {icon}
            <span>{title}</span>
          </div>
          <span
            className={cn(
              'font-mono text-xs font-medium tabular-nums',
              percent === null
                ? 'text-muted-foreground'
                : isCritical
                  ? 'text-destructive'
                  : isWarning
                    ? 'text-status-warning-text'
                    : 'text-status-success'
            )}
          >
            {rightBadge}
          </span>
        </div>

        <div className="mt-1.5 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {heroValue}
          </span>
          {heroSuffix ? (
            <span className="text-xs text-muted-foreground tabular-nums">{heroSuffix}</span>
          ) : null}
        </div>

        <div className="mt-2.5">
          <ClusterUsageBar percent={percent} />
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2 pt-1">
        {rows.map((row) => (
          <div key={row.label} className="min-w-0">
            <dt className="truncate text-2xs text-muted-foreground">{row.label}</dt>
            <dd
              className={cn(
                'mt-0.5 truncate text-xs font-medium text-foreground tabular-nums',
                row.mono && 'font-mono text-2xs'
              )}
              title={row.value}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
