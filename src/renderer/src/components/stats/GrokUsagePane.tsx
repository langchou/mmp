import { useState } from 'react'
import { CalendarClock, ExternalLink, Settings2, Sparkles } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '../../store/index'
import { Button } from '../ui/button'
import { StatCard } from './StatCard'
import { UsageHeroBentoSection } from './UsageHeroBentoSection'
import { UsageDashboardFooter } from './UsageTokenActivityMatrix'
import {
  formatPlanTierName,
  formatResetCountdown,
  getUsageDashboardCopy
} from './usage-dashboard-copy'
import { formatRateLimitUserFacingError } from '../../../../shared/agent-usage/status-copy/rate-limit-user-facing-error'

export function GrokUsagePane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const copy = getUsageDashboardCopy(intlLocale)
  const grok = useAppStore((s) => s.rateLimits.grok)
  const grokAuthConfigured = useAppStore((s) => s.rateLimits.grokAuthConfigured)
  const refreshGrokRateLimits = useAppStore((s) => s.refreshGrokRateLimits)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const handleRefresh = (): void => {
    if (isRefreshing) {
      return
    }
    setIsRefreshing(true)
    void refreshGrokRateLimits().finally(() => setIsRefreshing(false))
  }

  const openGrokAccounts = (): void => {
    openSettingsTarget({ pane: 'accounts', repoId: null, sectionId: 'accounts-grok' })
    openSettingsPage()
  }

  const paneTitle = t('auto.components.stats.GrokUsagePane.g8h9i0j1k2', 'Grok usage')

  if (!grokAuthConfigured) {
    return (
      <div
        className="mmp-bento-card rounded-2xl border border-border bg-card p-5"
        data-testid="grok-usage-pane"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <AgentIcon agent="grok" size={16} />
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                {paneTitle}
              </h3>
            </div>
            <p className="text-sm text-muted-foreground">
              {t(
                'auto.components.stats.GrokUsagePane.b2d3e4f5c6',
                'Weekly subscription credits from Grok CLI OAuth (~/.grok/auth.json). Same source as the status bar.'
              )}
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              recordFeatureInteraction('usage-tracking')
              openGrokAccounts()
            }}
          >
            {t('auto.components.stats.GrokUsagePane.c3e4f5a6b7', 'Set up in Accounts')}
          </Button>
        </div>
      </div>
    )
  }

  const usedPercent =
    grok?.weekly && typeof grok.weekly.usedPercent === 'number'
      ? Math.round(grok.weekly.usedPercent)
      : null
  const remainingPercent =
    usedPercent !== null ? Math.max(0, Math.min(100, 100 - usedPercent)) : null
  const sessionUsedPct =
    grok?.session && typeof grok.session.usedPercent === 'number'
      ? Math.round(grok.session.usedPercent)
      : null
  const monthlyUsedPct =
    grok?.monthly && typeof grok.monthly.usedPercent === 'number'
      ? Math.round(grok.monthly.usedPercent)
      : null

  const isFetching = isRefreshing || grok?.status === 'fetching'
  const resetCountdown = formatResetCountdown(
    grok?.weekly?.resetsAt,
    grok?.weekly?.resetDescription,
    intlLocale
  )
  const shortReset = formatResetCountdown(
    grok?.weekly?.resetsAt,
    grok?.weekly?.resetDescription,
    intlLocale,
    true
  )
  const statusCapsuleText =
    remainingPercent !== null
      ? `${copy.weeklyCapsulePrefix} ${remainingPercent}%${shortReset ? ` ${shortReset}` : ''}`
      : null

  return (
    <div className="space-y-6" data-testid="grok-usage-pane">
      {grok?.error ? (
        <p role="alert" className="text-xs text-destructive">
          {formatRateLimitUserFacingError(grok.error, t)}
        </p>
      ) : null}

      <UsageHeroBentoSection
        icon={<AgentIcon agent="grok" size={16} />}
        heading="Grok"
        subtitle={grok?.usageMetadata?.authProvenance ?? undefined}
        quotaTitle={copy.weeklyQuota}
        quotaCountdown={resetCountdown}
        heroPercent={remainingPercent}
        heroPrimaryText={remainingPercent !== null ? `${remainingPercent}%` : '—'}
        heroPrimaryUnit={copy.remaining}
        heroSecondaryText={usedPercent !== null ? `${copy.usedPrefix} ${usedPercent}%` : ''}
        triplets={[
          {
            label: copy.sessionQuota,
            value: sessionUsedPct !== null ? `${Math.max(0, 100 - sessionUsedPct)}%` : '—'
          },
          {
            label: copy.weeklyQuota,
            value: remainingPercent !== null ? `${remainingPercent}%` : '—'
          },
          {
            label: copy.last30Days,
            value: monthlyUsedPct !== null ? `${Math.max(0, 100 - monthlyUsedPct)}%` : '—'
          }
        ]}
        accountLabel={copy.account}
        accountTitle={formatPlanTierName(grok, 'Grok CLI')}
        accountMiddleLabel={copy.usedPrefix}
        accountMiddleValue={usedPercent !== null ? `${usedPercent}%` : '—'}
        accountBottomLabel={t(
          'auto.components.stats.GrokUsagePane.f6b7c8d9e0',
          'Billing period reset'
        )}
        accountBottomValue={grok?.weekly?.resetDescription ?? '—'}
        emblemIcon={<AgentIcon agent="grok" size={18} />}
      />

      <div className="grid gap-3 md:grid-cols-2">
        <StatCard
          label={t('auto.components.stats.GrokUsagePane.e5a6b7c8d9', 'Weekly credits used')}
          value={usedPercent !== null ? `${usedPercent}%` : '—'}
          icon={<Sparkles className="size-4" />}
        />
        <StatCard
          label={t('auto.components.stats.GrokUsagePane.f6b7c8d9e0', 'Billing period reset')}
          value={grok?.weekly?.resetDescription ?? '—'}
          icon={<CalendarClock className="size-4" />}
        />
      </div>

      <UsageDashboardFooter
        updatedAt={grok?.updatedAt ?? null}
        intlLocale={intlLocale}
        isRefreshing={isFetching}
        refreshAriaLabel={t('auto.components.stats.GrokUsagePane.i0j1k2l3m4', 'Refresh Grok usage')}
        onRefresh={handleRefresh}
        trailingActions={
          <button
            type="button"
            onClick={openGrokAccounts}
            aria-label={t(
              'auto.components.stats.GrokUsagePane.a7b8c9d0e1',
              'Grok account settings'
            )}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Settings2 className="size-3.5" aria-hidden />
            <span>
              {t('auto.components.stats.GrokUsagePane.a7b8c9d0e1', 'Grok account settings')}
            </span>
            <ExternalLink className="size-3" aria-hidden />
          </button>
        }
        statusCapsuleText={statusCapsuleText}
      />
    </div>
  )
}
