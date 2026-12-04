import { useMemo, useState, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'
import { formatTokens } from './usage-formatters'
import { formatClockTimestamp, getUsageDashboardCopy } from './usage-dashboard-copy'

type ActivityAggregationMode = 'daily' | 'weekly' | 'cumulative'

type MatrixDayInput = {
  day: string
  tokens: number
}

type MatrixCell = {
  day: string
  rawTokens: number
  displayValue: number
  level: 0 | 1 | 2 | 3 | 4 | 5
}

const WEEKS_TO_SHOW = 28
const DAYS_PER_WEEK = 7
const TOTAL_CELLS = WEEKS_TO_SHOW * DAYS_PER_WEEK

const CELL_LEVEL_CLASS: Record<MatrixCell['level'], string> = {
  0: 'bg-muted/55',
  1: 'bg-chart-5',
  2: 'bg-chart-4',
  3: 'bg-chart-3',
  4: 'bg-chart-2',
  5: 'bg-chart-1'
}

function formatLocalIsoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function computeLevel(value: number, maxValue: number): MatrixCell['level'] {
  if (value <= 0 || maxValue <= 0) {
    return 0
  }
  const ratio = value / maxValue
  if (ratio >= 0.92) {
    return 5
  }
  if (ratio >= 0.68) {
    return 4
  }
  if (ratio >= 0.44) {
    return 3
  }
  if (ratio >= 0.2) {
    return 2
  }
  return 1
}

function buildMatrixColumns(
  points: readonly MatrixDayInput[],
  mode: ActivityAggregationMode,
  intlLocale: string
): { columns: MatrixCell[][]; monthLabels: { colIndex: number; label: string }[] } {
  const byDay = new Map(points.map((point) => [point.day, point.tokens]))
  const end = new Date()
  end.setHours(12, 0, 0, 0)

  const rawDays: { date: Date; day: string; tokens: number }[] = []
  for (let offset = TOTAL_CELLS - 1; offset >= 0; offset--) {
    const current = new Date(end)
    current.setDate(end.getDate() - offset)
    const day = formatLocalIsoDay(current)
    rawDays.push({ date: current, day, tokens: byDay.get(day) ?? 0 })
  }

  let runningTotal = 0
  const transformed = rawDays.map((item, index) => {
    runningTotal += item.tokens
    if (mode === 'cumulative') {
      return { ...item, displayValue: item.tokens > 0 || runningTotal > 0 ? runningTotal : 0 }
    }
    if (mode === 'weekly') {
      const start = Math.max(0, index - 6)
      let weekSum = 0
      for (let i = start; i <= index; i++) {
        weekSum += rawDays[i].tokens
      }
      return { ...item, displayValue: weekSum }
    }
    return { ...item, displayValue: item.tokens }
  })

  const maxValue = transformed.reduce((max, item) => Math.max(max, item.displayValue), 0)
  const columns: MatrixCell[][] = []
  const monthLabels: { colIndex: number; label: string }[] = []
  let previousMonth = -1

  for (let col = 0; col < WEEKS_TO_SHOW; col++) {
    const slice = transformed.slice(col * DAYS_PER_WEEK, (col + 1) * DAYS_PER_WEEK)
    columns.push(
      slice.map((item) => ({
        day: item.day,
        rawTokens: item.tokens,
        displayValue: item.displayValue,
        level: computeLevel(item.displayValue, maxValue)
      }))
    )
    const firstDayOfWeek = slice[0]
    if (firstDayOfWeek) {
      const month = firstDayOfWeek.date.getMonth()
      if (month !== previousMonth) {
        previousMonth = month
        const prev = monthLabels.at(-1)
        if (!prev || col - prev.colIndex >= 2) {
          monthLabels.push({
            colIndex: col,
            label: firstDayOfWeek.date.toLocaleDateString(intlLocale, { month: 'short' })
          })
        }
      }
    }
  }

  return { columns, monthLabels }
}

export function UsageTokenActivityMatrix({
  points,
  intlLocale
}: {
  points: readonly MatrixDayInput[]
  intlLocale: string
}): React.JSX.Element {
  const copy = getUsageDashboardCopy(intlLocale)
  const [mode, setMode] = useState<ActivityAggregationMode>('daily')
  const { columns, monthLabels } = useMemo(
    () => buildMatrixColumns(points, mode, intlLocale),
    [points, mode, intlLocale]
  )

  const modeOptions: readonly { id: ActivityAggregationMode; label: string }[] = [
    { id: 'daily', label: copy.modeDaily },
    { id: 'weekly', label: copy.modeWeekly },
    { id: 'cumulative', label: copy.modeCumulative }
  ]

  return (
    <section className="w-full space-y-3.5 border-t border-border/60 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-sm font-medium text-foreground">{copy.tokenActivity}</h4>
        <div className="flex items-center gap-1.5" role="group" aria-label={copy.tokenActivity}>
          {modeOptions.map((option) => {
            const active = mode === option.id
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                onClick={() => setMode(option.id)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'border-border bg-accent text-foreground shadow-xs'
                    : 'border-transparent bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'
                )}
              >
                {option.label}
              </button>
            )
          })}
        </div>
      </div>

      <TooltipProvider>
        <div className="w-full overflow-x-auto pb-1">
          <div className="w-full min-w-[28rem] space-y-2">
            <div className="grid w-full grid-cols-[repeat(28,minmax(0,1fr))] gap-1 sm:gap-1.5">
              {columns.map((column, colIdx) => (
                <div key={column[0]?.day ?? colIdx} className="flex flex-col gap-1 sm:gap-1.5">
                  {column.map((cell) => (
                    <Tooltip key={cell.day}>
                      <TooltipTrigger asChild>
                        <div
                          className={cn(
                            'aspect-square w-full rounded-[4px] transition-opacity hover:opacity-80',
                            CELL_LEVEL_CLASS[cell.level]
                          )}
                          aria-label={`${cell.day}: ${formatTokens(cell.rawTokens, intlLocale)}`}
                        />
                      </TooltipTrigger>
                      <TooltipContent side="top" sideOffset={5}>
                        <span className="tabular-nums">
                          {cell.day} · {formatTokens(cell.displayValue, intlLocale)}
                        </span>
                      </TooltipContent>
                    </Tooltip>
                  ))}
                </div>
              ))}
            </div>

            <div className="grid w-full grid-cols-[repeat(28,minmax(0,1fr))] gap-1 px-0.5 text-2xs text-muted-foreground sm:gap-1.5">
              {columns.map((column, colIdx) => {
                const match = monthLabels.find((item) => item.colIndex === colIdx)
                return (
                  <span
                    key={column[0]?.day ?? colIdx}
                    className="overflow-visible whitespace-nowrap"
                  >
                    {match ? match.label : ''}
                  </span>
                )
              })}
            </div>
          </div>
        </div>
      </TooltipProvider>
    </section>
  )
}

