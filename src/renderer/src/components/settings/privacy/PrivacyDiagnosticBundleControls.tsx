import type {
  DiagnosticsBundlePayload,
  DiagnosticsStatusPayload
} from '../../../../../preload/api/diagnostics/telemetry-api'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'

// Zero-telemetry invariant: never render support upload actions.
export function PrivacyDiagnosticBundleControls(_props: {
  readonly status: DiagnosticsStatusPayload | null
  readonly bundle: DiagnosticsBundlePayload | null
  readonly previewOpened: boolean
  readonly ticketId: string | null
  readonly collecting: boolean
  readonly openingPreview: boolean
  readonly uploading: boolean
  readonly discarding: boolean
  readonly copyingTicket: boolean
  readonly deletingTicket: boolean
  readonly onCollect: () => Promise<void>
  readonly onOpenPreview: () => Promise<void>
  readonly onUpload: () => Promise<void>
  readonly onDiscard: () => Promise<void>
  readonly onCopyTicket: () => Promise<void>
  readonly onDeleteUploadedBundle: () => Promise<void>
  readonly onDismissTicket: () => void
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-secondary/75 px-3 py-1 text-xs font-medium text-foreground">
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
      />
      {t('mmp.privacy.crashBadge', 'Local only')}
    </span>
  )
}

export function getDiagnosticBundleDescription(
  _state: {
    readonly bundle: DiagnosticsBundlePayload | null
    readonly previewOpened: boolean
    readonly ticketId: string | null
  },
  t: Translate = translate
): string {
  return t(
    'mmp.privacy.crashDescription',
    'Crash recovery files and diagnostic traces stay strictly on this host for local troubleshooting. External upload endpoints are disabled.'
  )
}
