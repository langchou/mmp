import {
  parseWebPairingInput,
  readPairingInputFromLocation,
  type WebPairingOffer
} from '../pairing/web-pairing'
import {
  createStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment,
  type StoredWebRuntimeEnvironment
} from '../pairing/web-runtime-environment'
import type { ServerAuthBootstrapResult, ServerAuthStatus } from './server-auth-client'

const SESSION_BOOTSTRAP_SYNC_KEY = 'mmp.serverFirst.bootstrappedSession.v1'

let inMemorySyncedSessionMarker: string | null = null

export type MmpServerAuthHandle = {
  readonly status: ServerAuthStatus | null
  logout: () => Promise<void>
  rebootstrap: () => Promise<void>
}

type ServerAuthWindow = Window & {
  __MMP_SERVER_AUTH__?: MmpServerAuthHandle
}

export function installMmpServerAuthHandle(handle: MmpServerAuthHandle): void {
  ;(window as ServerAuthWindow).__MMP_SERVER_AUTH__ = handle
}

export function clearMmpServerAuthHandle(): void {
  delete (window as ServerAuthWindow).__MMP_SERVER_AUTH__
}

export function parseBootstrapOfferUrl(offerUrl: string): WebPairingOffer | null {
  const trimmed = offerUrl.trim()
  if (!trimmed) {
    return null
  }
  const direct = parseWebPairingInput(trimmed)
  if (direct) {
    return direct
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed)
      const extracted = readPairingInputFromLocation({
        search: parsedUrl.search,
        hash: parsedUrl.hash
      })
      return extracted ? parseWebPairingInput(extracted) : null
    } catch {
      return null
    }
  }
  return null
}

export function storedEnvironmentMatchesOrigin(
  environment: StoredWebRuntimeEnvironment | null,
  locationLike: Pick<Location, 'protocol' | 'host'>
): boolean {
  if (!environment) {
    return false
  }
  const endpointEntry =
    environment.endpoints.find((entry) => entry.id === environment.preferredEndpointId) ??
    environment.endpoints[0]
  if (!endpointEntry?.endpoint) {
    return false
  }
  try {
    const endpointUrl = new URL(endpointEntry.endpoint)
    if (endpointUrl.host !== locationLike.host) {
      return false
    }
    if (locationLike.protocol === 'https:') {
      return endpointUrl.protocol === 'wss:'
    }
    return endpointUrl.protocol === 'ws:' || endpointUrl.protocol === 'wss:'
  } catch {
    return false
  }
}

function buildSessionSyncMarker(origin: string, username?: string): string {
  return `${origin}::${username ?? ''}`
}

export function isServerBootstrapSyncedForSession(origin: string, username?: string): boolean {
  const expected = buildSessionSyncMarker(origin, username)
  try {
    const stored = window.sessionStorage.getItem(SESSION_BOOTSTRAP_SYNC_KEY)
    if (stored !== null) {
      return stored === expected
    }
  } catch {
    // Restricted storage contexts fall back to the in-memory marker.
  }
  return inMemorySyncedSessionMarker === expected
}

export function markServerBootstrapSyncedForSession(origin: string, username?: string): void {
  const marker = buildSessionSyncMarker(origin, username)
  inMemorySyncedSessionMarker = marker
  try {
    window.sessionStorage.setItem(SESSION_BOOTSTRAP_SYNC_KEY, marker)
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

export function clearServerBootstrapSessionSync(): void {
  inMemorySyncedSessionMarker = null
  try {
    window.sessionStorage.removeItem(SESSION_BOOTSTRAP_SYNC_KEY)
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

export function shouldBootstrapServerRuntime(args: {
  storedEnvironment: StoredWebRuntimeEnvironment | null
  location: Pick<Location, 'origin' | 'protocol' | 'host'>
  username?: string
  force?: boolean
}): boolean {
  if (args.force) {
    return true
  }
  if (!storedEnvironmentMatchesOrigin(args.storedEnvironment, args.location)) {
    return true
  }
  return !isServerBootstrapSyncedForSession(args.location.origin, args.username)
}

export function applyServerBootstrapResult(
  result: ServerAuthBootstrapResult,
  previousEnvironment: StoredWebRuntimeEnvironment | null,
  fallbackServerName?: string
): StoredWebRuntimeEnvironment {
  const offer = parseBootstrapOfferUrl(result.offerUrl)
  if (!offer) {
    throw new Error('Server returned a runtime pairing offer that could not be parsed.')
  }
  if (offer.scope === 'mobile') {
    throw new Error('Server returned a mobile-only pairing offer instead of a runtime offer.')
  }
  const environment = createStoredWebRuntimeEnvironment({
    name: result.serverName || fallbackServerName || 'MMP Server',
    offer,
    previousEnvironment
  })
  saveStoredWebRuntimeEnvironment(environment)
  return environment
}
