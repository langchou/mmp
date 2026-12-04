import { AlignLeft, ChevronDown, ChevronLeft, ChevronUp, RefreshCw, X } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { getUsageDashboardCopy } from './usage-dashboard-copy'

export type UsageTab = 'overview' | 'codex' | 'claude' | 'opencode' | 'muse' | 'grok'

export const PROVIDER_TABS: readonly Exclude<UsageTab, 'overview'>[] = [
  'codex',
  'claude',
  'opencode',
  'muse',
  'grok'
]

export function resolveUsageTabLabel(tab: UsageTab, t: Translate, intlLocale: string): string {
  const copy = getUsageDashboardCopy(intlLocale)
  switch (tab) {
    case 'overview':
      return copy.overviewTab
    case 'claude':
      return t('auto.components.stats.StatsPane.85457c02fe', 'Claude')
    case 'codex':
      return t('auto.components.stats.StatsPane.7d26110cea', 'Codex')
    case 'opencode':
      return t('auto.components.stats.StatsPane.1e696db2f6', 'OpenCode')
    case 'muse':
      return t('auto.lib.agent.catalog.muse_label', 'Muse')
    case 'grok':
      return t('auto.components.stats.StatsPane.grokUsageTab', 'Grok')
  }
}

export function StatsPaneTopBar({
  isSettingsView,
  hostName,
  hasSummary,
  summaryExpanded,
  isRefreshing,
  onCloseSettings,
  onRefresh,
  onToggleSummary
}: {
  isSettingsView: boolean
  hostName: string | null
  hasSummary: boolean
  summaryExpanded: boolean
  isRefreshing: boolean
  onCloseSettings: () => void
  onRefresh: () => void
  onToggleSummary: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const copy = getUsageDashboardCopy(intlLocale)

  return (
    <header className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
      <div className="flex min-w-0 items-center gap-3">
        {!isSettingsView ? (
          <button
            type="button"
            onClick={onCloseSettings}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-secondary/80 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-3.5 text-muted-foreground" aria-hidden />
            <span>{copy.backToTasks}</span>
          </button>
        ) : null}
        <span
          className={cn(
            'truncate tracking-tight',
            isSettingsView
              ? 'text-base font-semibold text-foreground'
              : 'text-sm font-medium text-muted-foreground'
          )}
        >
          {copy.pageTitle}
        </span>
        {hostName ? (
          <span className="truncate rounded-full border border-border bg-secondary/60 px-2.5 py-0.5 text-2xs text-muted-foreground">
            {hostName}
          </span>
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          aria-label={t('auto.components.stats.UsageOverviewPane.ca6bc5fded', 'Refresh')}
          className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-secondary/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <RefreshCw className={cn('size-3.5', isRefreshing && 'animate-spin')} />
        </button>
        {hasSummary ? (
          <button
            type="button"
            onClick={onToggleSummary}
            aria-expanded={summaryExpanded}
            aria-label={copy.toggleSummary}
            className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-secondary/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {summaryExpanded ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </button>
        ) : null}
        {isSettingsView ? (
          <button
            type="button"
            onClick={onCloseSettings}
            aria-label={t('auto.components.settings.Settings.close', 'Close settings')}
            className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-secondary/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
    </header>
  )
}

export function StatsProviderCapsuleBar({
  activeTab,
  providerTabs,
  onSelectTab
}: {
  activeTab: UsageTab
  providerTabs: readonly Exclude<UsageTab, 'overview'>[]
  onSelectTab: (tab: UsageTab) => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()

  return (
    <div
      role="tablist"
      aria-label={t('auto.components.stats.StatsPane.c79f073d4c', 'Usage Analytics')}
      data-testid="usage-provider-select"
      className="flex w-full flex-wrap items-center justify-between gap-2.5"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'overview'}
        onClick={() => onSelectTab('overview')}
        className={cn(
          'inline-flex h-8 items-center gap-2 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          activeTab === 'overview'
            ? 'border-border bg-accent text-foreground shadow-xs'
            : 'border-border/60 bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'
        )}
      >
        <AlignLeft className="size-3.5" aria-hidden />
        <span>{resolveUsageTabLabel('overview', t, intlLocale)}</span>
      </button>

      <div className="flex flex-wrap items-center gap-2">
        {providerTabs.map((tab) => {
          const isSelected = activeTab === tab
          const label = resolveUsageTabLabel(tab, t, intlLocale)
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onSelectTab(tab)}
              className={cn(
                'inline-flex h-8 items-center gap-2 rounded-full border pl-2 pr-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isSelected
                  ? 'border-border bg-accent text-foreground shadow-xs'
                  : 'border-border/60 bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'
              )}
            >
              <span className="flex size-5 items-center justify-center rounded-full bg-background/85">
                <AgentIcon agent={tab} size={13} />
              </span>
              <span>{label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
