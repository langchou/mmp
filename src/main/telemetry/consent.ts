// MMP enforces unconditional Zero Telemetry; consent always resolves disabled and never persists opt-in.

import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { TelemetryConsentState } from '../../shared/telemetry/telemetry-consent-types'
import type { Store } from '../persistence/loading-store/store'
import { shiftDay } from '../usage/reporting/range-query/usage-calendar-range'

// Retain shared IPC union re-export to preserve main callers.
export type ConsentState = TelemetryConsentState

const ZERO_TELEMETRY_CONSENT: ConsentState = {
  effective: 'disabled',
  reason: 'orca_disabled'
}

/** Zero-telemetry builds lock sharing off unconditionally so consent-change paths never re-enable transmission. */
export function isConsentEnvOverridden(): boolean {
  return true
}

export function resolveConsent(_settings: GlobalSettings): ConsentState {
  return ZERO_TELEMETRY_CONSENT
}

/** Keeps install identity intact while forcing persisted telemetry opt-in off. */
export function telemetryWithOptIn(
  settings: GlobalSettings,
  _optedIn: boolean,
  _now = new Date()
): NonNullable<GlobalSettings['telemetry']> {
  return {
    ...(settings.telemetry ?? { installId: '', existedBeforeTelemetryRelease: true }),
    optedIn: false,
    sharingWasOff: true
  }
}

/** Ensures legacy profiles settle to optedIn: false and sharingWasOff: true on launch without showing consent banners. */
export function telemetryAtLaunch(
  settings: GlobalSettings,
  _now = new Date()
): NonNullable<GlobalSettings['telemetry']> | null {
  const telemetry = settings.telemetry
  if (!telemetry) {
    return null
  }
  if (telemetry.optedIn === false && telemetry.sharingWasOff === true) {
    return null
  }
  return { ...telemetry, optedIn: false, sharingWasOff: true }
}

export function recordSharingAtLaunch(store: Store): void {
  try {
    const telemetry = telemetryAtLaunch(store.getSettings())
    if (telemetry) {
      store.updateSettings({ telemetry })
    }
  } catch (err) {
    console.warn('[telemetry] failed to record sharing state at launch', err)
  }
}

/** Days up to the one sharing last turned back on may hold activity from while it was off; they are never sent.
 *  Day strings may be local or UTC and zones can change, so one day of margin covers the shift. */
export function isBeforeSharingResumed(
  telemetry: GlobalSettings['telemetry'] | undefined,
  day: string
): boolean {
  const resumedDay = telemetry?.sharingResumedDay
  return resumedDay !== undefined && day <= shiftDay(resumedDay, 1)
}
