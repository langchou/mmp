import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import nacl from 'tweetnacl'
import {
  clearStoredSecondaryWebRuntimeEnvironments,
  clearStoredWebRuntimeEnvironment,
  createClusterWorkerWebRuntimeEnvironment,
  createStoredWebRuntimeEnvironment,
  readStoredSecondaryWebRuntimeEnvironments,
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment
} from '../../pairing/web-runtime-environment'
import { createRuntimeEnvironmentsApi } from '../../preload-api/runtime/web-runtime-environments-api'
import {
  closeActiveRuntimeClients,
  getClientForEnvironment,
  hydrateSecondaryWebRuntimeEnvironments,
  isCurrentEnvironmentPairing,
  manuallyDisconnectedEnvironmentIds,
  observeWebRuntimeStatus,
  removeActiveRuntimeEnvironment,
  updateEnvironmentFromResponse,
  upsertSecondaryWebRuntimeEnvironment,
  webRuntimeState
} from './web-runtime-session'

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []

  readonly url: string
  readyState = FakeWebSocket.CONNECTING
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: ((ev?: { code?: number }) => void) | null = null
  onerror: (() => void) | null = null

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  send(): void {}

  close(): void {
    this.closed = true
    this.readyState = FakeWebSocket.CLOSED
  }
}

function makePublicKeyB64(): string {
  const bytes = nacl.box.keyPair().publicKey
  return btoa(String.fromCharCode(...bytes))
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => {
      store.delete(key)
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value))
    }
  }
}

describe('Web multi-host WebRuntimeClient pool & secondary environment guards', () => {
  const originalWebSocket = globalThis.WebSocket
  const originalWindow = globalThis.window

  beforeEach(() => {
    FakeWebSocket.instances = []
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: unit test installs FakeWebSocket test double onto globalThis.WebSocket and restores it in afterEach.
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket
    const localStorage = createMemoryStorage()
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        localStorage,
        location: { href: 'http://127.0.0.1:7620/' },
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        setInterval: globalThis.setInterval.bind(globalThis),
        clearInterval: globalThis.clearInterval.bind(globalThis),
        addEventListener: () => {},
        removeEventListener: () => {}
      }
    })
    removeActiveRuntimeEnvironment()
    manuallyDisconnectedEnvironmentIds.clear()
  })

  afterEach(() => {
    closeActiveRuntimeClients()
    clearStoredWebRuntimeEnvironment()
    clearStoredSecondaryWebRuntimeEnvironments()
    globalThis.WebSocket = originalWebSocket
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: originalWindow
    })
  })

  it('keeps Master and Cluster Worker WebRuntimeClients open concurrently and isolates disconnect/remove/status/metadata updates', async () => {
    const masterEnv = createStoredWebRuntimeEnvironment({
      name: 'MMP Master',
      offer: {
        v: 2,
        endpoint: 'ws://127.0.0.1:7620',
        deviceToken: 'master-token-1',
        publicKeyB64: makePublicKeyB64(),
        scope: 'runtime'
      }
    })
    saveStoredWebRuntimeEnvironment(masterEnv)
    webRuntimeState.activeEnvironment = masterEnv

    const workerEnv = createClusterWorkerWebRuntimeEnvironment({
      workerId: 'w-gpu-01',
      name: 'GPU Worker',
      offer: {
        v: 2,
        endpoint: 'ws://127.0.0.1:7620/api/cluster/workers/w-gpu-01/rpc',
        deviceToken: 'worker-token-1',
        publicKeyB64: makePublicKeyB64(),
        scope: 'runtime'
      }
    })
    upsertSecondaryWebRuntimeEnvironment(workerEnv)

    // Secondary environment persists independently in mmp.web.workerRuntimeEnvironments.v1
    expect(readStoredSecondaryWebRuntimeEnvironments().map((e) => e.id)).toEqual([
      'cluster-worker-w-gpu-01'
    ])
    hydrateSecondaryWebRuntimeEnvironments()

    // Both clients coexist concurrently in clientsByEnvironmentId without closing each other
    const masterClient = getClientForEnvironment(masterEnv)
    const workerClient = getClientForEnvironment(workerEnv)
    expect(masterClient).not.toBe(workerClient)
    expect(webRuntimeState.clientsByEnvironmentId.size).toBe(2)
    expect(webRuntimeState.activeClient).toBe(masterClient)

    const masterCloseSpy = vi.spyOn(masterClient, 'close')
    const workerCloseSpy = vi.spyOn(workerClient, 'close')

    // Correction #3 Guard 1: isCurrentEnvironmentPairing accepts both Master and secondary Worker
    expect(isCurrentEnvironmentPairing(masterEnv)).toBe(true)
    expect(isCurrentEnvironmentPairing(workerEnv)).toBe(true)

    // list() returns both Master and Worker (with secrets redacted)
    const api = createRuntimeEnvironmentsApi()
    const listed = await api.list()
    expect(listed.map((e) => e.id)).toEqual([masterEnv.id, 'cluster-worker-w-gpu-01'])
    expect('deviceToken' in listed[1].endpoints[0]).toBe(false)

    // Correction #3 Guard 2: observeWebRuntimeStatus(workerId) routes to Worker statusOwner, not Master
    const masterStatusSpy = vi.spyOn(masterClient.statusOwner!, 'refresh')
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: refresh() returns a status envelope; this test only verifies worker statusOwner routing and ok=true propagation.
    const workerStatusSpy = vi.spyOn(workerClient.statusOwner!, 'refresh').mockResolvedValue({
      id: 'status.get',
      ok: true,
      result: { runtimeId: 'rt-worker-1' },
      _meta: { runtimeId: 'rt-worker-1' }
    } as never)
    const observed = await observeWebRuntimeStatus(workerEnv.id, 5_000)
    expect(workerStatusSpy).toHaveBeenCalledTimes(1)
    expect(masterStatusSpy).not.toHaveBeenCalled()
    expect(observed.ok).toBe(true)

    // Correction #3 Guard 3: updateEnvironmentFromResponse updates Worker storage without touching Master
    updateEnvironmentFromResponse(workerEnv, {
      id: 'status.get',
      ok: true,
      result: { pairedDeviceId: 'dev-worker-1' },
      _meta: { runtimeId: 'rt-worker-1' }
    })
    expect(readStoredSecondaryWebRuntimeEnvironments()[0]?.runtimeId).toBe('rt-worker-1')
    expect(readStoredWebRuntimeEnvironment()?.id).toBe(masterEnv.id)
    expect(readStoredWebRuntimeEnvironment()?.runtimeId).toBeNull()

    // disconnect(worker) closes ONLY Worker client and keeps Master untouched
    await api.disconnect({ selector: workerEnv.id })
    expect(workerCloseSpy).toHaveBeenCalledTimes(1)
    expect(masterCloseSpy).not.toHaveBeenCalled()
    expect(webRuntimeState.clientsByEnvironmentId.has(masterEnv.id)).toBe(true)
    expect(webRuntimeState.clientsByEnvironmentId.has(workerEnv.id)).toBe(false)

    // remove(worker) deletes ONLY Worker and leaves Master intact
    await api.remove({ selector: workerEnv.id })
    expect(readStoredSecondaryWebRuntimeEnvironments()).toEqual([])
    expect(readStoredWebRuntimeEnvironment()?.id).toBe(masterEnv.id)
    expect((await api.list()).map((e) => e.id)).toEqual([masterEnv.id])
  })
})
