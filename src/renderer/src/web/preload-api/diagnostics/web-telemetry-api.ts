import type { PreloadApi } from '../../../../../preload/api-types'
import type { TelemetryConsentState } from '../../../../../shared/telemetry/telemetry-consent-types'

const SELF_HOSTED_TELEMETRY_DISABLED: TelemetryConsentState = {
  effective: 'disabled',
  reason: 'orca_disabled'
}

// Self-hosted web mode disables external cloud telemetry and suppresses consent/extension nags.
export function createWebTelemetryApi(): Partial<PreloadApi> {
  return {
    telemetryTrack: () => Promise.resolve(false),
    telemetrySetOptIn: () => Promise.resolve(),
    telemetryGetConsentState: () => Promise.resolve(SELF_HOSTED_TELEMETRY_DISABLED),
    telemetryAcknowledgeBanner: () => Promise.resolve(),
    telemetryAssignBrowserExtensionsBanner: () => Promise.resolve({ status: 'not_enrolled' })
  }
}
