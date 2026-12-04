import React from 'react'
import { Loader2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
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
  const t = useTranslate()

  if (!decision) {
    return null
  }

  if (!decision.ok) {
    return (
      <div className="space-y-2 rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">{decision.message}</span>
          {loading ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : null}
        </div>
        {decision.candidates.length > 0 ? (
          <ul className="space-y-1 border-t border-destructive/20 pt-2 text-2xs">
            {decision.candidates.map((candidate) => (
              <li key={candidate.nodeId} className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{candidate.nodeName}</span>
                <span className="shrink-0 font-mono opacity-90">
                  {candidate.disqualifiedReason ??
                    t('mmp.cluster.scheduler.unavailable', 'Unavailable')}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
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
          <span className="text-muted-foreground">
            {t('mmp.cluster.scheduler.predictedTarget', 'Scheduled target')}
          </span>
          <span className="font-semibold text-foreground">{decision.selectedNode.name}</span>
        </div>

        <div className="flex items-center gap-2">
          {loading ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
          <span className="font-mono text-sm font-semibold text-status-success tabular-nums">
            {t('mmp.cluster.scheduler.scoreBadge', 'Score {{score}}', { score: decision.score })}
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
              {t('mmp.cluster.scheduler.willPreinstallCli', 'Will auto-install required CLI')}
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
                      ? t('mmp.cluster.scheduler.candidatePoints', '{{score}} pts', {
                          score: candidate.score
                        })
                      : (candidate.disqualifiedReason ??
                        t('mmp.cluster.scheduler.unavailable', 'Unavailable'))}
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
