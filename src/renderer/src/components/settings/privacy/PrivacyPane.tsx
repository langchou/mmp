import { Lock, Server, ShieldCheck, ShieldOff } from 'lucide-react'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { TelemetryConsentState } from '../../../../../shared/telemetry/telemetry-consent-types'
import { PrivacyDiagnosticsSection } from './PrivacyDiagnosticsSection'
import { PRIVACY_SETTING_ANCHORS } from './privacy-search'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../section-layout/SettingsGroup'

export type EnvBlockedReason = 'do_not_track' | 'orca_disabled' | 'ci'
export type BlockedReason = { kind: 'env'; reason: EnvBlockedReason }

type PrivacyPaneProps = {
  settings: GlobalSettings
}

export function isEnvBlocked(consent: TelemetryConsentState | null): consent is {
  effective: 'disabled'
  reason: EnvBlockedReason
} {
  return (
    consent?.effective === 'disabled' &&
    (consent.reason === 'do_not_track' ||
      consent.reason === 'orca_disabled' ||
      consent.reason === 'ci')
  )
}

export function envVarNameForReason(reason: EnvBlockedReason): string {
  if (reason === 'do_not_track') {
    return 'DO_NOT_TRACK'
  }
  if (reason === 'orca_disabled') {
    return 'ORCA_TELEMETRY_DISABLED'
  }
  return 'CI'
}

export function computeBlockedReason(consent: TelemetryConsentState | null): BlockedReason | null {
  if (isEnvBlocked(consent)) {
    return { kind: 'env', reason: consent.reason }
  }
  return null
}

export function PrivacyPane({ settings: _settings }: PrivacyPaneProps): React.JSX.Element {
  const t = useTranslate()

  return (
    <div className="space-y-6">
      <section
        id={PRIVACY_SETTING_ANCHORS.overview}
        aria-label={t('mmp.privacy.heroTitle', 'Zero Telemetry Enforced')}
        className="mmp-bento-card p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-status-success-border bg-status-success-background text-status-success">
              <ShieldCheck className="size-5" />
            </span>
            <div className="min-w-0 space-y-1">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                {t('mmp.privacy.heroTitle', 'Zero Telemetry Enforced')}
              </h3>
              <p className="text-xs leading-5 text-muted-foreground">
                {t(
                  'mmp.privacy.heroDescription',
                  'MMP runs strictly in self-hosted, local-only mode. No usage analytics, telemetry pings, or crash reports are ever transmitted to external servers.'
                )}
              </p>
            </div>
          </div>

          <span className="mmp-status-capsule inline-flex shrink-0 items-center gap-2 px-3 py-1.5 text-xs font-medium text-foreground">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
            />
            {t('mmp.privacy.heroBadge', 'Zero Telemetry · Active')}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <GuaranteeTile
            icon={<ShieldOff className="size-4 text-status-success" />}
            title={t('mmp.privacy.guaranteeAnalyticsTitle', 'No external analytics')}
            description={t(
              'mmp.privacy.guaranteeAnalyticsDescription',
              'PostHog and product analytics transports are stripped from runtime execution. Zero heartbeats, usage pings, or tracking beacons.'
            )}
          />
          <GuaranteeTile
            icon={<Lock className="size-4 text-status-success" />}
            title={t('mmp.privacy.guaranteeCrashTitle', 'No crash or log uploads')}
            description={t(
              'mmp.privacy.guaranteeCrashDescription',
              'Minidumps, traces, and diagnostic bundles never leave your machine. Outbound crash and support uploads are blocked.'
            )}
          />
          <GuaranteeTile
            icon={<Server className="size-4 text-status-success" />}
            title={t('mmp.privacy.guaranteeLocalTitle', 'Self-hosted data sovereignty')}
            description={t(
              'mmp.privacy.guaranteeLocalDescription',
              'Prompts, repositories, credentials, and cluster metadata remain exclusively within your own Master and Worker nodes.'
            )}
          />
        </div>
      </section>

      <SettingsGroup
        title={t('mmp.privacy.policyGroupTitle', 'Privacy & Data Boundary')}
        description={t(
          'mmp.privacy.policyGroupDescription',
          'Runtime privacy invariants enforced across desktop, server, and worker processes.'
        )}
      >
        <div
          id={PRIVACY_SETTING_ANCHORS.usageData}
          data-settings-row=""
          className="flex flex-wrap items-center justify-between gap-4 py-3.5"
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/75 text-muted-foreground">
              <ShieldOff className="size-4" />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-foreground">
                {t('mmp.privacy.analyticsTitle', 'Usage analytics & telemetry')}
              </p>
              <p className="text-xs leading-5 text-muted-foreground">
                {t(
                  'mmp.privacy.analyticsDescription',
                  'Analytics SDKs such as PostHog are permanently disabled at build and runtime. Saved settings or environment flags cannot re-enable tracking.'
                )}
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-status-success-border bg-status-success-background px-3 py-1 text-xs font-medium text-foreground">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
            />
            {t('mmp.privacy.analyticsBadge', 'Disabled · 0 Requests')}
          </span>
        </div>

        <PrivacyDiagnosticsSection />

        <div
          data-settings-row=""
          className="flex flex-wrap items-center justify-between gap-4 py-3.5"
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/75 text-muted-foreground">
              <Server className="size-4" />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-foreground">
                {t('mmp.privacy.selfHostedTitle', 'Local-first storage & control plane')}
              </p>
              <p className="text-xs leading-5 text-muted-foreground">
                {t(
                  'mmp.privacy.selfHostedDescription',
                  'All runtime state, settings, and workspace sessions are stored locally on your infrastructure with zero third-party cloud dependency.'
                )}
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-secondary/75 px-3 py-1 text-xs font-medium text-foreground">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
            />
            {t('mmp.privacy.selfHostedBadge', 'Self-hosted · Local-only')}
          </span>
        </div>
      </SettingsGroup>
    </div>
  )
}

function GuaranteeTile({
  icon,
  title,
  description
}: {
  readonly icon: React.ReactNode
  readonly title: string
  readonly description: string
}): React.JSX.Element {
  return (
    <div className="rounded-xl border border-border bg-secondary/50 p-4">
      <div className="flex items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-status-success-border bg-status-success-background">
          {icon}
        </span>
        <p className="text-sm font-medium text-foreground">{title}</p>
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{description}</p>
    </div>
  )
}
