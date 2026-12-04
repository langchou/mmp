import {
  pairedRuntimeConnectionFromOffer,
  type PairedRuntimeConnection
} from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import type { PublicKnownRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  RuntimeHostDescriptorSchema,
  type RuntimeHostDescriptor
} from '../../../../shared/remote-runtime/host-status/runtime-host-descriptor'
import { classifyRuntimeHostRePair } from '../../../../shared/remote-runtime/host-status/runtime-host-pairing-identity'
import type { WebPairingOffer } from './web-pairing'
import { readWebDeviceKeySupport } from '../runtime/security/web-device-key-support'
import { MIGRATED_DEVICE_TOKEN_PREFIX } from '../runtime/security/web-runtime-credential-source'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { translate } from '@/i18n/i18n'

export type StoredWebRuntimeEnvironment = Omit<PublicKnownRuntimeEnvironment, 'endpoints'> & {
  compatibleEnvironmentIds?: string[]
  hostDescriptor?: RuntimeHostDescriptor
  sessionOnly?: true
  endpoints: {
    id: string
    kind: 'websocket'
    label: string
    endpoint: string
    deviceToken: string
    publicKeyB64: string
  }[]
}

export const CLUSTER_WORKER_ENVIRONMENT_ID_PREFIX = 'cluster-worker-'
const ENVIRONMENT_STORAGE_KEY = 'orca.web.runtimeEnvironment.v1'
const SECONDARY_ENVIRONMENTS_STORAGE_KEY = 'mmp.web.workerRuntimeEnvironments.v1'

let sessionEnvironment: StoredWebRuntimeEnvironment | null = null
const sessionSecondaryEnvironments = new Map<string, StoredWebRuntimeEnvironment>()

export const clusterWorkerEnvironmentId = (workerId: string): string =>
  `${CLUSTER_WORKER_ENVIRONMENT_ID_PREFIX}${workerId}`

function isStoredWebRuntimeEnvironmentShape(raw: unknown): raw is StoredWebRuntimeEnvironment {
  return Boolean(
    raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    'id' in raw &&
    typeof raw.id === 'string' &&
    raw.id &&
    'name' in raw &&
    typeof raw.name === 'string' &&
    raw.name &&
    'endpoints' in raw &&
    Array.isArray(raw.endpoints) &&
    raw.endpoints.length > 0
  )
}

function parseStoredEnvironmentRecord(raw: unknown): StoredWebRuntimeEnvironment | null {
  if (!isStoredWebRuntimeEnvironmentShape(raw)) {
    return null
  }
  const parsed = raw
  const compatibleEnvironmentIds = Array.isArray(parsed.compatibleEnvironmentIds)
    ? parsed.compatibleEnvironmentIds.filter((id): id is string => typeof id === 'string')
    : []
  const pairedDeviceId =
    typeof parsed.pairedDeviceId === 'string' ? parsed.pairedDeviceId.trim() : ''
  const hostDescriptor = RuntimeHostDescriptorSchema.safeParse(parsed.hostDescriptor).data
  const { compatibleEnvironmentIds: _a, pairedDeviceId: _b, hostDescriptor: _c, ...rest } = parsed
  return {
    ...rest,
    ...(pairedDeviceId ? { pairedDeviceId } : {}),
    ...(compatibleEnvironmentIds.length > 0 ? { compatibleEnvironmentIds } : {}),
    ...(hostDescriptor ? { hostDescriptor } : {})
  }
}

