import type {
  RuntimeHostStatusResponse,
  RuntimeHostStatusSnapshot
} from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import type { ZcodePlanSite } from '../../../../../shared/agent-accounts/usage-credentials/zcode-plan-sites'
import type { WorktreeVisibilityDefaults } from '../../../../../shared/repository/repo-types'
import { RuntimeRpcCallQueuePool } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-call-queue'
import type { RuntimeRpcResponse } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { Worktree } from '../../../../../shared/worktree/types'
import { WebRuntimeClient } from './web-runtime-client'
import {
  clearStoredSecondaryWebRuntimeEnvironments,
  clearStoredWebRuntimeEnvironment,
  getPreferredWebRuntimeConnection,
  readStoredSecondaryWebRuntimeEnvironments,
  readStoredWebRuntimeEnvironment,
  removeStoredSecondaryWebRuntimeEnvironment,
  replaceStoredTokenWithDeviceKey,
  saveStoredSecondaryWebRuntimeEnvironment,
  updateStoredEnvironmentRuntimeId,
  type StoredWebRuntimeEnvironment
} from '../../pairing/web-runtime-environment'
import { webRuntimeCredentialFor } from './web-runtime-credentials'
import { translate } from '@/i18n/i18n'

const PAIRING_CHANGED_MESSAGE = 'The paired Orca server changed while the request was in progress.'
const PAIR_FIRST_MESSAGE = 'Pair this web client with an Orca server first.'

export const webRuntimeState: {
  activeEnvironment: StoredWebRuntimeEnvironment | null
  secondaryEnvironments: Map<string, StoredWebRuntimeEnvironment>
  clientsByEnvironmentId: Map<string, WebRuntimeClient>
  zcodePlanSiteRuntimeOwner: string | null
  zcodePlanSiteRuntimeValue: ZcodePlanSite | null
  worktreeVisibilityDefaultsRuntimeEnvironmentId: string | null
  worktreeVisibilityDefaultsRuntimeValue: WorktreeVisibilityDefaults | null
  worktreeCardDetailsRowRuntimeEnvironmentId: string | null
  worktreeCardV2RuntimeEnvironmentId: string | null
  activeClient: WebRuntimeClient | null
  activeClientEnvironmentId: string | null
  cachedDetectedWorktrees: { loadedAt: number; worktrees: Worktree[] } | null
} = {
  activeEnvironment: null,
  secondaryEnvironments: new Map(),
  clientsByEnvironmentId: new Map(),
  zcodePlanSiteRuntimeOwner: null,
  zcodePlanSiteRuntimeValue: null,
  worktreeVisibilityDefaultsRuntimeEnvironmentId: null,
  worktreeVisibilityDefaultsRuntimeValue: null,
  worktreeCardDetailsRowRuntimeEnvironmentId: null,
  worktreeCardV2RuntimeEnvironmentId: null,
  activeClient: null,
  activeClientEnvironmentId: null,
  cachedDetectedWorktrees: null
}

const statusListeners = new Set<(snapshot: RuntimeHostStatusSnapshot) => void>()
export const manuallyDisconnectedEnvironmentIds = new Set<string>()
export const runtimeCallQueuePool = new RuntimeRpcCallQueuePool()

export const subscribeWebRuntimeStatus = (
  callback: (snapshot: RuntimeHostStatusSnapshot) => void
): (() => void) => {
  statusListeners.add(callback)
  return () => statusListeners.delete(callback)
}

export const readWebRuntimeStatusSnapshots = (): RuntimeHostStatusSnapshot[] =>
  Array.from(webRuntimeState.clientsByEnvironmentId.values())
    .map((client) => client.statusOwner?.read())
    .filter((snapshot): snapshot is RuntimeHostStatusSnapshot => Boolean(snapshot))

export const observeWebRuntimeStatus = async (
  selector: string,
  timeoutMs?: number,
  force?: true
): Promise<RuntimeHostStatusResponse> => {
  const environment = resolveEnvironment(selector)
  if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
    return manuallyDisconnectedResponse(environment)
  }
  const existing = webRuntimeState.clientsByEnvironmentId.get(environment.id)?.statusOwner
  if (existing) {
    return existing.refresh({ timeoutMs, observeOnly: true, ...(force ? { force } : {}) })
  }
  const transient = new WebRuntimeClient(getPreferredWebRuntimeConnection(environment), {
    reconnect: false,
    credential: credentialFor(environment)
  })
  try {
    return (await transient.call('status.get', undefined, {
      timeoutMs
    })) as RuntimeHostStatusResponse
  } finally {
    transient.close()
  }
}

export const invalidateRuntimeWorktreeCaches = (): void => {
  webRuntimeState.cachedDetectedWorktrees = null
}

