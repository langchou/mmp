import { useState } from 'react'
import { ShieldAlert, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { readWebDeviceKeySupport } from '../runtime/security/web-device-key-support'
import { webPairingSecurityGuidance } from './web-pairing-security-guidance'
import { readStoredWebRuntimeEnvironment } from './web-runtime-environment'

/** A small corner notice while this browser holds its pairing in a weaker form. */
export function WebPairingSecurityNotice(): React.JSX.Element | null {
  const t = useTranslate()
  const [hidden, setHidden] = useState(false)
  const guidance = webPairingSecurityGuidance(
    readWebDeviceKeySupport(),
    readStoredWebRuntimeEnvironment(),
    t
  )
  if (hidden || !guidance) {
    return null
  }
  return (
    <div
      role="status"
      className="mmp-bento-card fixed right-4 bottom-4 z-50 flex max-w-sm items-start gap-2.5 rounded-2xl border border-border bg-card/95 p-3.5 text-xs leading-5 text-muted-foreground shadow-floating"
    >
      <ShieldAlert size={15} className="mt-0.5 shrink-0 text-foreground" aria-hidden />
      <p className="min-w-0 flex-1">{guidance}</p>
      <button
        type="button"
        onClick={() => setHidden(true)}
        aria-label={t('auto.web.pairingSecurity.hide', 'Hide')}
        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/80 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  )
}
