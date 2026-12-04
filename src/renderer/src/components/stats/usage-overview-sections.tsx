import { cn } from '@/lib/class-names'
import { Badge } from '../ui/badge'
import { formatUsageTokens } from './usage-overview-model'
import type { UsageOverviewDailyPoint, UsageOverviewModel } from './usage-overview-types'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

export { ProviderUsageRow } from './UsageOverviewProvidersSection'

const INTENSITY_CLASS: Record<UsageOverviewDailyPoint['intensity'], string> = {
  0: 'bg-muted/55',
  1: 'bg-chart-5',
  2: 'bg-chart-4',
  3: 'bg-chart-3',
  4: 'bg-chart-1'
}

function formatDayLabel(day: string, intlLocale: string): string {
  const parsed = new Date(`${day}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) {
    return day
  }
  return parsed.toLocaleDateString(intlLocale, {
    month: 'short',
    day: 'numeric'
  })
}

export function TokenMixBar({ overview }: { overview: UsageOverviewModel }): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const segments = [
    {
      key: 'new-input',
      label: t('auto.components.stats.usage.overview.sections.9365b14a4e', 'New input'),
      value: overview.newInputTokens,
      className: 'bg-chart-1'
    },
    {
      key: 'output',
      label: t('auto.components.stats.usage.overview.sections.7f270458af', 'Output'),
      value: overview.outputTokens,
      className: 'bg-chart-2'
    },
    {
      key: 'cache',
      label: t('auto.components.stats.usage.overview.sections.0015facc1f', 'Cache'),
      value: overview.cacheTokens,
      className: 'bg-chart-4'
    }
  ]
  const mixTotal = segments.reduce((sum, segment) => sum + segment.value, 0)

  return (
    <section className="mmp-bento-card rounded-2xl border border-border bg-card p-5">
      <div className="mb-3.5 flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            {t('auto.components.stats.usage.overview.sections.4ff104da47', 'Token mix')}
          </h4>
          <p className="text-xs text-muted-foreground">
            {t(
              'auto.components.stats.usage.overview.sections.3bc4a01b24',
              'Combined input, output, and cache tokens across enabled providers.'
            )}
          </p>
        </div>
        {overview.reasoningTokens > 0 ? (
          <Badge variant="outline" className="shrink-0">
            {formatUsageTokens(overview.reasoningTokens, intlLocale)}{' '}
            {t('auto.components.stats.usage.overview.sections.e65084cb4b', 'reasoning')}
          </Badge>
        ) : null}
      </div>

      {mixTotal > 0 ? (
        <div
          className="flex h-2.5 overflow-hidden rounded-full bg-muted"
          aria-label={t(
            'auto.components.stats.usage.overview.sections.3a795542fa',
            'Combined token mix'
          )}
        >
          {segments.map((segment) =>
            segment.value > 0 ? (
              <div
                key={segment.key}
                className={segment.className}
                style={{ width: `${(segment.value / mixTotal) * 100}%` }}
                aria-label={t(
                  'auto.components.stats.usage.overview.sections.32330a6e66',
                  '{{value0}}: {{value1}} tokens',
                  {
                    value0: segment.label,
                    value1: segment.value.toLocaleString(intlLocale)
                  }
                )}
              />
            ) : null
          )}
        </div>
      ) : (
        <div className="h-2.5 rounded-full bg-muted/50" />
      )}

      <div className="mt-3.5 grid gap-3 text-xs text-muted-foreground sm:grid-cols-3">
        {segments.map((segment) => (
          <div key={segment.key} className="flex min-w-0 items-center gap-2">
            <span className={cn('size-2 shrink-0 rounded-full', segment.className)} />
            <span className="min-w-0 truncate tabular-nums">
              {segment.label}:{' '}
              <strong className="font-semibold text-foreground">
                {formatUsageTokens(segment.value, intlLocale)}
              </strong>
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

export function DailyIntensityGrid({
  days,
  bestDay
}: {
  days: UsageOverviewDailyPoint[]
  bestDay: UsageOverviewDailyPoint | null
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const levels: readonly UsageOverviewDailyPoint['intensity'][] = [0, 1, 2, 3, 4]
  return (
    <section className="mmp-bento-card rounded-2xl border border-border bg-card p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            {t('auto.components.stats.usage.overview.sections.69e2b50427', 'Daily intensity')}
          </h4>
          <p className="text-xs text-muted-foreground">
            {t(
              'auto.components.stats.usage.overview.sections.recentCombinedActivity',
              'Recent combined Claude, Codex, OpenCode, and Muse token activity.'
            )}
          </p>
        </div>
        {bestDay && bestDay.totalTokens > 0 ? (
          <Badge variant="outline" className="shrink-0">
            {t('auto.components.stats.usage.overview.sections.c424eb3f8e', 'Best:')}{' '}
            {formatDayLabel(bestDay.day, intlLocale)}
          </Badge>
        ) : null}
      </div>

      <div
        className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(21,minmax(0,1fr))]"
        aria-label={t(
          'auto.components.stats.usage.overview.sections.52d9221dc0',
          'Recent token activity heatmap'
        )}
      >
        {days.map((day) => (
          <div
            key={day.day}
            className={cn('aspect-square min-h-3 rounded-[3px]', INTENSITY_CLASS[day.intensity])}
            aria-label={t(
              'auto.components.stats.usage.overview.sections.32330a6e66',
              '{{value0}}: {{value1}} tokens',
              { value0: day.day, value1: day.totalTokens.toLocaleString(intlLocale) }
            )}
          />
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>{formatDayLabel(days[0]?.day ?? '', intlLocale)}</span>
        <div className="flex items-center gap-1" aria-hidden>
          {levels.map((intensity) => (
            <span
              key={intensity}
              className={cn('size-2 rounded-[2px]', INTENSITY_CLASS[intensity])}
            />
          ))}
        </div>
        <span>{formatDayLabel(days.at(-1)?.day ?? '', intlLocale)}</span>
      </div>
    </section>
  )
}
