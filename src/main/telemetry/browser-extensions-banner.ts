import { createHash } from 'node:crypto'
import type { Store } from '../persistence/loading-store/store'
import type {
  BrowserExtensionsBanner,
  BrowserExtensionsBannerAssignmentReply
} from '../../shared/browser/extensions/browser-extensions-banner'

const BANNERS = [
  'none',
  'none',
  'plain_bring',
  'colored_bring',
  'plain_everyday',
  'colored_everyday'
] as const satisfies readonly BrowserExtensionsBanner[]

export function initBrowserExtensionsBanner(_store: Store): void {}

export function browserExtensionsBannerForInstall(installId: string): BrowserExtensionsBanner {
  const bucket =
    createHash('sha256').update(`browser-extensions-banner:${installId}`).digest().readUInt32BE(0) %
    BANNERS.length
  return BANNERS[bucket]
}

// Zero-telemetry invariant: never enroll in telemetry-gated banner experiments or emit extension usage pings.
export function assignBrowserExtensionsBanner(): Promise<BrowserExtensionsBannerAssignmentReply> {
  return Promise.resolve({ status: 'not_enrolled' })
}

export function recordBrowserExtensionInstalled(_source: 'web_store' | 'unpacked'): void {}

export function recordBrowserExtensionUsed(): void {}
