import { useEffect, useState } from 'react'
import { Bot, Clock, GitPullRequest } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useAppStore } from '../../store'
import { StatCard } from './StatCard'
import { ClaudeUsagePane } from './ClaudeUsagePane'
import { CodexUsagePane } from './CodexUsagePane'
import { GrokUsagePane } from './GrokUsagePane'
import { OpenCodeUsagePane } from './OpenCodeUsagePane'
import { MuseUsagePane } from './MuseUsagePane'
import { UsageOverviewPane } from './UsageOverviewPane'
import {
  StatsHostCaption,
  StatsHostScope,
  StatsHostTooOldNotice,
  type StatsHost
} from './StatsHostScope'
import { usageHostKey } from '../../store/slices/usage/usage-host'
import type { StatsHostUsageSupport } from '../../store/slices/process-stats/stats'
import { ClaudeUsageLoadingState } from './ClaudeUsageLoadingState'
import {
  PROVIDER_TABS,
  StatsPaneTopBar,
  StatsProviderCapsuleBar,
  resolveUsageTabLabel,
  type UsageTab
} from './StatsProviderCapsuleBar'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
export { getStatsPaneSearchEntries } from './stats-search'

function formatDuration(ms: number): string {
  if (ms <= 0) {
    return '0m'
  }
  const totalMinutes = Math.floor(ms / 60_000)
  const totalHours = Math.floor(totalMinutes / 60)
  const totalDays = Math.floor(totalHours / 24)
  const remainingHours = totalHours % 24
  const remainingMinutes = totalMinutes % 60
  if (totalDays > 0) {
    return `${totalDays}d ${remainingHours}h`
  }
  if (totalHours > 0) {
    return `${totalHours}h ${remainingMinutes}m`
  }
  return `${totalMinutes}m`
}

function formatTrackingSince(timestamp: number | null, t: Translate, intlLocale: string): string {
  if (!timestamp) {
    return ''
  }
  const date = new Date(timestamp)
  return t('auto.components.stats.StatsPane.trackingSince', 'Tracking since {{value0}}', {
    value0: date.toLocaleDateString(intlLocale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  })
}

const LOCAL_STATS_HOST: StatsHost = { target: { kind: 'local' }, name: null }

/** Stats & Usage for the host picked in Settings; this computer when none is. */
export function StatsPane({ host = LOCAL_STATS_HOST }: { host?: StatsHost }): React.JSX.Element {
  return (
    <StatsHostScope host={host}>
      {(usageSupport, view) => (
        <StatsPaneContent
          key={usageHostKey(host.target)}
          hostName={host.name}
          usageSupport={usageSupport}
          view={view}
        />
      )}
    </StatsHostScope>
  )
}

function StatsPaneContent({
  hostName,
  usageSupport,
  view
}: {
  hostName: string | null
  usageSupport: StatsHostUsageSupport
  view: number
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const summary = useAppStore((s) => s.statsSummary)
  const fetchStatsSummary = useAppStore((s) => s.fetchStatsSummary)
  const fetchRateLimits = useAppStore((s) => s.fetchRateLimits)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)
  const isSettingsView = useAppStore((s) => s.activeView === 'settings')
  const closeSettingsPage = useAppStore((s) => s.closeSettingsPage)
  const [activeUsageTab, setActiveUsageTab] = useState<UsageTab>('overview')
  const [summaryExpanded, setSummaryExpanded] = useState(false)
  const [isManualRefreshing, setIsManualRefreshing] = useState(false)

  const providerTabs = hostName ? PROVIDER_TABS.filter((tab) => tab !== 'grok') : PROVIDER_TABS
  const activeTab: UsageTab =
    activeUsageTab !== 'overview' && !providerTabs.includes(activeUsageTab)
      ? 'overview'
      : activeUsageTab

  useEffect(() => {
    recordFeatureInteraction('usage-tracking')
  }, [recordFeatureInteraction])

  useEffect(() => {
    void fetchStatsSummary()
    if (!hostName) {
      void fetchRateLimits()
    }
  }, [view, hostName, fetchStatsSummary, fetchRateLimits])

  const handleHeaderRefresh = (): void => {
    if (isManualRefreshing) {
      return
    }
    setIsManualRefreshing(true)
    const tasks: Promise<unknown>[] = [fetchStatsSummary()]
    if (!hostName) {
      tasks.push(fetchRateLimits())
    }
    void Promise.all(tasks).finally(() => setIsManualRefreshing(false))
  }

  return (
    <div
      className={cn(
        'relative w-full space-y-6',
        !isSettingsView && 'mmp-glass-shell px-6 py-5 lg:px-8'
      )}
    >
      <StatsPaneTopBar
        isSettingsView={isSettingsView}
        hostName={hostName}
        hasSummary={Boolean(summary)}
        summaryExpanded={summaryExpanded}
        isRefreshing={isManualRefreshing}
        onCloseSettings={closeSettingsPage}
        onRefresh={handleHeaderRefresh}
        onToggleSummary={() => setSummaryExpanded((prev) => !prev)}
      />

      {hostName ? <StatsHostCaption name={hostName} /> : null}

      {summary && summaryExpanded ? (
        <div className="space-y-2.5 border-b border-border/60 pb-5">
          {summary.totalAgentsSpawned === 0 && summary.totalPRsCreated === 0 ? (
            <div className="mmp-bento-card flex min-h-20 items-center justify-center rounded-2xl border border-border bg-card px-4 py-4 text-sm text-muted-foreground">
              {t(
                'auto.components.stats.StatsPane.73ed07859c',
                'Start your first agent to begin tracking'
              )}
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard
                  label={t('auto.components.stats.StatsPane.9dbec9e675', 'Agents spawned')}
                  value={summary.totalAgentsSpawned.toLocaleString(intlLocale)}
                  icon={<Bot className="size-4" />}
                />
                <StatCard
                  label={t('auto.components.stats.StatsPane.1c96f433e2', 'Time agents worked')}
                  value={formatDuration(summary.totalAgentTimeMs)}
                  icon={<Clock className="size-4" />}
                />
                <StatCard
                  label={t('auto.components.stats.StatsPane.a58aba506f', 'PRs created')}
                  value={summary.totalPRsCreated.toLocaleString(intlLocale)}
                  icon={<GitPullRequest className="size-4" />}
                />
              </div>
              {formatTrackingSince(summary.firstEventAt, t, intlLocale) ? (
                <p className="px-1 text-xs text-muted-foreground">
                  {formatTrackingSince(summary.firstEventAt, t, intlLocale)}
                </p>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <StatsProviderCapsuleBar
        activeTab={activeTab}
        providerTabs={providerTabs}
        onSelectTab={setActiveUsageTab}
      />

      <div key={view} className="w-full pt-1">
        {usageSupport === 'checking' ? (
          <ClaudeUsageLoadingState title={resolveUsageTabLabel(activeTab, t, intlLocale)} />
        ) : usageSupport === 'unsupported' && hostName ? (
          <StatsHostTooOldNotice name={hostName} />
        ) : activeTab === 'overview' ? (
          <UsageOverviewPane />
        ) : activeTab === 'claude' ? (
          <ClaudeUsagePane />
        ) : activeTab === 'codex' ? (
          <CodexUsagePane />
        ) : activeTab === 'opencode' ? (
          <OpenCodeUsagePane />
        ) : activeTab === 'muse' ? (
          <MuseUsagePane />
        ) : (
          <GrokUsagePane />
        )}
      </div>
    </div>
  )
}