export function readStoredWebRuntimeEnvironment(): StoredWebRuntimeEnvironment | null {
  if (sessionEnvironment) {
    return sessionEnvironment
  }
  const raw = window.localStorage.getItem(ENVIRONMENT_STORAGE_KEY)
  try {
    return raw ? parseStoredEnvironmentRecord(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function saveStoredWebRuntimeEnvironment(environment: StoredWebRuntimeEnvironment): void {
  if (environment.sessionOnly) {
    sessionEnvironment = environment
    window.localStorage.removeItem(ENVIRONMENT_STORAGE_KEY)
    return
  }
  sessionEnvironment = null
  const stored = readStoredWebRuntimeEnvironment()
  if (stored?.id === environment.id && pairingRevision(stored) > pairingRevision(environment)) {
    return
  }
  window.localStorage.setItem(
    ENVIRONMENT_STORAGE_KEY,
    JSON.stringify(keepMigratedPlaceholders(environment, stored))
  )
}

function readPersistedSecondaryList(): StoredWebRuntimeEnvironment[] {
  const raw = window.localStorage.getItem(SECONDARY_ENVIRONMENTS_STORAGE_KEY)
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed)
      ? parsed
          .map(parseStoredEnvironmentRecord)
          .filter((e): e is StoredWebRuntimeEnvironment => e !== null)
      : []
  } catch {
    return []
  }
}

function writePersistedSecondaryList(environments: readonly StoredWebRuntimeEnvironment[]): void {
  if (environments.length === 0) {
    window.localStorage.removeItem(SECONDARY_ENVIRONMENTS_STORAGE_KEY)
    return
  }
  window.localStorage.setItem(SECONDARY_ENVIRONMENTS_STORAGE_KEY, JSON.stringify(environments))
}

export function readStoredSecondaryWebRuntimeEnvironments(): StoredWebRuntimeEnvironment[] {
  const byId = new Map<string, StoredWebRuntimeEnvironment>(
    readPersistedSecondaryList().map((env) => [env.id, env])
  )
  for (const [id, env] of sessionSecondaryEnvironments) {
    byId.set(id, env)
  }
  return Array.from(byId.values())
}

export function saveStoredSecondaryWebRuntimeEnvironment(
  environment: StoredWebRuntimeEnvironment
): void {
  if (environment.sessionOnly) {
    sessionSecondaryEnvironments.set(environment.id, environment)
    writePersistedSecondaryList(readPersistedSecondaryList().filter((e) => e.id !== environment.id))
    return
  }
  sessionSecondaryEnvironments.delete(environment.id)
  const persisted = readPersistedSecondaryList()
  const existing = persisted.find((e) => e.id === environment.id) ?? null
  if (existing && pairingRevision(existing) > pairingRevision(environment)) {
    return
  }
  writePersistedSecondaryList([
    ...persisted.filter((e) => e.id !== environment.id),
    keepMigratedPlaceholders(environment, existing)
  ])
}

export function removeStoredSecondaryWebRuntimeEnvironment(environmentId: string): void {
  sessionSecondaryEnvironments.delete(environmentId)
  writePersistedSecondaryList(readPersistedSecondaryList().filter((e) => e.id !== environmentId))
}

export function clearStoredSecondaryWebRuntimeEnvironments(): void {
  sessionSecondaryEnvironments.clear()
  window.localStorage.removeItem(SECONDARY_ENVIRONMENTS_STORAGE_KEY)
}

function keepMigratedPlaceholders(
  next: StoredWebRuntimeEnvironment,
  stored: StoredWebRuntimeEnvironment | null
): StoredWebRuntimeEnvironment {
  if (!stored || stored.id !== next.id || pairingRevision(stored) !== pairingRevision(next)) {
    return next
  }
  return {
    ...next,
    endpoints: next.endpoints.map((ep) => {
      const token = stored.endpoints.find((e) => e.id === ep.id)?.deviceToken
      return token?.startsWith(MIGRATED_DEVICE_TOKEN_PREFIX) ? { ...ep, deviceToken: token } : ep
    })
  }
}

const pairingRevision = (env: StoredWebRuntimeEnvironment): number =>
  env.pairingRevision ?? env.createdAt

export function clearStoredWebRuntimeEnvironment(): void {
  sessionEnvironment = null
  window.localStorage.removeItem(ENVIRONMENT_STORAGE_KEY)
}

export function createStoredWebRuntimeEnvironment(args: {
  id?: string
  name: string
  offer: WebPairingOffer
  previousEnvironment?: StoredWebRuntimeEnvironment | null
  connectionDependency?: 'ssh-tunnel'
}): StoredWebRuntimeEnvironment {
  const prev = args.previousEnvironment
  const match = prev
    ? classifyRuntimeHostRePair(
        { publicKeys: prev.endpoints.map((e) => e.publicKeyB64), pin: prev.hostDescriptor },
        args.offer
      )
    : { kind: 'different-host' as const }
  const sameHost = match.kind === 'same-host' ? prev : null
  const id = args.id ?? sameHost?.id ?? `web-${createBrowserUuid()}`
  const now = Date.now()
  const pin = match.kind === 'same-host' ? match.pin : args.offer.hostDescriptor
  const compatible = sameHost?.compatibleEnvironmentIds ?? []
  const revisionBase = sameHost ?? (prev?.id === id ? prev : null)
  return {
    id,
    name: args.name.trim() || 'Orca Server',
    createdAt: sameHost?.createdAt ?? now,
    updatedAt: now,
    ...(revisionBase ? { pairingRevision: Math.max(now, pairingRevision(revisionBase) + 1) } : {}),
    lastUsedAt: null,
    runtimeId: null,
    ...(args.offer.pairedDeviceId ? { pairedDeviceId: args.offer.pairedDeviceId } : {}),
    ...(args.connectionDependency ? { connectionDependency: args.connectionDependency } : {}),
    ...(compatible.length > 0 ? { compatibleEnvironmentIds: compatible } : {}),
    ...(pin ? { hostDescriptor: pin } : {}),
    ...(readWebDeviceKeySupport() === 'session-no-ed25519' ? { sessionOnly: true as const } : {}),
    preferredEndpointId: `ws-${id}`,
    endpoints: [
      {
        id: `ws-${id}`,
        kind: 'websocket',
        label: translate('auto.web.web.runtime.environment.07f788de83', 'WebSocket'),
        endpoint: args.offer.endpoint,
        deviceToken: args.offer.deviceToken,
        publicKeyB64: args.offer.publicKeyB64
      }
    ]
  }
}

export const createClusterWorkerWebRuntimeEnvironment = (args: {
  workerId: string
  name: string
  offer: WebPairingOffer
  previousEnvironment?: StoredWebRuntimeEnvironment | null
}): StoredWebRuntimeEnvironment =>
  createStoredWebRuntimeEnvironment({ ...args, id: clusterWorkerEnvironmentId(args.workerId) })

export function redactStoredWebRuntimeEnvironment(
  environment: StoredWebRuntimeEnvironment
): PublicKnownRuntimeEnvironment {
  const {
    compatibleEnvironmentIds: _a,
    hostDescriptor: _b,
    sessionOnly: _c,
    ...publicEnv
  } = environment
  return {
    ...publicEnv,
    endpoints: environment.endpoints.map(({ deviceToken: _t, publicKeyB64: _k, ...rest }) => rest)
  }
}

export function getPreferredWebRuntimeConnection(
  environment: StoredWebRuntimeEnvironment
): PairedRuntimeConnection {
  const ep =
    environment.endpoints.find((e) => e.id === environment.preferredEndpointId) ??
    environment.endpoints[0]
  if (!ep) {
    throw new Error('No runtime endpoint is stored for this web client.')
  }
  return pairedRuntimeConnectionFromOffer({
    endpoint: ep.endpoint,
    deviceToken: ep.deviceToken,
    publicKeyB64: ep.publicKeyB64,
    pairedDeviceId: environment.pairedDeviceId
  })
}

function persistEnvironment(
  next: StoredWebRuntimeEnvironment,
  secondary?: boolean
): StoredWebRuntimeEnvironment {
  ;(secondary ? saveStoredSecondaryWebRuntimeEnvironment : saveStoredWebRuntimeEnvironment)(next)
  return next
}

export const updateStoredEnvironmentRuntimeId = (
  environment: StoredWebRuntimeEnvironment,
  runtimeId: string | null,
  pairedDeviceId?: string,
  options?: { secondary?: boolean }
): StoredWebRuntimeEnvironment =>
  persistEnvironment(
    {
      ...environment,
      runtimeId,
      ...(pairedDeviceId ? { pairedDeviceId } : {}),
      updatedAt: Date.now(),
      lastUsedAt: Date.now()
    },
    options?.secondary
  )

export const isMixedContentWebSocket = (endpoint: string): boolean =>
  window.location.protocol === 'https:' && endpoint.startsWith('ws://')

export const replaceStoredTokenWithDeviceKey = (
  environment: StoredWebRuntimeEnvironment,
  deviceId: string,
  options?: { secondary?: boolean }
): StoredWebRuntimeEnvironment =>
  persistEnvironment(
    {
      ...environment,
      endpoints: environment.endpoints.map((ep) => ({
        ...ep,
        deviceToken: `${MIGRATED_DEVICE_TOKEN_PREFIX}${deviceId}`
      }))
    },
    options?.secondary
  )
