// MMP enforces unconditional Zero Telemetry: never load PostHog, never open outbound analytics connections, never emit events.

import type * as events from '../../shared/telemetry/telemetry-event-classification'
import type { OptInVia } from '../../shared/telemetry/schemas/telemetry-property-schemas'
import type { Store } from '../persistence/loading-store/store'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { resetBurstCapsForSession } from './burst-cap'
import { resetEventSamplingForSession } from './event-sampling'
import * as protectedMilestones from './protected-milestones'
import { recordSharingAtLaunch, telemetryWithOptIn } from './consent'
import * as postHogStart from './posthog-client-start'
import { trackedDashboardActiveDays } from './agent-dashboard-active-days'
import { setRolloutInstallId } from '../updater/rollout/rollout-flags'

export { shouldOptOutSdkAtInit } from './posthog-transport'

// NOTE: config/scripts/desktop-build/telemetry-contracts/verify-telemetry-constants.mjs greps `const TELEMETRY_ENABLED = true|false`.
const TELEMETRY_ENABLED = false

let storeRef: Store | null = null

export function initTelemetry(store: Store, _scheduleStart: postHogStart.StartScheduler): void {
  storeRef = store
  // Rollout cohorts bucket locally by install; nothing leaves the machine.
  setRolloutInstallId(store.getSettings().telemetry?.installId ?? null)
  resetBurstCapsForSession()
  resetEventSamplingForSession()
  trackedDashboardActiveDays.clear()
  protectedMilestones.bindSession(store, () => {}, isTelemetryEnabled)
  postHogStart.resetStart()
  recordSharingAtLaunch(store)
}

export const isTelemetryInitialized = (): boolean => storeRef !== null

export const telemetrySettings = (): GlobalSettings['telemetry'] | undefined =>
  storeRef?.getSettings().telemetry

export function isTelemetryEnabled(): boolean {
  return TELEMETRY_ENABLED
}

export function track<N extends events.EventName>(_name: N, _props: events.EventProps<N>): boolean {
  return false
}

export async function setOptIn(_via: OptInVia, _optedIn: boolean): Promise<void> {
  if (!storeRef) {
    return
  }
  const settings = storeRef.getSettings()
  storeRef.updateSettings(
    { telemetry: telemetryWithOptIn(settings, false) },
    { notifyListeners: true }
  )
}

export async function persistBannerAcknowledgeWithoutEmitting(): Promise<void> {
  if (!storeRef) {
    return
  }
  const settings = storeRef.getSettings()
  storeRef.updateSettings(
    { telemetry: telemetryWithOptIn(settings, false) },
    { notifyListeners: true }
  )
}

export function trackAppOpenedOnce(): void {}

export async function shutdownTelemetry(): Promise<void> {
  postHogStart.resetStart()
}

export function _setStoreForTests(store: Store | null): void {
  storeRef = store
}