export const hydrateSecondaryWebRuntimeEnvironments = (): void => {
  webRuntimeState.secondaryEnvironments = new Map(
    readStoredSecondaryWebRuntimeEnvironments().map((env) => [env.id, env])
  )
}

export const listAllStoredWebRuntimeEnvironments = (): StoredWebRuntimeEnvironment[] => {
  const active = requireActiveEnvironmentOrNull()
  const secondaries = Array.from(webRuntimeState.secondaryEnvironments.values()).filter(
    (env) => env.id !== active?.id
  )
  return active ? [active, ...secondaries] : secondaries
}

export function upsertSecondaryWebRuntimeEnvironment(
  environment: StoredWebRuntimeEnvironment
): StoredWebRuntimeEnvironment {
  const prev = webRuntimeState.secondaryEnvironments.get(environment.id)
  if (prev && pairingRevisionOf(prev) !== pairingRevisionOf(environment)) {
    closeRuntimeClientForEnvironment(environment.id)
  }
  saveStoredSecondaryWebRuntimeEnvironment(environment)
  webRuntimeState.secondaryEnvironments.set(environment.id, environment)
  manuallyDisconnectedEnvironmentIds.delete(environment.id)
  return environment
}

export function removeSecondaryWebRuntimeEnvironment(environmentId: string): boolean {
  const existed = webRuntimeState.secondaryEnvironments.delete(environmentId)
  closeRuntimeClientForEnvironment(environmentId)
  manuallyDisconnectedEnvironmentIds.delete(environmentId)
  removeStoredSecondaryWebRuntimeEnvironment(environmentId)
  return existed
}

export function getClientForEnvironment(
  environment: StoredWebRuntimeEnvironment
): WebRuntimeClient {
  assertOrThrow(
    !manuallyDisconnectedEnvironmentIds.has(environment.id),
    'runtime_manually_disconnected'
  )
  assertOrThrow(isCurrentEnvironmentPairing(environment), PAIRING_CHANGED_MESSAGE)
  let client = webRuntimeState.clientsByEnvironmentId.get(environment.id)
  if (!client) {
    client = new WebRuntimeClient(getPreferredWebRuntimeConnection(environment), {
      credential: credentialFor(environment),
      allowKeyMigration: true,
      status: {
        environmentId: environment.id,
        pairingRevision: pairingRevisionOf(environment),
        publish: (snapshot) => statusListeners.forEach((listener) => listener(snapshot)),
        verified: (response) => updateEnvironmentFromResponse(environment, response)
      }
    })
    webRuntimeState.clientsByEnvironmentId.set(environment.id, client)
  }
  if (webRuntimeState.activeEnvironment?.id === environment.id) {
    webRuntimeState.activeClient = client
    webRuntimeState.activeClientEnvironmentId = environment.id
  }
  return client
}

function setRecord(secondary: boolean, next: StoredWebRuntimeEnvironment | null, id: string): void {
  if (!secondary) {
    webRuntimeState.activeEnvironment = next
  } else if (next) {
    webRuntimeState.secondaryEnvironments.set(id, next)
  } else {
    webRuntimeState.secondaryEnvironments.delete(id)
  }
}

const credentialFor = (environment: StoredWebRuntimeEnvironment) =>
  webRuntimeCredentialFor(environment, {
    forgetStoredToken: (deviceId) => {
      const target = findCurrentEnvironmentRecord(environment.id)
      if (target && isCurrentEnvironmentPairing(environment)) {
        const next = replaceStoredTokenWithDeviceKey(target.environment, deviceId, {
          secondary: target.secondary
        })
        setRecord(target.secondary, next, next.id)
      }
    },
    forgetPairing: () => {
      const target = findCurrentEnvironmentRecord(environment.id)
      if (!target || !isCurrentEnvironmentPairing(environment)) {
        return
      }
      ;(target.secondary
        ? () => removeStoredSecondaryWebRuntimeEnvironment(environment.id)
        : clearStoredWebRuntimeEnvironment)()
      setRecord(target.secondary, null, environment.id)
    }
  })

export function closeRuntimeClientForEnvironment(environmentId: string): void {
  const existing = webRuntimeState.clientsByEnvironmentId.get(environmentId)
  webRuntimeState.clientsByEnvironmentId.delete(environmentId)
  existing?.close()
  if (webRuntimeState.activeClientEnvironmentId === environmentId) {
    webRuntimeState.activeClient = webRuntimeState.activeClientEnvironmentId = null
  }
  if (webRuntimeState.activeEnvironment?.id === environmentId) {
    invalidateRuntimeWorktreeCaches()
  }
}

export function closeActiveRuntimeClients(): void {
  webRuntimeState.clientsByEnvironmentId.forEach((client) => client.close())
  webRuntimeState.clientsByEnvironmentId.clear()
  webRuntimeState.activeClient = webRuntimeState.activeClientEnvironmentId = null
  invalidateRuntimeWorktreeCaches()
}

