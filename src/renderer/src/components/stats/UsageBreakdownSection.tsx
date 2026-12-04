import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { formatCost, formatTokens } from './usage-formatters'

export type UsageBreakdownRow = {
  key: string
  label: string
  tokens: number
  sessions: number
  eventsOrTurns: number
  hasInferredPricing?: boolean
  estimatedCostUsd?: number | null
}

type UsageBreakdownSectionProps = {
  title: string
  topLabel: string
  topValue: string | null | undefined
  rows: UsageBreakdownRow[]
  eventsOrTurns: 'events' | 'turns'
}

function sessionCountLabel(count: number, t: Translate): string {
  return t('stats.usageBreakdown.sessions', '{{count}} sessions', {
    count,
    defaultValue_one: '{{count}} session'
  })
}

function activityCountLabel(count: number, unit: 'events' | 'turns', t: Translate): string {
  if (unit === 'turns') {
    return t('stats.usageBreakdown.turns', '{{count}} turns', {
      count,
      defaultValue_one: '{{count}} turn'
    })
  }
  return t('stats.usageBreakdown.events', '{{count}} events', {
    count,
    defaultValue_one: '{{count}} event'
  })
}

function usageRowCounts(row: UsageBreakdownRow, unit: 'events' | 'turns', t: Translate): string {
  return `${sessionCountLabel(row.sessions, t)} • ${activityCountLabel(row.eventsOrTurns, unit, t)}`
}

export function UsageBreakdownSection({
  title,
  topLabel,
  topValue,
  rows,
  eventsOrTurns
}: UsageBreakdownSectionProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const shownRows = rows.slice(0, 5)
  const maxTokens = shownRows.reduce((max, row) => Math.max(max, row.tokens), 0)

  return (
    <section className="mmp-bento-card rounded-2xl border border-border bg-card p-5">
      <div className="mb-4">
        <h4 className="text-sm font-semibold text-foreground">{title}</h4>
        <p className="text-xs text-muted-foreground">
          {topLabel}{' '}
          <span className="font-medium text-foreground/90">
            {topValue ?? t('auto.components.stats.UsageBreakdownSection.7765a4c3e1', 'n/a')}
          </span>
        </p>
      </div>
      <div className="space-y-3.5">
        {shownRows.map((row) => {
          const ratio = maxTokens > 0 ? Math.max(4, Math.round((row.tokens / maxTokens) * 100)) : 0
          return (
            <div key={row.key} className="space-y-1.5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate font-medium text-foreground">{row.label}</span>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">
                  {formatTokens(row.tokens, intlLocale)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-chart-2" style={{ width: `${ratio}%` }} />
              </div>
              <div className="text-xs tabular-nums text-muted-foreground">
                {usageRowCounts(row, eventsOrTurns, t)}
                {row.hasInferredPricing
                  ? ` ${t('auto.components.stats.UsageBreakdownSection.247c93ca92', '• inferred pricing')}`
                  : ''}
                {row.estimatedCostUsd !== null && row.estimatedCostUsd !== undefined
                  ? ` • ${formatCost(row.estimatedCostUsd)}`
                  : ''}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
