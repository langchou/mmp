import { useMemo } from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import type {
  OpenCodeUsageBreakdownRow,
  OpenCodeUsageDailyPoint,
  OpenCodeUsageSessionRow,
  OpenCodeUsageSummary
} from '../../../../shared/agent-usage/analytics/opencode-usage-types'
import { CodexUsageDailyChart } from './CodexUsageDailyChart'
import { UsageBreakdownSection } from './UsageBreakdownSection'
import { UsageCostEstimateBarStrip } from './UsageCostEstimateBarStrip'
import { UsageHeroBentoSection } from './UsageHeroBentoSection'
import { UsageRecentSessionsTable } from './UsageRecentSessionsTable'
import { UsageTokenActivityMatrix } from './UsageTokenActivityMatrix'
import { formatCost, formatTokens } from './usage-formatters'
import { getUsageDashboardCopy, summarizeRecentDayTokens } from './usage-dashboard-copy'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

type OpenCodeUsageDetailsProps = {
  daily: OpenCodeUsageDailyPoint[]
  modelBreakdown: OpenCodeUsageBreakdownRow[]
  projectBreakdown: OpenCodeUsageBreakdownRow[]
  recentSessions: OpenCodeUsageSessionRow[]
  summary: OpenCodeUsageSummary | null | undefined
}

export function OpenCodeUsageDetails({
  daily,
  modelBreakdown,
  projectBreakdown,
  recentSessions,
  summary
}: OpenCodeUsageDetailsProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const copy = getUsageDashboardCopy(intlLocale)

  const { last1dTokens, last30dTokens } = useMemo(
    () => summarizeRecentDayTokens(daily, (entry) => entry.totalTokens),
    [daily]
  )
  const dailyPoints = useMemo(
    () => daily.map((entry) => ({ day: entry.day, tokens: entry.totalTokens })),
    [daily]
  )

  const totalTokens = summary?.totalTokens ?? 0
  const inputTokens = summary?.inputTokens ?? 0
  const cachedTokens = summary?.cachedInputTokens ?? 0
  const cacheRatePct = inputTokens > 0 ? Math.round((cachedTokens / inputTokens) * 100) : null
  const activeDaysCount = daily.filter((entry) => entry.totalTokens > 0).length
  const estimatedCost = summary?.estimatedCostUsd ?? null
  const estimated1dCost =
    estimatedCost !== null && totalTokens > 0 ? (estimatedCost * last1dTokens) / totalTokens : null

  return (
    <div className="space-y-6">
      <UsageHeroBentoSection
        icon={<AgentIcon agent="opencode" size={16} />}
        heading="OpenCode"
        quotaTitle={copy.cacheEfficiency}
        heroPercent={cacheRatePct}
        heroPrimaryText={cacheRatePct !== null ? `${cacheRatePct}%` : '—'}
        heroPrimaryUnit={copy.cached}
        heroSecondaryText={
          cacheRatePct !== null ? `${copy.uncachedPrefix} ${100 - cacheRatePct}%` : ''
        }
        triplets={[
          { label: copy.recent1dTokens, value: formatTokens(last1dTokens, intlLocale) },
          { label: copy.recent30dTokens, value: formatTokens(last30dTokens, intlLocale) },
          { label: copy.allTimeTokens, value: formatTokens(totalTokens, intlLocale) }
        ]}
        accountLabel={copy.account}
        accountTitle={summary?.topModel ?? 'OpenCode CLI'}
        accountMiddleLabel={copy.sessionsCount}
        accountMiddleValue={(summary?.sessions ?? 0).toLocaleString(intlLocale)}
        accountBottomLabel={copy.activeDays}
        accountBottomValue={activeDaysCount.toLocaleString(intlLocale)}
        emblemIcon={<AgentIcon agent="opencode" size={18} />}
      />

      <UsageCostEstimateBarStrip
        leftTitle={copy.estimatedCost}
        leftValue={formatCost(estimatedCost)}
        leftSubtitle={copy.last30Days}
        rightTitle={copy.last1Day}
        rightValue={formatCost(estimated1dCost)}
        rightSubtitle={copy.estimatedValue}
        points={dailyPoints}
        intlLocale={intlLocale}
      />

      <UsageTokenActivityMatrix points={dailyPoints} intlLocale={intlLocale} />

      <CodexUsageDailyChart daily={daily} />

      <div className="grid gap-4 lg:grid-cols-2">
        <UsageBreakdownSection
          title={t('auto.components.stats.OpenCodeUsagePane.040c044d39', 'By model')}
          topLabel={t('auto.components.stats.OpenCodeUsagePane.a15206a63a', 'Top model:')}
          topValue={summary?.topModel}
          rows={modelBreakdown.map((row) => ({
            key: row.key,
            label: row.label,
            tokens: row.totalTokens,
            sessions: row.sessions,
            eventsOrTurns: row.events,
            estimatedCostUsd: row.estimatedCostUsd
          }))}
          eventsOrTurns="events"
        />
        <UsageBreakdownSection
          title={t('auto.components.stats.OpenCodeUsagePane.0f0a1684bb', 'By project')}
          topLabel={t('auto.components.stats.OpenCodeUsagePane.048ffe4d65', 'Top project:')}
          topValue={summary?.topProject}
          rows={projectBreakdown.map((row) => ({
            key: row.key,
            label: row.label,
            tokens: row.totalTokens,
            sessions: row.sessions,
            eventsOrTurns: row.events
          }))}
          eventsOrTurns="events"
        />
      </div>

      <UsageRecentSessionsTable
        title={t('auto.components.stats.OpenCodeUsagePane.4799177b1c', 'Recent sessions')}
        description={t(
          'auto.components.stats.OpenCodeUsagePane.81817a641a',
          'Most recent local OpenCode sessions in this scope.'
        )}
        headings={[
          t('auto.components.stats.OpenCodeUsagePane.d97bdf6e27', 'Last active'),
          t('auto.components.stats.OpenCodeUsagePane.a4738de041', 'Project'),
          t('auto.components.stats.OpenCodeUsagePane.08c78441b7', 'Model'),
          t('auto.components.stats.OpenCodeUsagePane.d416f5cf92', 'Events'),
          t('auto.components.stats.OpenCodeUsagePane.0f2f266c9d', 'Input'),
          t('auto.components.stats.OpenCodeUsagePane.dfc4513657', 'Output'),
          t('auto.components.stats.OpenCodeUsagePane.349f7c3f5c', 'Total')
        ]}
        unknownModel={t('auto.components.stats.OpenCodeUsagePane.362231082f', 'Unknown')}
        rows={recentSessions}
        getActivity={(row) => row.events}
        getTrailingTokens={(row) => row.totalTokens}
      />
    </div>
  )
}
