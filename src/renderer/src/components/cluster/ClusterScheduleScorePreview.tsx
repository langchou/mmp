import React from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/class-names'
import type { ClusterScheduleDecision } from '@/web/server-first/cluster-client'

type ClusterScheduleScorePreviewProps = {
  decision: ClusterScheduleDecision | null
  loading: boolean
}

export function ClusterScheduleScorePreview({
  decision,
  loading
}: ClusterScheduleScorePreviewProps): React.JSX.Element | null {
  if (!decision) {
    return null
  }

  if (!decision.ok) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
        {decision.message}
      </div>
    )
  }

  const candidates = decision.candidates.slice(0, 4)
  const maxScore = Math.max(100, ...candidates.map((item) => Math.max(0, item.score)))

  return (
    <div className="mmp-bento-card space-y-3 rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span
            aria-hidden="true"
            className="size-3.5 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
          />
          <span className="text-muted-foreground">预计调度至</span>
          <span className="font-semibold text-foreground">{decision.selectedNode.name}</span>
        </div>

        <div className="flex items-center gap-2">
          {loading ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
          <span className="font-mono text-sm font-semibold text-status-success tabular-nums">
            评分 {decision.score}
          </span>
        </div>
      </div>

      {decision.reasons.length > 0 || decision.needsCliInstall ? (
        <div className="flex flex-wrap gap-1.5">
          {decision.reasons.map((reason) => (
            <span
              key={reason}
              className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-2xs text-muted-foreground"
            >
              {reason}
            </span>
          ))}
          {decision.needsCliInstall ? (
            <span className="inline-flex items-center rounded-full border border-status-warning-border bg-status-warning-background px-2.5 py-0.5 text-2xs text-status-warning-text">
              自动预装所需 CLI
            </span>
          ) : null}
        </div>
      ) : null}

      {candidates.length > 1 ? (
        <div className="space-y-2 border-t border-border/60 pt-2.5">
          {candidates.map((candidate) => {
            const isSelected = candidate.nodeId === decision.selectedNode.id
            const widthPct = candidate.eligible
              ? Math.min(100, Math.max(6, Math.round((candidate.score / maxScore) * 100)))
              : 0

            return (
              <div key={candidate.nodeId} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-2xs">
                  <span
                    className={cn(
                      'truncate',
                      isSelected ? 'font-medium text-foreground' : 'text-muted-foreground'
                    )}
                  >
                    {candidate.nodeName}
                  </span>
                  <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                    {candidate.eligible
                      ? `${candidate.score} 分`
                      : (candidate.disqualifiedReason ?? '不可用')}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width] duration-300',
                      isSelected
                        ? 'mmp-vitality-bar bg-status-success'
                        : candidate.eligible
                          ? 'bg-chart-2'
                          : 'bg-muted-foreground/30'
                    )}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
