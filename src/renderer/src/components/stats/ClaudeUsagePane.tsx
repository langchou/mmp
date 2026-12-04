import {
  Activity,
  Coins,
  DatabaseZap,
  FolderKanban,
  Gauge,
  Sparkles,
  Waypoints
} from 'lucide-react'
import type {
  ClaudeUsageRange,
  ClaudeUsageScope
} from '../../../../shared/agent-usage/analytics/claude-usage-types'
import { useAppStore } from '../../store'
import { useUsageObservation } from '../../store/slices/usage/use-usage-observation'
import { ClaudeUsageDetails } from './ClaudeUsageDetails'
import { ClaudeUsageLoadingState } from './ClaudeUsageLoadingState'
import { ShareUsageButton } from './ShareUsageButton'
import { StatCard } from './StatCard'
import { UsageFilterRadioGroup, UsageTrackingPaneShell } from './UsageTrackingPaneShell'
import { UsageDashboardFooter } from './UsageTokenActivityMatrix'
import { usageFailureMessage } from './usage-failure-message'
import { formatCost, formatTokens, formatUpdatedAt } from './usage-formatters'
import { formatResetCountdown, getUsageDashboardCopy } from './usage-dashboard-copy'
import { unpricedCostLabel } from './unpriced-cost-label'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'

const RANGE_OPTIONS: readonly ClaudeUsageRange[] = ['7d', '30d', '90d', 'all']

function resolveScopeOptions(t: Translate): { value: ClaudeUsageScope; label: string }[] {
  return [
    {
      value: 'orca',
      label: t('auto.components.stats.ClaudeUsagePane.4f8368c272', 'Orca worktrees only')
    },
    {
      value: 'all',
      label: t('auto.components.stats.ClaudeUsagePane.5ce4842c2c', 'All local Claude usage')
    }
  ]
}

function resolveRangeLabel(range: ClaudeUsageRange, t: Translate): string {
  switch (range) {
    case '7d':
      return t('auto.components.stats.ClaudeUsagePane.rangeLast7Days', 'Last 7 days')
    case '30d':
      return t('auto.components.stats.ClaudeUsagePane.rangeLast30Days', 'Last 30 days')
    case '90d':
      return t('auto.components.stats.ClaudeUsagePane.rangeLast90Days', 'Last 90 days')
    case 'all':
      return t('auto.components.stats.ClaudeUsagePane.rangeAllTime', 'All time')
  }
}

