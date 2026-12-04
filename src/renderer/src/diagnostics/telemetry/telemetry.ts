// Zero-telemetry invariant: renderer telemetry helpers are unconditional zero-network, zero-IPC no-ops.

import type {
  EventName,
  EventProps
} from '../../../../shared/telemetry/telemetry-event-classification'
import type { TelemetryConsentState } from '../../../../shared/telemetry/telemetry-consent-types'

import '../../../../shared/agent-status/identity/agent-kind'

// Self-hosted MMP build does not link to upstream hosted telemetry docs.
export const PRIVACY_URL = ''

const ZERO_TELEMETRY_CONSENT: TelemetryConsentState = {
  effective: 'disabled',
  reason: 'orca_disabled'
}

export function recordAdmittedTerminalUserInput(): void {}

export function track<N extends EventName>(_name: N, _props: EventProps<N>): void {}

export function trackWithResult<N extends EventName>(
  _name: N,
  _props: EventProps<N>
): Promise<boolean | void> {
  return Promise.resolve(false)
}

export function setOptIn(_optedIn: boolean): Promise<void> {
  return Promise.resolve()
}

export async function getConsentState(): Promise<TelemetryConsentState> {
  return ZERO_TELEMETRY_CONSENT
}

export function acknowledgeBanner(): Promise<void> {
  return Promise.resolve()
}
