import { arch as osArch, platform as osPlatform, release as osRelease } from 'node:os'
import type * as PostHogSdk from 'posthog-node'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { CommonProps, EventName } from '../../shared/telemetry/telemetry-event-classification'
import type { ConsentState } from './consent'

export const POSTHOG_FLUSH_AT = 20
export const POSTHOG_FLUSH_INTERVAL_MS = 10_000

export function buildCommonProps(
  installId: string,
  sid: string,
  channel: 'stable' | 'rc'
): CommonProps {
  return {
    app_version: getAppEnvironment().getVersion(),
    platform: osPlatform(),
    arch: osArch(),
    os_release: osRelease(),
    install_id: installId,
    session_id: sid,
    orca_channel: channel
  }
}

export function waitForCaptureEnqueue(
  _client: PostHogSdk.PostHog,
  _event: EventName,
  _uuid: string
): Promise<boolean> {
  return Promise.resolve(false)
}

export function shouldOptOutSdkAtInit(_consent: ConsentState): boolean {
  return true
}

// Zero-telemetry invariant: never import or initialize the PostHog SDK.
export function loadPostHogSdk(): Promise<void> {
  return Promise.resolve()
}

export const isPostHogSdkLoaded = (): boolean => false

export function createPostHogClient(_writeKey: string, _consent: ConsentState): PostHogSdk.PostHog {
  throw new Error('Telemetry transport is permanently disabled (Zero Telemetry)')
}