export const disconnectActiveRuntimeEnvironment = (): void =>
  webRuntimeState.activeEnvironment
    ? closeRuntimeClientForEnvironment(webRuntimeState.activeEnvironment.id)
    : closeActiveRuntimeClients()

export function removeActiveRuntimeEnvironment(): void {
  closeActiveRuntimeClients()
  clearStoredWebRuntimeEnvironment()
  clearStoredSecondaryWebRuntimeEnvironments()
  webRuntimeState.activeEnvironment = null
  webRuntimeState.secondaryEnvironments.clear()
}

export const manuallyDisconnectedResponse = (
  environment: StoredWebRuntimeEnvironment
): RuntimeRpcResponse<never> => ({
  id: 'runtime.manualDisconnect',
  ok: false,
  error: {
    code: 'runtime_manually_disconnected',
    message: translate(
      'auto.web.webPreloadApi.runtimeEnvironmentManuallyDisconnected',
      'Runtime environment is manually disconnected.'
    )
  },
  _meta: { runtimeId: environment.runtimeId }
})

const matchesSelector = (env: StoredWebRuntimeEnvironment, selector: string): boolean =>
  selector === env.id ||
  selector === env.name ||
  Boolean(env.compatibleEnvironmentIds?.includes(selector))

export function resolveEnvironment(selector: string): StoredWebRuntimeEnvironment {
  const active = requireActiveEnvironmentOrNull()
  const found =
    (active && (selector === 'active' || matchesSelector(active, selector)) ? active : null) ??
    webRuntimeState.secondaryEnvironments.get(selector) ??
    Array.from(webRuntimeState.secondaryEnvironments.values()).find((e) =>
      matchesSelector(e, selector)
    )
  if (found) {
    return found
  }
  throw new Error(
    !active && webRuntimeState.secondaryEnvironments.size === 0
      ? PAIR_FIRST_MESSAGE
      : `Unknown Orca runtime environment: ${selector}`
  )
}

const assertOrThrow = (cond: unknown, message: string): void => {
  if (!cond) {
    throw new Error(message)
  }
}

export const requireActiveEnvironment = (): StoredWebRuntimeEnvironment => {
  const active = requireActiveEnvironmentOrNull()
  assertOrThrow(active, PAIR_FIRST_MESSAGE)
  return active!
}

export const requireActiveEnvironmentOrNull = (): StoredWebRuntimeEnvironment | null =>
  (webRuntimeState.activeEnvironment ??= readStoredWebRuntimeEnvironment())

export const assertActiveEnvironment = (environmentId: string): void =>
  assertOrThrow(requireActiveEnvironment().id === environmentId, PAIRING_CHANGED_MESSAGE)

export const assertKnownEnvironment = (environmentId: string): void =>
  assertOrThrow(findCurrentEnvironmentRecord(environmentId), PAIRING_CHANGED_MESSAGE)

const findCurrentEnvironmentRecord = (
  environmentId: string
): { environment: StoredWebRuntimeEnvironment; secondary: boolean } | null => {
  const active = requireActiveEnvironmentOrNull()
  if (active?.id === environmentId) {
    return { environment: active, secondary: false }
  }
  const secondary = webRuntimeState.secondaryEnvironments.get(environmentId)
  return secondary ? { environment: secondary, secondary: true } : null
}

const pairingRevisionOf = (env: StoredWebRuntimeEnvironment): number =>
  env.pairingRevision ?? env.createdAt

export const isCurrentEnvironmentPairing = (environment: StoredWebRuntimeEnvironment): boolean => {
  const current = findCurrentEnvironmentRecord(environment.id)?.environment
  return (
    current?.id === environment.id && pairingRevisionOf(current) === pairingRevisionOf(environment)
  )
}

export function updateEnvironmentFromResponse(
  environment: StoredWebRuntimeEnvironment,
  response: RuntimeRpcResponse<unknown>
): void {
  const target = findCurrentEnvironmentRecord(environment.id)
  if (!target || !isCurrentEnvironmentPairing(environment)) {
    return
  }
  const runtimeId = response.ok ? response._meta.runtimeId : (response._meta?.runtimeId ?? null)
  const raw = response.ok && typeof response.result === 'object' ? response.result : null
  const pairedDeviceId =
    raw && 'pairedDeviceId' in raw && typeof raw.pairedDeviceId === 'string'
      ? raw.pairedDeviceId
      : undefined
  const updated = updateStoredEnvironmentRuntimeId(target.environment, runtimeId, pairedDeviceId, {
    secondary: target.secondary
  })
  setRecord(target.secondary, updated, updated.id)
}