export function UsageDashboardFooter({
  updatedAt,
  intlLocale,
  isRefreshing,
  canRefresh = true,
  refreshAriaLabel,
  onRefresh,
  trailingActions,
  statusCapsuleText
}: {
  updatedAt: number | null
  intlLocale: string
  isRefreshing: boolean
  canRefresh?: boolean
  refreshAriaLabel: string
  onRefresh: () => void
  trailingActions?: ReactNode
  statusCapsuleText?: string | null
}): React.JSX.Element {
  return (
    <>
      <footer className="border-t border-border/60 pt-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs tabular-nums text-muted-foreground">
            {formatClockTimestamp(updatedAt, intlLocale)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={!canRefresh || isRefreshing}
              aria-label={refreshAriaLabel}
              className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-secondary/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45"
            >
              <RefreshCw className={cn('size-3.5', isRefreshing && 'animate-spin')} />
            </button>
            {trailingActions}
          </div>
        </div>
      </footer>

      {statusCapsuleText ? (
        <div className="pointer-events-none sticky bottom-3 z-10 flex justify-center pt-1">
          <div className="mmp-status-capsule pointer-events-auto inline-flex items-center gap-2.5 rounded-full border border-border bg-card/90 px-4 py-1.5 text-xs font-medium text-foreground shadow-xs">
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
            />
            <span className="tabular-nums">{statusCapsuleText}</span>
          </div>
        </div>
      ) : null}
    </>
  )
}