export function ClaudeUsagePane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const copy = getUsageDashboardCopy(intlLocale)
  const scanState = useAppStore((s) => s.claudeUsageScanState)
  const failure = useAppStore((s) => s.claudeUsageFailure)
  const failureMessage = usageFailureMessage(failure, t)
  const summary = useAppStore((s) => s.claudeUsageSummary)
  const daily = useAppStore((s) => s.claudeUsageDaily)
  const modelBreakdown = useAppStore((s) => s.claudeUsageModelBreakdown)
  const projectBreakdown = useAppStore((s) => s.claudeUsageProjectBreakdown)
  const recentSessions = useAppStore((s) => s.claudeUsageRecentSessions)
  const scope = useAppStore((s) => s.claudeUsageScope)
  const range = useAppStore((s) => s.claudeUsageRange)
  const claudeRateLimit = useAppStore((s) => s.rateLimits.claude)
  const observeClaudeUsage = useAppStore((s) => s.observeClaudeUsage)
  const setClaudeUsageEnabled = useAppStore((s) => s.setClaudeUsageEnabled)
  const refreshClaudeUsage = useAppStore((s) => s.refreshClaudeUsage)
  const setClaudeUsageScope = useAppStore((s) => s.setClaudeUsageScope)
  const setClaudeUsageRange = useAppStore((s) => s.setClaudeUsageRange)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)

  useUsageObservation(observeClaudeUsage)

  const handleSetEnabled = (enabled: boolean): void => {
    recordFeatureInteraction('usage-tracking')
    void setClaudeUsageEnabled(enabled)
  }

  const title = t('auto.components.stats.ClaudeUsagePane.6afacbee37', 'Claude Usage Tracking')
  const enableLabel = t(
    'auto.components.stats.ClaudeUsagePane.424cd50412',
    'Enable Claude usage analytics'
  )

  if (!scanState?.enabled) {
    return (
      <UsageTrackingPaneShell
        enabled={false}
        failure={failureMessage}
        stateKnown={scanState !== null}
        retry={{ label: t('usage.failure.retry', 'Refresh'), onRefresh: refreshClaudeUsage }}
        title={title}
        disabledDescription={t(
          'auto.components.stats.ClaudeUsagePane.0cb1a36d7d',
          'Reads local Claude usage logs to show token, model, and session stats.'
        )}
        enableLabel={enableLabel}
        onEnabledChange={handleSetEnabled}
      />
    )
  }

  if (
    !failureMessage &&
    !summary &&
    (scanState.isScanning || scanState.lastScanCompletedAt === null)
  ) {
    return <ClaudeUsageLoadingState />
  }

  const scopeOptions = resolveScopeOptions(t)
  const hasAnyData = summary?.hasAnyClaudeData ?? scanState.hasAnyClaudeData
  const weeklyWindow = claudeRateLimit?.weekly ?? null
  const remainingWeeklyPct = weeklyWindow
    ? Math.max(0, Math.min(100, Math.round(100 - weeklyWindow.usedPercent)))
    : null
  const shortReset = weeklyWindow
    ? formatResetCountdown(weeklyWindow.resetsAt, weeklyWindow.resetDescription, intlLocale, true)
    : null
  const statusCapsuleText =
    remainingWeeklyPct !== null
      ? `${copy.weeklyCapsulePrefix} ${remainingWeeklyPct}%${shortReset ? ` ${shortReset}` : ''}`
      : null

  return (
    <UsageTrackingPaneShell
      enabled
      failure={failureMessage}
      title={title}
      status={
        <>
          {formatUpdatedAt(scanState.lastScanCompletedAt, t, intlLocale)}
          {scanState.lastScanError
            ? t(
                'auto.components.stats.ClaudeUsagePane.2d41fd45c6',
                ' • Last scan error: {{value0}}',
                { value0: scanState.lastScanError }
              )
            : ''}
        </>
      }
      isRefreshing={scanState.isScanning}
      hasData={hasAnyData}
      enableLabel={enableLabel}
      optionsLabel={t('auto.components.stats.ClaudeUsagePane.e9bf9fce0e', 'Claude usage options')}
      filtersLabel={t('auto.components.stats.ClaudeUsagePane.dd29209b21', 'Filters')}
      refreshAriaLabel={t(
        'auto.components.stats.ClaudeUsagePane.c5b9b344d0',
        'Refresh Claude usage'
      )}
      refreshLabel={t('auto.components.stats.ClaudeUsagePane.8d18bbb771', 'Refresh')}
      filterSections={[
        <UsageFilterRadioGroup
          key="scope"
          label={t('auto.components.stats.ClaudeUsagePane.f61cffb9c8', 'Scope')}
          value={scope}
          options={scopeOptions}
          onValueChange={(value) => void setClaudeUsageScope(value)}
        />,
        <UsageFilterRadioGroup
          key="range"
          label={t('auto.components.stats.ClaudeUsagePane.505be9aac4', 'Range')}
          value={range}
          options={RANGE_OPTIONS.map((value) => ({ value, label: resolveRangeLabel(value, t) }))}
          onValueChange={(value) => void setClaudeUsageRange(value)}
        />
      ]}
      selectionSummary={
        <>
          {scopeOptions.find((option) => option.value === scope)?.label} •{' '}
          {resolveRangeLabel(range, t)}
        </>
      }
      emptyMessage={t(
        'auto.components.stats.ClaudeUsagePane.7dde9331fd',
        'No local Claude usage found yet for this scope.'
      )}
      onEnabledChange={handleSetEnabled}
      onRefresh={() => void refreshClaudeUsage()}
      headerAction={
        summary && daily.length > 0 ? (
          <ShareUsageButton provider="claude" summary={summary} daily={daily} range={range} />
        ) : undefined
      }
    >
      <>
        <ClaudeUsageDetails
          daily={daily}
          modelBreakdown={modelBreakdown}
          projectBreakdown={projectBreakdown}
          recentSessions={recentSessions}
          summary={summary}
          rateLimit={claudeRateLimit}
        />

        <div className="grid gap-3 border-t border-border/60 pt-5 @md:grid-cols-2 @4xl:grid-cols-4">
          <StatCard
            label={t('auto.components.stats.ClaudeUsagePane.ea71fae8fc', 'Input tokens')}
            value={formatTokens(summary?.inputTokens ?? 0, intlLocale)}
            icon={<Sparkles className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.ClaudeUsagePane.2b8a2f14aa', 'Output tokens')}
            value={formatTokens(summary?.outputTokens ?? 0, intlLocale)}
            icon={<Activity className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.ClaudeUsagePane.268cf0af51', 'Cache read')}
            value={formatTokens(summary?.cacheReadTokens ?? 0, intlLocale)}
            icon={<DatabaseZap className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.ClaudeUsagePane.b786fb4a70', 'Cache write')}
            value={formatTokens(summary?.cacheWriteTokens ?? 0, intlLocale)}
            icon={<Waypoints className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.ClaudeUsagePane.1634c4f404', 'Cache reuse rate')}
            value={
              summary?.cacheReuseRate !== null && summary?.cacheReuseRate !== undefined
                ? `${Math.round(summary.cacheReuseRate * 100)}%`
                : 'n/a'
            }
            icon={<Gauge className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.ClaudeUsagePane.8cc23be4a3', 'Zero-cache-read turns')}
            value={
              summary && summary.turns > 0
                ? `${Math.round((summary.zeroCacheReadTurns / summary.turns) * 100)}%`
                : 'n/a'
            }
            icon={<DatabaseZap className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.ClaudeUsagePane.0f3e696ca9', 'Sessions / Turns')}
            value={`${(summary?.sessions ?? 0).toLocaleString(intlLocale)} / ${(summary?.turns ?? 0).toLocaleString(intlLocale)}`}
            icon={<FolderKanban className="size-4" />}
          />
          <StatCard
            label={unpricedCostLabel(
              t('auto.components.stats.ClaudeUsagePane.b26d4ddb58', 'Est. API-equivalent cost'),
              summary,
              t
            )}
            value={formatCost(summary?.estimatedCostUsd ?? null)}
            icon={<Coins className="size-4" />}
          />
        </div>

        <p className="px-1 text-xs text-muted-foreground">
          {t(
            'auto.components.stats.ClaudeUsagePane.51ae85fa00',
            'Cache reuse rate is calculated as cache read tokens / (input tokens + cache read tokens).'
          )}
        </p>

        <UsageDashboardFooter
          updatedAt={scanState.lastScanCompletedAt}
          intlLocale={intlLocale}
          isRefreshing={scanState.isScanning}
          refreshAriaLabel={t(
            'auto.components.stats.ClaudeUsagePane.c5b9b344d0',
            'Refresh Claude usage'
          )}
          onRefresh={() => void refreshClaudeUsage()}
          statusCapsuleText={statusCapsuleText}
        />
      </>
    </UsageTrackingPaneShell>
  )
}
