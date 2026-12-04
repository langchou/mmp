import type { EventProps } from '../../../../shared/telemetry/telemetry-event-classification'

// Zero-telemetry invariant: browser extension banner and store events are strict no-ops.
export function trackBrowserExtensionsBannerAction(
  _action: EventProps<'browser_extensions_banner_action'>['action']
): void {}

export function trackBrowserExtensionsWebStoreOpened(
  _source: EventProps<'browser_extensions_web_store_opened'>['source']
): void {}
