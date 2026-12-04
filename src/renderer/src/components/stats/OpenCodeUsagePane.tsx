import { Activity, Brain, Coins, DatabaseZap, FolderKanban, Sparkles } from 'lucide-react'
import type {
  OpenCodeUsageRange,
  OpenCodeUsageScope
} from '../../../../shared/agent-usage/analytics/opencode-usage-types'
import { useAppStore } from '../../store'
import { useUsageObservation } from '../../store/slices/usage/use-usage-observation'
import { ClaudeUsageLoadingState } from './ClaudeUsageLoadingState'
import { OpenCodeUsageDetails } from './OpenCodeUsageDetails'
import { StatCard } from './StatCard'
import { UsageFilterRadioGroup, UsageTrackingPaneShell } from './UsageTrackingPaneShell'
import { UsageDashboardFooter } from './UsageTokenActivityMatrix'
import { usageFailureMessage } from './usage-failure-message'
import { formatCost, formatTokens, formatUpdatedAt } from './usage-formatters'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'

const RANGE_OPTIONS: readonly OpenCodeUsageRange[] = ['7d', '30d', '90d', 'all']

function resolveScopeOptions(t: Translate): { value: OpenCodeUsageScope; label: string }[] {
  return [
    {
      value: 'orca',
      label: t('auto.components.stats.OpenCodeUsagePane.e04c58327c', 'Orca worktrees only')
    },
    {
      value: 'all',
      label: t('auto.components.stats.OpenCodeUsagePane.144a6050e9', 'All local OpenCode usage')
    }
  ]
}

function resolveRangeLabel(range: OpenCodeUsageRange, t: Translate): string {
  switch (range) {
    case '7d':
      return t('auto.components.stats.OpenCodeUsagePane.rangeLast7Days', 'Last 7 days')
    case '30d':
      return t('auto.components.stats.OpenCodeUsagePane.rangeLast30Days', 'Last 30 days')
    case '90d':
      return t('auto.components.stats.OpenCodeUsagePane.rangeLast90Days', 'Last 90 days')
    case 'all':
      return t('auto.components.stats.OpenCodeUsagePane.rangeAllTime', 'All time')
  }
}

