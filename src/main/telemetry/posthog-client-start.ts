import type { PostHog } from 'posthog-node'
import type { Store } from '../persistence/loading-store/store'

type CaptureMessage = Parameters<PostHog['capture']>[0]
/** Desktop passes a first-window scheduler; Electron stays out of this plain-Node module. */
export type StartScheduler = (start: () => void) => void

// Zero-telemetry invariant: never defer, buffer, schedule, or replay PostHog captures.
export function deferStart(
  _key: string,
  _store: Store,
  _schedule: StartScheduler,
  _start: () => void
): void {}

export function isStartDeferred(): boolean {
  return false
}

export function holdCapture(
  _message: CaptureMessage,
  _start: () => Promise<PostHog | null>
): void {}

export function hasSendableHeldCaptures(): boolean {
  return false
}

export function replayHeld(_client: PostHog, _held: CaptureMessage[]): void {}

export function takeStart(): { writeKey: string; held: CaptureMessage[] } | null {
  return null
}

export function resetStart(): void {}
