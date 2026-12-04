import { Activity, AlertCircle } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { formatUsageCost, formatUsageTokens } from './usage-overview-model'
import type {
  UsageOverviewModel,
  UsageProviderId,
  UsageProviderOverview
} from './usage-overview-types'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'

function sessionCountLabel(sessions: number, t: Translate, intlLocale: string): string {
  return t('auto.components.stats.usage.overview.sections.sessionCount', '{{formatted}} sessions', {
    count: sessions,
    formatted: sessions.toLocaleString(intlLocale),
    defaultValue_one: '{{formatted}} session'
  })
}

function activityCountLabel(
  provider: UsageProviderOverview,
  t: Translate,
  intlLocale: string
): string {
  const count = provider.activityCount
  if (provider.activityLabel === 'turns') {
    return t('auto.components.stats.usage.overview.sections.turnCount', '{{formatted}} turns', {
      count,
      formatted: count.toLocaleString(intlLocale),
      defaultValue_one: '{{formatted}} turn'
    })
  }
  return t('auto.components.stats.usage.overview.sections.eventCount', '{{formatted}} events', {
    count,
    formatted: count.toLocaleString(intlLocale),
    defaultValue_one: '{{formatted}} event'
  })
}

function providerSessionsSummary(
  provider: UsageProviderOverview,
  t: Translate,
  intlLocale: string
): string {
  return t(
    'auto.components.stats.usage.overview.sections.sessionsAndActivity',
    '{{sessions}} - {{activity}}',
    {
      sessions: sessionCountLabel(provider.sessions, t, intlLocale),
      activity: activityCountLabel(provider, t, intlLocale)
    }
  )
}

export function ProviderUsageRow({
  provider,
  totalTokens,
  onEnable,
  stateKnown = true
}: {
  provider: UsageProviderOverview
  totalTokens: number
  onEnable: () => void
  stateKnown?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const share = totalTokens > 0 ? provider.totalTokens / totalTokens : 0
  const status = provider.enabled
    ? provider.isScanning
      ? t('auto.components.stats.usage.overview.sections.statusScanning', 'Scanning')
      : t('auto.components.stats.usage.overview.sections.statusEnabled', 'Enabled')
    : t('auto.components.stats.usage.overview.sections.statusOff', 'Off')

  return (
    <div className="mmp-bento-card rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-secondary/80">
            <AgentIcon agent={provider.id} size={14} />
          </div>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h5 className="truncate text-sm font-semibold text-foreground">{provider.label}</h5>
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-2xs font-medium',
                  provider.enabled
                    ? 'border-status-success-border bg-status-success-background text-status-success'
                    : 'border-border bg-secondary/60 text-muted-foreground'
                )}
              >
                {stateKnown ? status : '—'}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {provider.topModel ??
                t('auto.components.stats.usage.overview.sections.3de9bf87fc', 'No model yet')}
              {provider.topProject ? ` · ${provider.topProject}` : ''}
            </p>
          </div>
        </div>
        {!provider.enabled ? (
          <Button variant="outline" size="xs" onClick={onEnable} disabled={!stateKnown}>
            {t('auto.components.stats.usage.overview.sections.57d1448ef8', 'Enable')}
          </Button>
        ) : null}
      </div>

      <div className="mt-3.5 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
        <span className="font-medium tabular-nums text-foreground">
          {t('auto.components.stats.usage.overview.sections.tokenTotal', '{{tokens}} tokens', {
            tokens: formatUsageTokens(provider.totalTokens, intlLocale)
          })}
        </span>
        <span className="truncate">{providerSessionsSummary(provider, t, intlLocale)}</span>
        <span className="tabular-nums sm:text-right">
          {formatUsageCost(provider.estimatedCostUsd)}
        </span>
      </div>

      <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300',
            provider.enabled && provider.totalTokens > 0
              ? 'mmp-vitality-bar bg-status-success'
              : 'bg-chart-3'
          )}
          style={{
            width: `${Math.max(share * 100, provider.totalTokens > 0 ? 4 : 0)}%`
          }}
        />
      </div>

      {provider.lastScanError ? (
        <p className="mt-2 flex items-center gap-1 text-xs text-destructive">
          <AlertCircle className="size-3" />
          {provider.lastScanError}
        </p>
      ) : null}
    </div>
  )
}

export function UsageOverviewProvidersSection({
  overview,
  allProvidersKnown,
  stateKnownByProvider,
  onEnableProvider
}: {
  overview: UsageOverviewModel
  allProvidersKnown: boolean
  stateKnownByProvider: Record<UsageProviderId, boolean>
  onEnableProvider: (id: UsageProviderId) => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()

  return (
    <section className="space-y-3 border-t border-border/60 pt-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            {t('auto.components.stats.UsageOverviewPane.33f7b043d2', 'Providers')}
          </h4>
          <p className="text-xs text-muted-foreground">
            {allProvidersKnown
              ? t(
                  'auto.components.stats.UsageOverviewPane.providersEnabledWithData',
                  '{{enabled}} enabled - {{withData}} with data',
                  { enabled: overview.enabledProviderCount, withData: overview.dataProviderCount }
                )
              : '—'}
          </p>
        </div>
        <Badge variant="outline">
          <Activity className="size-3" />
          {t('auto.components.stats.UsageOverviewPane.sessionCount', '{{formatted}} sessions', {
            count: overview.sessions,
            formatted: overview.sessions.toLocaleString(intlLocale),
            defaultValue_one: '{{formatted}} session'
          })}
        </Badge>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {overview.providers.map((provider) => (
          <ProviderUsageRow
            key={provider.id}
            provider={provider}
            totalTokens={overview.totalTokens}
            stateKnown={stateKnownByProvider[provider.id]}
            onEnable={() => onEnableProvider(provider.id)}
          />
        ))}
      </div>
    </section>
  )
}