export function OpenCodeUsagePane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const scanState = useAppStore((s) => s.openCodeUsageScanState)
  const failure = useAppStore((s) => s.openCodeUsageFailure)
  const failureMessage = usageFailureMessage(failure, t)
  const summary = useAppStore((s) => s.openCodeUsageSummary)
  const daily = useAppStore((s) => s.openCodeUsageDaily)
  const modelBreakdown = useAppStore((s) => s.openCodeUsageModelBreakdown)
  const projectBreakdown = useAppStore((s) => s.openCodeUsageProjectBreakdown)
  const recentSessions = useAppStore((s) => s.openCodeUsageRecentSessions)
  const scope = useAppStore((s) => s.openCodeUsageScope)
  const range = useAppStore((s) => s.openCodeUsageRange)
  const observeOpenCodeUsage = useAppStore((s) => s.observeOpenCodeUsage)
  const setOpenCodeUsageEnabled = useAppStore((s) => s.setOpenCodeUsageEnabled)
  const refreshOpenCodeUsage = useAppStore((s) => s.refreshOpenCodeUsage)
  const setOpenCodeUsageScope = useAppStore((s) => s.setOpenCodeUsageScope)
  const setOpenCodeUsageRange = useAppStore((s) => s.setOpenCodeUsageRange)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)

  useUsageObservation(observeOpenCodeUsage)

  const handleSetEnabled = (enabled: boolean): void => {
    recordFeatureInteraction('usage-tracking')
    void setOpenCodeUsageEnabled(enabled)
  }

  const title = t('auto.components.stats.OpenCodeUsagePane.bea80ceae0', 'OpenCode Usage Tracking')
  const enableLabel = t(
    'auto.components.stats.OpenCodeUsagePane.f04131b3be',
    'Enable OpenCode usage analytics'
  )

  if (!scanState?.enabled) {
    return (
      <UsageTrackingPaneShell
        enabled={false}
        failure={failureMessage}
        stateKnown={scanState !== null}
        retry={{ label: t('usage.failure.retry', 'Refresh'), onRefresh: refreshOpenCodeUsage }}
        title={title}
        disabledDescription={t(
          'auto.components.stats.OpenCodeUsagePane.b8b3522436',
          'Reads local OpenCode usage logs to show token, model, and session stats.'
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
    return (
      <ClaudeUsageLoadingState
        title={title}
        summaryCardCount={6}
        summaryGridClassName="md:grid-cols-3"
      />
    )
  }

  const scopeOptions = resolveScopeOptions(t)
  const hasAnyData = summary?.hasAnyOpenCodeData ?? scanState.hasAnyOpenCodeData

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
                'auto.components.stats.OpenCodeUsagePane.6cc7782458',
                ' • Last scan error: {{value0}}',
                { value0: scanState.lastScanError }
              )
            : ''}
        </>
      }
      isRefreshing={scanState.isScanning}
      hasData={hasAnyData}
      enableLabel={enableLabel}
      optionsLabel={t(
        'auto.components.stats.OpenCodeUsagePane.230d6de108',
        'OpenCode usage options'
      )}
      filtersLabel={t('auto.components.stats.OpenCodeUsagePane.01583b30aa', 'Filters')}
      refreshAriaLabel={t(
        'auto.components.stats.OpenCodeUsagePane.bed558df0b',
        'Refresh OpenCode usage'
      )}
      refreshLabel={t('auto.components.stats.OpenCodeUsagePane.603cd138dc', 'Refresh')}
      filterSections={[
        <UsageFilterRadioGroup
          key="scope"
          label={t('auto.components.stats.OpenCodeUsagePane.40d283c837', 'Scope')}
          value={scope}
          options={scopeOptions}
          onValueChange={(value) => void setOpenCodeUsageScope(value)}
        />,
        <UsageFilterRadioGroup
          key="range"
          label={t('auto.components.stats.OpenCodeUsagePane.b5ed5c9fd0', 'Range')}
          value={range}
          options={RANGE_OPTIONS.map((value) => ({ value, label: resolveRangeLabel(value, t) }))}
          onValueChange={(value) => void setOpenCodeUsageRange(value)}
        />
      ]}
      selectionSummary={
        <>
          {scopeOptions.find((option) => option.value === scope)?.label} •{' '}
          {resolveRangeLabel(range, t)}
        </>
      }
      emptyMessage={t(
        'auto.components.stats.OpenCodeUsagePane.bb6363e08c',
        'No local OpenCode usage found yet for this scope.'
      )}
      onEnabledChange={handleSetEnabled}
      onRefresh={() => void refreshOpenCodeUsage()}
    >
      <>
        <OpenCodeUsageDetails
          daily={daily}
          modelBreakdown={modelBreakdown}
          projectBreakdown={projectBreakdown}
          recentSessions={recentSessions}
          summary={summary}
        />

        <div className="grid gap-3 border-t border-border/60 pt-5 md:grid-cols-3">
          <StatCard
            label={t('auto.components.stats.OpenCodeUsagePane.d637a892ed', 'Input tokens')}
            value={formatTokens(summary?.inputTokens ?? 0, intlLocale)}
            icon={<Sparkles className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.OpenCodeUsagePane.7aa4d8ce35', 'Output tokens')}
            value={formatTokens(summary?.outputTokens ?? 0, intlLocale)}
            icon={<Activity className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.OpenCodeUsagePane.603504ee3b', 'Cached input')}
            value={formatTokens(summary?.cachedInputTokens ?? 0, intlLocale)}
            icon={<DatabaseZap className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.OpenCodeUsagePane.5a65d68b77', 'Reasoning output')}
            value={formatTokens(summary?.reasoningOutputTokens ?? 0, intlLocale)}
            icon={<Brain className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.OpenCodeUsagePane.7e9433469a', 'Sessions / Events')}
            value={`${(summary?.sessions ?? 0).toLocaleString(intlLocale)} / ${(summary?.events ?? 0).toLocaleString(intlLocale)}`}
            icon={<FolderKanban className="size-4" />}
          />
          <StatCard
            label={t('auto.components.stats.OpenCodeUsagePane.15c34d4b08', 'Recorded cost')}
            value={formatCost(summary?.estimatedCostUsd ?? null)}
            icon={<Coins className="size-4" />}
          />
        </div>

        <p className="px-1 text-xs text-muted-foreground">
          {t(
            'auto.components.stats.OpenCodeUsagePane.e5bb23d85e',
            'Cost comes from the local OpenCode database when the assistant message recorded one.'
          )}
        </p>

        <UsageDashboardFooter
          updatedAt={scanState.lastScanCompletedAt}
          intlLocale={intlLocale}
          isRefreshing={scanState.isScanning}
          refreshAriaLabel={t(
            'auto.components.stats.OpenCodeUsagePane.bed558df0b',
            'Refresh OpenCode usage'
          )}
          onRefresh={() => void refreshOpenCodeUsage()}
        />
      </>
    </UsageTrackingPaneShell>
  )
}
