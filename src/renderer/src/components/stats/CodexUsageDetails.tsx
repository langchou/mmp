import { useMemo } from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import type {
  CodexUsageBreakdownRow,
  CodexUsageDailyPoint,
  CodexUsageSessionRow,
  CodexUsageSummary
} from '../../../../shared/agent-usage/analytics/codex-usage-types'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { CodexUsageDailyChart } from './CodexUsageDailyChart'
import { UsageBreakdownSection } from './UsageBreakdownSection'
import { UsageCostEstimateBarStrip } from './UsageCostEstimateBarStrip'
import { UsageHeroBentoSection } from './UsageHeroBentoSection'
import { UsageRecentSessionsTable } from './UsageRecentSessionsTable'
import { UsageTokenActivityMatrix } from './UsageTokenActivityMatrix'
import { formatCost, formatTokens } from './usage-formatters'
import {
  formatPlanTierName,
  formatResetCountdown,
  getUsageDashboardCopy,
  summarizeRecentDayTokens
} from './usage-dashboard-copy'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

type CodexUsageDetailsProps = {
  daily: CodexUsageDailyPoint[]
  modelBreakdown: CodexUsageBreakdownRow[]
  projectBreakdown: CodexUsageBreakdownRow[]
  recentSessions: CodexUsageSessionRow[]
  summary: CodexUsageSummary | null | undefined
  rateLimit?: ProviderRateLimits | null
}

export function CodexUsageDetails({
  daily,
  modelBreakdown,
  projectBreakdown,
  recentSessions,
  summary,
  rateLimit
}: CodexUsageDetailsProps): React.JSX.Element {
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

  const quotaWindow = rateLimit?.weekly ?? rateLimit?.session ?? null
  const remainingPct = quotaWindow
    ? Math.max(0, Math.min(100, Math.round(100 - quotaWindow.usedPercent)))
    : cacheRatePct
  const quotaTitle = rateLimit?.weekly
    ? copy.weeklyQuota
    : rateLimit?.session
      ? copy.sessionQuota
      : copy.cacheEfficiency
  const quotaCountdown = quotaWindow
    ? formatResetCountdown(quotaWindow.resetsAt, quotaWindow.resetDescription, intlLocale)
    : null

  const resetCredits = rateLimit?.rateLimitResetCredits ?? null
  const activeDaysCount = daily.filter((entry) => entry.totalTokens > 0).length
  const estimatedCost = summary?.estimatedCostUsd ?? null
  const costWindowTokens =
    summary?.range === 'all' || last30dTokens <= 0 ? totalTokens : last30dTokens
  const estimated1dCost =
    estimatedCost !== null && costWindowTokens > 0
      ? (estimatedCost * last1dTokens) / costWindowTokens
      : null

  return (
    <div className="space-y-6">
      <UsageHeroBentoSection
        icon={<AgentIcon agent="codex" size={16} />}
        heading="Codex"
        quotaTitle={quotaTitle}
        quotaCountdown={quotaCountdown}
        heroPercent={remainingPct}
        heroPrimaryText={remainingPct !== null ? `${remainingPct}%` : '—'}
        heroPrimaryUnit={quotaWindow ? copy.remaining : copy.cached}
        heroSecondaryText={
          quotaWindow
            ? `${copy.usedPrefix} ${Math.round(quotaWindow.usedPercent)}%`
            : remainingPct !== null
              ? `${copy.uncachedPrefix} ${100 - remainingPct}%`
              : ''
        }
        triplets={[
          { label: copy.recent1dTokens, value: formatTokens(last1dTokens, intlLocale) },
          { label: copy.recent30dTokens, value: formatTokens(last30dTokens, intlLocale) },
          { label: copy.allTimeTokens, value: formatTokens(totalTokens, intlLocale) }
        ]}
        accountLabel={copy.account}
        accountTitle={formatPlanTierName(rateLimit, summary?.topModel ?? 'Codex CLI')}
        accountMiddleLabel={resetCredits ? copy.credits : copy.sessionsCount}
        accountMiddleValue={
          resetCredits
            ? resetCredits.availableCount.toLocaleString(intlLocale)
            : (summary?.sessions ?? 0).toLocaleString(intlLocale)
        }
        accountBottomLabel={resetCredits ? copy.quotaResets : copy.activeDays}
        accountBottomValue={
          resetCredits
            ? `${resetCredits.totalEarnedCount ?? resetCredits.availableCount}${copy.resetTimesSuffix}`
            : activeDaysCount.toLocaleString(intlLocale)
        }
        emblemIcon={<AgentIcon agent="codex" size={18} />}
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

      <CodexUsageDailyChart daily={daily} reasoningIncludedInOutput />

      <div className="grid gap-4 lg:grid-cols-2">
        <UsageBreakdownSection
          title={t('auto.components.stats.CodexUsagePane.5a0d1d69cd', 'By model')}
          topLabel={t('auto.components.stats.CodexUsagePane.95d2d89285', 'Top model:')}
          topValue={summary?.topModel}
          rows={modelBreakdown.map((row) => ({
            key: row.key,
            label: row.label,
            tokens: row.totalTokens,
            sessions: row.sessions,
            eventsOrTurns: row.events,
            hasInferredPricing: row.hasInferredPricing
          }))}
          eventsOrTurns="events"
        />
        <UsageBreakdownSection
          title={t('auto.components.stats.CodexUsagePane.b98718aaab', 'By project')}
          topLabel={t('auto.components.stats.CodexUsagePane.829ee743f2', 'Top project:')}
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
        title={t('auto.components.stats.CodexUsagePane.0cb0983c07', 'Recent sessions')}
        description={t(
          'auto.components.stats.CodexUsagePane.0bd8655475',
          'Most recent local Codex sessions in this scope.'
        )}
        headings={[
          t('auto.components.stats.CodexUsagePane.0c36b100be', 'Last active'),
          t('auto.components.stats.CodexUsagePane.1a65900aea', 'Project'),
          t('auto.components.stats.CodexUsagePane.c2478bcc3c', 'Model'),
          t('auto.components.stats.CodexUsagePane.bd0822ca47', 'Events'),
          t('auto.components.stats.CodexUsagePane.3acc582214', 'Input'),
          t('auto.components.stats.CodexUsagePane.bbd20344b8', 'Output'),
          t('auto.components.stats.CodexUsagePane.e0b988599d', 'Total')
        ]}
        unknownModel={t('auto.components.stats.CodexUsagePane.bf6cf2d4dd', 'Unknown')}
        rows={recentSessions}
        getActivity={(row) => row.events}
        getTrailingTokens={(row) => row.totalTokens}
        getModelSuffix={(row) => (row.hasInferredPricing ? ' *' : '')}
      />
    </div>
  )
}
