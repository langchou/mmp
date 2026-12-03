import React from 'react'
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

export function formatUptime(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '—'
  }
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor((seconds % 86_400) / 3_600)
  const minutes = Math.floor((seconds % 3_600) / 60)
  if (days > 0) {
    return `${days}天 ${hours}小时`
  }
  if (hours > 0) {
    return `${hours}小时 ${minutes}分`
  }
  return `${Math.max(1, minutes)}分钟`
}

export function formatRelativeAge(timestampMs: number | null | undefined): string {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return '—'
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000))
  if (diffSec < 5) {
    return '刚刚'
  }
  if (diffSec < 60) {
    return `${diffSec}秒前`
  }
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) {
    return `${diffMin}分钟前`
  }
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) {
    return `${diffHours}小时前`
  }
  return `${Math.floor(diffHours / 24)}天前`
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

export function usageBarFillClass(percent: number | null): string {
  if (percent === null) {
    return 'bg-muted-foreground/30'
  }
  if (percent >= 85) {
    return 'bg-destructive'
  }
  if (percent >= 70) {
    return 'bg-status-warning'
  }
  return 'bg-status-success'
}

export function usageBadgeTextClass(percent: number | null): string {
  if (percent === null) {
    return 'text-muted-foreground'
  }
  if (percent >= 85) {
    return 'text-destructive'
  }
  if (percent >= 70) {
    return 'text-status-warning-text'
  }
  return 'text-status-success'
}

export function NodeStatusDot({
  status,
  cordoned
}: {
  status: ClusterNodeStatus
  cordoned: boolean
}): React.JSX.Element {
  const isHealthy = status === 'online' && !cordoned
  const dotClass = isHealthy
    ? 'bg-status-success'
    : status === 'online' || status === 'updating'
      ? 'bg-status-warning'
      : 'bg-muted-foreground/50'

  return (
    <span
      className="relative flex size-2.5 shrink-0 items-center justify-center"
      aria-hidden="true"
    >
      {isHealthy ? (
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-status-success opacity-35" />
      ) : null}
      <span className={`relative inline-flex size-2 rounded-full ${dotClass}`} />
    </span>
  )
}

export function ClusterUsageBar({ percent }: { percent: number | null }): React.JSX.Element {
  const clamped = percent === null ? 0 : Math.min(100, Math.max(0, percent))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${usageBarFillClass(percent)}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}

export function ClusterSummaryKpiCard({
  label,
  icon,
  primary,
  secondary,
  percent,
  segments,
  footnote
}: {
  label: string
  icon: React.ReactNode
  primary: string
  secondary?: string
  percent?: number | null
  segments?: { key: string; pct: number; className: string }[]
  footnote: string
}): React.JSX.Element {
  return (
    <div className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
        <span className="text-muted-foreground">{icon}</span>
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="whitespace-nowrap text-lg font-semibold tracking-tight text-foreground tabular-nums">
          {primary}
        </span>
        {secondary ? (
          <span className="whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums">
            {secondary}
          </span>
        ) : null}
      </div>
      {segments ? (
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
          {segments.map((seg) =>
            seg.pct > 0 ? (
              <div
                key={seg.key}
                className={`h-full transition-[width] duration-300 ${seg.className}`}
                style={{ width: `${Math.min(100, Math.max(0, seg.pct))}%` }}
              />
            ) : null
          )}
        </div>
      ) : percent !== undefined ? (
        <ClusterUsageBar percent={percent} />
      ) : null}
      <div className="truncate text-[11px] text-muted-foreground tabular-nums">{footnote}</div>
    </div>
  )
}

export function ClusterNodeResourceTile({
  title,
  icon,
  rightBadge,
  rightBadgeClass,
  heroValue,
  heroSuffix,
  percent,
  rows
}: {
  title: string
  icon: React.ReactNode
  rightBadge: string
  rightBadgeClass?: string
  heroValue: string
  heroSuffix?: string
  percent: number | null
  rows: { label: string; value: string; mono?: boolean }[]
}): React.JSX.Element {
  return (
    <div className="flex flex-col rounded-md border border-border/80 bg-muted/25 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <span className="text-muted-foreground">{icon}</span>
          <span>{title}</span>
        </div>
        <span
          className={`font-mono text-[11px] font-medium tabular-nums ${rightBadgeClass ?? 'text-muted-foreground'}`}
        >
          {rightBadge}
        </span>
      </div>

      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="text-base font-semibold tracking-tight text-foreground tabular-nums">
          {heroValue}
        </span>
        {heroSuffix ? (
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {heroSuffix}
          </span>
        ) : null}
      </div>

      <div className="mt-2">
        <ClusterUsageBar percent={percent} />
      </div>

      <dl className="mt-2.5 space-y-1 text-[11px]">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3">
            <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
            <dd
              className={`min-w-0 truncate text-right text-foreground/90 tabular-nums ${row.mono ? 'font-mono' : ''}`}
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
