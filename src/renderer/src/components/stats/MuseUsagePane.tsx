import { Activity, Brain, DatabaseZap, FolderKanban, Sigma, Sparkles } from 'lucide-react'
import type {
  MuseUsageRange,
  MuseUsageScope
} from '../../../../shared/agent-usage/analytics/muse-usage-types'
import { useAppStore } from '../../store'
import { useUsageObservation } from '../../store/slices/usage/use-usage-observation'
import { ClaudeUsageLoadingState } from './ClaudeUsageLoadingState'
import { MuseUsageDetails } from './MuseUsageDetails'
import { StatCard } from './StatCard'
import { UsageFilterRadioGroup, UsageTrackingPaneShell } from './UsageTrackingPaneShell'
import { UsageDashboardFooter } from './UsageTokenActivityMatrix'
import { usageFailureMessage } from './usage-failure-message'
import { formatTokens, formatUpdatedAt } from './usage-formatters'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'

const RANGE_OPTIONS: readonly MuseUsageRange[] = ['7d', '30d', '90d', 'all']

function resolveScopeOptions(t: Translate): { value: MuseUsageScope; label: string }[] {
  return [
    {
      value: 'orca',
      label: t('auto.components.stats.OpenCodeUsagePane.e04c58327c', 'Orca worktrees only')
    },
    {
      value: 'all',
      label: t('auto.components.stats.MuseUsagePane.scopeAll', 'All local Muse usage')
    }
  ]
}

function resolveRangeLabel(range: MuseUsageRange, t: Translate): string {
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

export function MuseUsagePane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const scanState = useAppStore((s) => s.museUsageScanState)
  const failure = useAppStore((s) => s.museUsageFailure)
  const failureMessage = usageFailureMessage(failure, t)
  const summary = useAppStore((s) => s.museUsageSummary)
  const daily = useAppStore((s) => s.museUsageDaily)
  const modelBreakdown = useAppStore((s) => s.museUsageModelBreakdown)
  const projectBreakdown = useAppStore((s) => s.museUsageProjectBreakdown)
  const recentSessions = useAppStore((s) => s.museUsageRecentSessions)
  const scope = useAppStore((s) => s.museUsageScope)
  const range = useAppStore((s) => s.museUsageRange)
  const observeMuseUsage = useAppStore((s) => s.observeMuseUsage)
  const setMuseUsageEnabled = useAppStore((s) => s.setMuseUsageEnabled)
  const refreshMuseUsage = useAppStore((s) => s.refreshMuseUsage)
  const setMuseUsageScope = useAppStore((s) => s.setMuseUsageScope)
  const setMuseUsageRange = useAppStore((s) => s.setMuseUsageRange)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)

  useUsageObservation(observeMuseUsage)

  const handleSetEnabled = (enabled: boolean): void => {
    recordFeatureInteraction('usage-tracking')
    void setMuseUsageEnabled(enabled)
  }

  const title = t('auto.components.stats.MuseUsagePane.title', 'Muse Usage Tracking')
  const enableLabel = t(
    'auto.components.stats.MuseUsagePane.enableLabel',
    'Enable Muse usage analytics'
  )

  if (!scanState?.enabled) {
    return (
      <UsageTrackingPaneShell
        enabled={false}
        failure={failureMessage}
        stateKnown={scanState !== null}
        retry={{ label: t('usage.failure.retry', 'Refresh'), onRefresh: refreshMuseUsage }}
        title={title}
        disabledDescription={t(
          'auto.components.stats.MuseUsagePane.disabledDescription',
          'Reads local Muse session logs to show token, model, and session stats.'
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
  const hasAnyData = summary?.hasAnyMuseData ?? scanState.hasAnyMuseData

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
      optionsLabel={t('auto.components.stats.MuseUsagePane.optionsLabel', 'Muse usage options')}
      filtersLabel={t('auto.components.stats.OpenCodeUsagePane.01583b30aa', 'Filters')}
      refreshAriaLabel={t(
        'auto.components.stats.MuseUsagePane.refreshAriaLabel',
        'Refresh Muse usage'
      )}
      refreshLabel={t('auto.components.stats.OpenCodeUsagePane.603cd138dc', 'Refresh')}
      filterSections={[
        <UsageFilterRadioGroup
          key="scope"
          label={t('auto.components.stats.OpenCodeUsagePane.40d283c837', 'Scope')}
          value={scope}
          options={scopeOptions}
          onValueChange={(value) => void setMuseUsageScope(value)}
        />,
        <UsageFilterRadioGroup
          key="range"
          label={t('auto.components.stats.OpenCodeUsagePane.b5ed5c9fd0', 'Range')}
          value={range}
          options={RANGE_OPTIONS.map((value) => ({ value, label: resolveRangeLabel(value, t) }))}
          onValueChange={(value) => void setMuseUsageRange(value)}
        />
      ]}
      selectionSummary={
        <>
          {scopeOptions.find((option) => option.value === scope)?.label} •{' '}
          {resolveRangeLabel(range, t)}
        </>
      }
      emptyMessage={t(
        'auto.components.stats.MuseUsagePane.emptyMessage',
        'No local Muse usage found yet for this scope.'
      )}
      onEnabledChange={handleSetEnabled}
      onRefresh={() => void refreshMuseUsage()}
    >
      <>
        <MuseUsageDetails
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
            label={t('auto.components.stats.UsageOverviewPane.3887b94ce5', 'Total tokens')}
            value={formatTokens(summary?.totalTokens ?? 0, intlLocale)}
            icon={<Sigma className="size-4" />}
          />
        </div>

        <p className="px-1 text-xs text-muted-foreground">
          {t(
            'auto.components.stats.MuseUsagePane.noCostNote',
            'Muse session logs record tokens but not cost, so no cost estimate is shown.'
          )}
        </p>

        <UsageDashboardFooter
          updatedAt={scanState.lastScanCompletedAt}
          intlLocale={intlLocale}
          isRefreshing={scanState.isScanning}
          refreshAriaLabel={t(
            'auto.components.stats.MuseUsagePane.refreshAriaLabel',
            'Refresh Muse usage'
          )}
          onRefresh={() => void refreshMuseUsage()}
        />
      </>
    </UsageTrackingPaneShell>
  )
}
