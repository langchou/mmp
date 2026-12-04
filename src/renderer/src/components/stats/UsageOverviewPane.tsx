import { useMemo } from 'react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { useAppStore } from '../../store'
import { useUsageObservation } from '../../store/slices/usage/use-usage-observation'
import { Button } from '../ui/button'
import { usageFailureMessage } from './usage-failure-message'
import { buildUsageOverview, formatUsageTokens } from './usage-overview-model'
import type { UsageProviderId } from './usage-overview-types'
import { formatCost } from './usage-formatters'
import { TokenMixBar } from './usage-overview-sections'
import { UsageOverviewProvidersSection } from './UsageOverviewProvidersSection'
import { UsageHeroBentoSection } from './UsageHeroBentoSection'
import { UsageCostEstimateBarStrip } from './UsageCostEstimateBarStrip'
import { UsageDashboardFooter, UsageTokenActivityMatrix } from './UsageTokenActivityMatrix'
import {
  formatResetCountdown,
  getUsageDashboardCopy,
  summarizeRecentDayTokens
} from './usage-dashboard-copy'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

export function UsageOverviewPane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const copy = getUsageDashboardCopy(intlLocale)

  const claudeFailure = useAppStore((s) => s.claudeUsageFailure)
  const claudeScanState = useAppStore((s) => s.claudeUsageScanState)
  const claudeSummary = useAppStore((s) => s.claudeUsageSummary)
  const claudeDaily = useAppStore((s) => s.claudeUsageDaily)
  const codexFailure = useAppStore((s) => s.codexUsageFailure)
  const codexScanState = useAppStore((s) => s.codexUsageScanState)
  const codexSummary = useAppStore((s) => s.codexUsageSummary)
  const codexDaily = useAppStore((s) => s.codexUsageDaily)
  const openCodeFailure = useAppStore((s) => s.openCodeUsageFailure)
  const openCodeScanState = useAppStore((s) => s.openCodeUsageScanState)
  const openCodeSummary = useAppStore((s) => s.openCodeUsageSummary)
  const openCodeDaily = useAppStore((s) => s.openCodeUsageDaily)
  const museFailure = useAppStore((s) => s.museUsageFailure)
  const museScanState = useAppStore((s) => s.museUsageScanState)
  const museSummary = useAppStore((s) => s.museUsageSummary)
  const museDaily = useAppStore((s) => s.museUsageDaily)
  const codexRateLimit = useAppStore((s) => s.rateLimits.codex)
  const claudeRateLimit = useAppStore((s) => s.rateLimits.claude)

  const observeClaudeUsage = useAppStore((s) => s.observeClaudeUsage)
  const observeCodexUsage = useAppStore((s) => s.observeCodexUsage)
  const observeOpenCodeUsage = useAppStore((s) => s.observeOpenCodeUsage)
  const observeMuseUsage = useAppStore((s) => s.observeMuseUsage)
  const refreshClaudeUsage = useAppStore((s) => s.refreshClaudeUsage)
  const refreshCodexUsage = useAppStore((s) => s.refreshCodexUsage)
  const refreshOpenCodeUsage = useAppStore((s) => s.refreshOpenCodeUsage)
  const refreshMuseUsage = useAppStore((s) => s.refreshMuseUsage)
  const enableClaudeUsage = useAppStore((s) => s.enableClaudeUsage)
  const enableCodexUsage = useAppStore((s) => s.enableCodexUsage)
  const enableOpenCodeUsage = useAppStore((s) => s.enableOpenCodeUsage)
  const enableMuseUsage = useAppStore((s) => s.enableMuseUsage)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)

  useUsageObservation(observeClaudeUsage)
  useUsageObservation(observeCodexUsage)
  useUsageObservation(observeOpenCodeUsage)
  useUsageObservation(observeMuseUsage)

  const overview = useMemo(
    () =>
      buildUsageOverview({
        claude: { scanState: claudeScanState, summary: claudeSummary, daily: claudeDaily },
        codex: { scanState: codexScanState, summary: codexSummary, daily: codexDaily },
        opencode: { scanState: openCodeScanState, summary: openCodeSummary, daily: openCodeDaily },
        muse: { scanState: museScanState, summary: museSummary, daily: museDaily }
      }),
    [
      claudeDaily,
      claudeScanState,
      claudeSummary,
      codexDaily,
      codexScanState,
      codexSummary,
      museDaily,
      museScanState,
      museSummary,
      openCodeDaily,
      openCodeScanState,
      openCodeSummary
    ]
  )

  const { last1dTokens, last30dTokens } = useMemo(
    () => summarizeRecentDayTokens(overview.daily, (entry) => entry.totalTokens),
    [overview.daily]
  )
  const dailyPoints = useMemo(
    () => overview.daily.map((entry) => ({ day: entry.day, tokens: entry.totalTokens })),
    [overview.daily]
  )

  const isScanning = overview.providers.some((provider) => provider.isScanning)
  const failureGroups = new Map<string, string[]>()
  for (const item of [
    { name: 'Claude', message: usageFailureMessage(claudeFailure, t) },
    { name: 'Codex', message: usageFailureMessage(codexFailure, t) },
    { name: 'OpenCode', message: usageFailureMessage(openCodeFailure, t) },
    { name: 'Muse', message: usageFailureMessage(museFailure, t) }
  ]) {
    if (item.message) {
      failureGroups.set(item.message, [...(failureGroups.get(item.message) ?? []), item.name])
    }
  }

  const stateKnownByProvider: Record<UsageProviderId, boolean> = {
    claude: Boolean(claudeScanState),
    codex: Boolean(codexScanState),
    opencode: Boolean(openCodeScanState),
    muse: Boolean(museScanState)
  }
  const allProvidersKnown = Object.values(stateKnownByProvider).every(Boolean)
  const canRefresh = overview.hasAnyEnabledProvider || failureGroups.size > 0 || !allProvidersKnown

  const handleEnableProvider = (id: UsageProviderId): void => {
    recordFeatureInteraction('usage-tracking')
    if (id === 'claude') {
      void enableClaudeUsage()
    } else if (id === 'codex') {
      void enableCodexUsage()
    } else if (id === 'opencode') {
      void enableOpenCodeUsage()
    } else {
      void enableMuseUsage()
    }
  }

  const handleRefresh = (): void => {
    void Promise.all([
      claudeScanState?.enabled || claudeFailure || !claudeScanState
        ? refreshClaudeUsage()
        : Promise.resolve(),
      codexScanState?.enabled || codexFailure || !codexScanState
        ? refreshCodexUsage()
        : Promise.resolve(),
      openCodeScanState?.enabled || openCodeFailure || !openCodeScanState
        ? refreshOpenCodeUsage()
        : Promise.resolve(),
      museScanState?.enabled || museFailure || !museScanState
        ? refreshMuseUsage()
        : Promise.resolve()
    ])
  }

  const activeWeeklyWindow = codexRateLimit?.weekly ?? claudeRateLimit?.weekly ?? null
  const remainingPct = activeWeeklyWindow
    ? Math.max(0, Math.min(100, Math.round(100 - activeWeeklyWindow.usedPercent)))
    : overview.cacheShare !== null
      ? Math.round(overview.cacheShare * 100)
      : null
  const resetCountdown = activeWeeklyWindow
    ? formatResetCountdown(
        activeWeeklyWindow.resetsAt,
        activeWeeklyWindow.resetDescription,
        intlLocale
      )
    : null
  const resetShort = activeWeeklyWindow
    ? formatResetCountdown(
        activeWeeklyWindow.resetsAt,
        activeWeeklyWindow.resetDescription,
        intlLocale,
        true
      )
    : null

  const estimated1dCost =
    overview.estimatedCostUsd !== null && overview.totalTokens > 0
      ? (overview.estimatedCostUsd * last1dTokens) / overview.totalTokens
      : null

  const statusCapsuleText = activeWeeklyWindow
    ? `${copy.weeklyCapsulePrefix} ${remainingPct ?? 0}%${resetShort ? ` ${resetShort}` : ''}`
    : remainingPct !== null
      ? `${copy.providersCapsulePrefix} ${remainingPct}% · ${overview.enabledProviderCount}/4`
      : null

  return (
    <div className="w-full space-y-6" data-testid="usage-overview-pane">
      {[...failureGroups].map(([message, names]) => (
        <p key={message} role="alert" className="text-xs text-destructive">
          {names.join(', ')}: {message}
        </p>
      ))}

      {allProvidersKnown && !overview.hasAnyEnabledProvider ? (
        <div className="mmp-bento-card w-full rounded-2xl border border-border bg-card p-5">
          <div className="space-y-3">
            <div>
              <h4 className="text-sm font-semibold text-foreground">
                {t('auto.components.stats.UsageOverviewPane.49405ccc8d', 'Start tracking tokens')}
              </h4>
              <p className="mt-1 text-sm text-muted-foreground">
                {t(
                  'auto.components.stats.UsageOverviewPane.6c00c46815',
                  'Enable a provider to scan local agent logs and build the combined token ledger.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => handleEnableProvider('claude')}>
                {t('auto.components.stats.UsageOverviewPane.0ea0cae435', 'Enable Claude')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => handleEnableProvider('codex')}>
                {t('auto.components.stats.UsageOverviewPane.2f1ee2878b', 'Enable Codex')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => handleEnableProvider('opencode')}>
                {t('auto.components.stats.UsageOverviewPane.2d13e57f72', 'Enable OpenCode')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => handleEnableProvider('muse')}>
                {t('auto.components.stats.UsageOverviewPane.enableMuse', 'Enable Muse')}
              </Button>
            </div>
          </div>
        </div>
      ) : overview.hasAnyEnabledProvider ? (
        <>
          <UsageHeroBentoSection
            icon={<MmpBrandMark className="size-4" />}
            heading={t('auto.components.stats.UsageOverviewPane.c760c481c5', 'Usage Overview')}
            quotaTitle={activeWeeklyWindow ? copy.weeklyQuota : copy.cacheEfficiency}
            quotaCountdown={resetCountdown}
            heroPercent={remainingPct}
            heroPrimaryText={remainingPct !== null ? `${remainingPct}%` : '—'}
            heroPrimaryUnit={activeWeeklyWindow ? copy.remaining : copy.cached}
            heroSecondaryText={
              activeWeeklyWindow
                ? `${copy.usedPrefix} ${Math.round(activeWeeklyWindow.usedPercent)}%`
                : remainingPct !== null
                  ? `${copy.uncachedPrefix} ${100 - remainingPct}%`
                  : ''
            }
            triplets={[
              { label: copy.recent1dTokens, value: formatUsageTokens(last1dTokens, intlLocale) },
              { label: copy.recent30dTokens, value: formatUsageTokens(last30dTokens, intlLocale) },
              {
                label: copy.allTimeTokens,
                value: formatUsageTokens(overview.totalTokens, intlLocale)
              }
            ]}
            accountLabel={copy.account}
            accountTitle={`${overview.enabledProviderCount} Providers`}
            accountMiddleLabel={copy.sessionsCount}
            accountMiddleValue={overview.sessions.toLocaleString(intlLocale)}
            accountBottomLabel={copy.activeDays}
            accountBottomValue={overview.activeDays.toLocaleString(intlLocale)}
            emblemIcon={<MmpBrandMark className="size-5" />}
          />

          <UsageCostEstimateBarStrip
            leftTitle={copy.estimatedCost}
            leftValue={formatCost(overview.estimatedCostUsd)}
            leftSubtitle={copy.last30Days}
            rightTitle={copy.last1Day}
            rightValue={formatCost(estimated1dCost)}
            rightSubtitle={copy.estimatedValue}
            points={dailyPoints}
            intlLocale={intlLocale}
          />

          <UsageTokenActivityMatrix points={dailyPoints} intlLocale={intlLocale} />

          {overview.hasAnyData ? <TokenMixBar overview={overview} /> : null}
        </>
      ) : null}

      <UsageOverviewProvidersSection
        overview={overview}
        allProvidersKnown={allProvidersKnown}
        stateKnownByProvider={stateKnownByProvider}
        onEnableProvider={handleEnableProvider}
      />

      <UsageDashboardFooter
        updatedAt={overview.lastUpdatedAt}
        intlLocale={intlLocale}
        isRefreshing={isScanning}
        canRefresh={canRefresh}
        refreshAriaLabel={t(
          'auto.components.stats.UsageOverviewPane.e06d1baf5c',
          'Refresh usage overview'
        )}
        onRefresh={handleRefresh}
        statusCapsuleText={statusCapsuleText}
      />
    </div>
  )
}
