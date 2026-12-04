import { useMemo } from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import type {
  ClaudeUsageBreakdownRow,
  ClaudeUsageDailyPoint,
  ClaudeUsageSessionRow,
  ClaudeUsageSummary
} from '../../../../shared/agent-usage/analytics/claude-usage-types'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ClaudeUsageDailyChart } from './ClaudeUsageDailyChart'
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

type ClaudeUsageDetailsProps = {
  daily: ClaudeUsageDailyPoint[]
  modelBreakdown: ClaudeUsageBreakdownRow[]
  projectBreakdown: ClaudeUsageBreakdownRow[]
  recentSessions: ClaudeUsageSessionRow[]
  summary: ClaudeUsageSummary | null | undefined
  rateLimit?: ProviderRateLimits | null
}

function claudeDayTokens(entry: ClaudeUsageDailyPoint): number {
  return entry.inputTokens + entry.outputTokens + entry.cacheReadTokens + entry.cacheWriteTokens
}

export function ClaudeUsageDetails({
  daily,
  modelBreakdown,
  projectBreakdown,
  recentSessions,
  summary,
  rateLimit
}: ClaudeUsageDetailsProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const copy = getUsageDashboardCopy(intlLocale)

  const { last1dTokens, last30dTokens } = useMemo(
    () => summarizeRecentDayTokens(daily, claudeDayTokens),
    [daily]
  )
  const dailyPoints = useMemo(
    () => daily.map((entry) => ({ day: entry.day, tokens: claudeDayTokens(entry) })),
    [daily]
  )

  const totalTokens = summary
    ? summary.inputTokens +
      summary.outputTokens +
      summary.cacheReadTokens +
      summary.cacheWriteTokens
    : 0
  const cacheReusePct =
    summary?.cacheReuseRate !== null && summary?.cacheReuseRate !== undefined
      ? Math.round(summary.cacheReuseRate * 100)
      : null

  const quotaWindow = rateLimit?.weekly ?? rateLimit?.session ?? null
  const remainingPct = quotaWindow
    ? Math.max(0, Math.min(100, Math.round(100 - quotaWindow.usedPercent)))
    : cacheReusePct
  const quotaTitle = rateLimit?.weekly
    ? copy.weeklyQuota
    : rateLimit?.session
      ? copy.sessionQuota
      : copy.cacheEfficiency
  const quotaCountdown = quotaWindow
    ? formatResetCountdown(quotaWindow.resetsAt, quotaWindow.resetDescription, intlLocale)
    : null

  const activeDaysCount = daily.filter((entry) => claudeDayTokens(entry) > 0).length
  const estimatedCost = summary?.estimatedCostUsd ?? null
  const estimated1dCost =
    estimatedCost !== null && totalTokens > 0 ? (estimatedCost * last1dTokens) / totalTokens : null

  return (
    <div className="space-y-6">
      <UsageHeroBentoSection
        icon={<AgentIcon agent="claude" size={16} />}
        heading="Claude"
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
        accountTitle={formatPlanTierName(rateLimit, summary?.topModel ?? 'Claude Code')}
        accountMiddleLabel={copy.sessionsCount}
        accountMiddleValue={(summary?.sessions ?? 0).toLocaleString(intlLocale)}
        accountBottomLabel={copy.activeDays}
        accountBottomValue={activeDaysCount.toLocaleString(intlLocale)}
        emblemIcon={<AgentIcon agent="claude" size={18} />}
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

      <ClaudeUsageDailyChart daily={daily} />

      <div className="grid gap-4 xl:grid-cols-2">
        <UsageBreakdownSection
          title={t('auto.components.stats.ClaudeUsagePane.0f394c24e3', 'By model')}
          topLabel={t('auto.components.stats.ClaudeUsagePane.c3fdbc5474', 'Top model:')}
          topValue={summary?.topModel}
          rows={modelBreakdown.map((row) => ({
            key: row.key,
            label: row.label,
            tokens: row.inputTokens + row.outputTokens,
            sessions: row.sessions,
            eventsOrTurns: row.turns
          }))}
          eventsOrTurns="turns"
        />
        <UsageBreakdownSection
          title={t('auto.components.stats.ClaudeUsagePane.7dc9e5613b', 'By project')}
          topLabel={t('auto.components.stats.ClaudeUsagePane.f97435845c', 'Top project:')}
          topValue={summary?.topProject}
          rows={projectBreakdown.map((row) => ({
            key: row.key,
            label: row.label,
            tokens: row.inputTokens + row.outputTokens,
            sessions: row.sessions,
            eventsOrTurns: row.turns
          }))}
          eventsOrTurns="turns"
        />
      </div>

      <UsageRecentSessionsTable
        title={t('auto.components.stats.ClaudeUsagePane.7e76c84153', 'Recent sessions')}
        description={
          <>
            {t('auto.components.stats.ClaudeUsagePane.abfc4a4943', 'Cache reuse rate:')}{' '}
            {cacheReusePct !== null
              ? `${cacheReusePct}%`
              : t('auto.components.stats.ClaudeUsagePane.7765a4c3e1', 'n/a')}
          </>
        }
        headings={[
          t('auto.components.stats.ClaudeUsagePane.01476891c7', 'Last active'),
          t('auto.components.stats.ClaudeUsagePane.c17bed0416', 'Project'),
          t('auto.components.stats.ClaudeUsagePane.1afc25eb06', 'Model'),
          t('auto.components.stats.ClaudeUsagePane.0f03975d59', 'Turns'),
          t('auto.components.stats.ClaudeUsagePane.faf3444859', 'Input'),
          t('auto.components.stats.ClaudeUsagePane.a8b7487ff7', 'Output'),
          t('auto.components.stats.ClaudeUsagePane.21ea00bfa8', 'Cache')
        ]}
        unknownModel={t('auto.components.stats.ClaudeUsagePane.cfe2282ffa', 'Unknown')}
        rows={recentSessions}
        getActivity={(row) => row.turns}
        getTrailingTokens={(row) => row.cacheReadTokens + row.cacheWriteTokens}
      />
    </div>
  )
}
