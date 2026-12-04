import { useSyncExternalStore } from 'react'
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
let currentMmpServerAuthHandle: MmpServerAuthHandle | null = null
const authHandleListeners = new Set<() => void>()
const sessionExpiredListeners = new Set<() => void>()

export type MmpServerAuthHandle = {
  readonly status: ServerAuthStatus | null
  logout: () => Promise<void>
  rebootstrap: () => Promise<void>
}

type ServerAuthWindow = Window & {
  __MMP_SERVER_AUTH__?: MmpServerAuthHandle
}

function notifyAuthHandleListeners(): void {
  for (const listener of authHandleListeners) {
    listener()
  }
}

export function getMmpServerAuthHandle(): MmpServerAuthHandle | null {
  if (currentMmpServerAuthHandle !== null) {
    return currentMmpServerAuthHandle
  }
  if (typeof window !== 'undefined') {
    return (window as ServerAuthWindow).__MMP_SERVER_AUTH__ ?? null
  }
  return null
}

export function subscribeMmpServerAuth(listener: () => void): () => void {
  authHandleListeners.add(listener)
  return () => {
    authHandleListeners.delete(listener)
  }
}

export function useMmpServerAuth(): MmpServerAuthHandle | null {
  return useSyncExternalStore(subscribeMmpServerAuth, getMmpServerAuthHandle, () => null)
}

export function installMmpServerAuthHandle(handle: MmpServerAuthHandle): void {
  currentMmpServerAuthHandle = handle
  if (typeof window !== 'undefined') {
    ;(window as ServerAuthWindow).__MMP_SERVER_AUTH__ = handle
  }
  notifyAuthHandleListeners()
}

export function clearMmpServerAuthHandle(): void {
  currentMmpServerAuthHandle = null
  if (typeof window !== 'undefined') {
    delete (window as ServerAuthWindow).__MMP_SERVER_AUTH__
  }
  notifyAuthHandleListeners()
}

export function isServerFirstActive(): boolean {
  if (
    typeof globalThis === 'undefined' ||
    !(globalThis as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__
  ) {
    return false
  }
  return getMmpServerAuthHandle()?.status?.enabled === true
}

export function subscribeMmpServerSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener)
  return () => {
    sessionExpiredListeners.delete(listener)
  }
}

export function notifyMmpServerSessionExpired(): void {
  for (const listener of sessionExpiredListeners) {
    listener()
  }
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
