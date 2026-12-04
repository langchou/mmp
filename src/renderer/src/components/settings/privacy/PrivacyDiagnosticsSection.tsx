import { HardDrive } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { PRIVACY_SETTING_ANCHORS } from './privacy-search'

// Zero-telemetry invariant: diagnostics stay local-only; external support upload controls are removed.
export function PrivacyDiagnosticsSection(): React.JSX.Element {
  const t = useTranslate()

  return (
    <div
      id={PRIVACY_SETTING_ANCHORS.diagnostics}
      data-settings-row=""
      className="flex flex-wrap items-center justify-between gap-4 py-3.5"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/75 text-muted-foreground">
          <HardDrive className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium text-foreground">
            {t('mmp.privacy.crashTitle', 'Crash dumps & diagnostic logs')}
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            {t(
              'mmp.privacy.crashDescription',
              'Crash recovery files and diagnostic traces stay strictly on this host for local troubleshooting. External upload endpoints are disabled.'
            )}
          </p>
        </div>
      </div>
      <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-secondary/75 px-3 py-1 text-xs font-medium text-foreground">
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
        />
        {t('mmp.privacy.crashBadge', 'Local only')}
      </span>
    </div>
  )
}
