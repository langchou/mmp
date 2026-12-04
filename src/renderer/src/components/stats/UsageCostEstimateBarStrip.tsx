import { useMemo } from 'react'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'
import { formatTokens } from './usage-formatters'

export type UsageCostBarPoint = {
  day: string
  tokens: number
}

export type UsageCostEstimateBarStripProps = {
  leftTitle: string
  leftValue: string
  leftSubtitle: string
  rightTitle: string
  rightValue: string
  rightSubtitle: string
  points: readonly UsageCostBarPoint[]
  intlLocale: string
  barCount?: number
}

function formatIsoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function buildPaddedDailyPoints(
  points: readonly UsageCostBarPoint[],
  count: number
): UsageCostBarPoint[] {
  const byDay = new Map(points.map((point) => [point.day, point.tokens]))
  const lastPoint = points.at(-1)
  const anchor = lastPoint ? new Date(`${lastPoint.day}T12:00:00`) : new Date()
  const safeAnchor = Number.isNaN(anchor.getTime()) ? new Date() : anchor
  safeAnchor.setHours(12, 0, 0, 0)

  const result: UsageCostBarPoint[] = []
  for (let offset = count - 1; offset >= 0; offset--) {
    const current = new Date(safeAnchor)
    current.setDate(safeAnchor.getDate() - offset)
    const day = formatIsoDay(current)
    result.push({ day, tokens: byDay.get(day) ?? 0 })
  }
  return result
}

function resolveBarClassName(ratio: number): string {
  if (ratio <= 0) {
    return 'bg-muted/70'
  }
  if (ratio >= 0.8) {
    return 'bg-chart-1'
  }
  if (ratio >= 0.55) {
    return 'bg-chart-2'
  }
  if (ratio >= 0.28) {
    return 'bg-chart-3'
  }
  return 'bg-chart-4'
}

export function UsageCostEstimateBarStrip({
  leftTitle,
  leftValue,
  leftSubtitle,
  rightTitle,
  rightValue,
  rightSubtitle,
  points,
  intlLocale,
  barCount = 30
}: UsageCostEstimateBarStripProps): React.JSX.Element {
  const bars = useMemo(() => buildPaddedDailyPoints(points, barCount), [points, barCount])
  const maxTokens = useMemo(() => bars.reduce((max, item) => Math.max(max, item.tokens), 0), [bars])

  return (
    <section className="grid w-full gap-5 border-t border-border/60 pt-5 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-end lg:gap-8">
      <div className="min-w-28 shrink-0 space-y-0.5">
        <p className="text-xs font-medium text-foreground">{leftTitle}</p>
        <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
          {leftValue}
        </p>
        <p className="text-xs text-muted-foreground">{leftSubtitle}</p>
      </div>

      <TooltipProvider>
        <div
          className="flex h-20 w-full flex-1 items-end gap-1 px-1 sm:gap-1.5 lg:h-24 lg:gap-2"
          aria-label={leftTitle}
        >
          {bars.map((bar) => {
            const ratio = maxTokens > 0 ? bar.tokens / maxTokens : 0
            const heightPct = ratio > 0 ? Math.max(10, Math.round(ratio * 100)) : 5
            return (
              <Tooltip key={bar.day}>
                <TooltipTrigger asChild>
                  <div className="flex h-full min-w-0 flex-1 items-end">
                    <div
                      className={cn(
                        'w-full rounded-t-[3px] transition-opacity hover:opacity-85',
                        resolveBarClassName(ratio)
                      )}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>
                  <span className="tabular-nums">
                    {bar.day} · {formatTokens(bar.tokens, intlLocale)}
                  </span>
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      </TooltipProvider>

      <div className="min-w-24 shrink-0 space-y-0.5 md:text-right">
        <p className="text-xs text-muted-foreground">{rightTitle}</p>
        <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
          {rightValue}
        </p>
        <p className="text-xs text-muted-foreground">{rightSubtitle}</p>
      </div>
    </section>
  )
}
