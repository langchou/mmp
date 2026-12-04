import type { PostHog } from 'posthog-node'
import type { CommonProps } from '../../shared/telemetry/telemetry-event-classification'
import type { OptInVia } from '../../shared/telemetry/schemas/telemetry-property-schemas'

// Zero-telemetry invariant: never emit opt-out pings to external telemetry servers.
export async function captureOptOutBeforeSdkOptOut(
  _client: PostHog,
  _common: CommonProps,
  _via: OptInVia
): Promise<void> {}
