import { describe, expect, it, vi } from 'vitest'
import {
  bootstrapServerRuntime,
  getServerAuthStatus,
  loginServer,
  logoutServer,
  ServerAuthClientError,
  setupServerAdmin
} from './server-auth-client'
import {
  clearMmpServerAuthHandle,
  installMmpServerAuthHandle,
  isServerFirstActive,
  parseBootstrapOfferUrl,
  storedEnvironmentMatchesOrigin,
  subscribeMmpServerAuth,
  subscribeMmpServerSessionExpired
} from './server-bootstrap'
import {
  ClusterClientError,
  executeClusterSchedule,
  fetchClusterOverview,
  isServerFirstWebClient
} from './cluster-client'
import { loadRendererUiLanguage } from '@/i18n/i18n'
import type { StoredWebRuntimeEnvironment } from '../pairing/web-runtime-environment'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function encodeOffer(overrides: Record<string, unknown> = {}): string {
  const payload = {
    v: 2,
    endpoint: 'wss://mmp.example.com',
    deviceToken: 'tok-123',
    publicKeyB64: 'pub-key-abc',
    scope: 'runtime',
    ...overrides
  }
  return Buffer.from(JSON.stringify(payload), 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

describe('server-auth-client', () => {
  it('returns parsed status on 200 and sends include credentials', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        enabled: true,
        initialized: false,
        authenticated: false,
        devAutoAuth: false,
        serverName: 'MMP Studio'
      })
    )

    const status = await getServerAuthStatus({ fetchImpl: fetchMock })

    expect(status).toEqual({
      enabled: true,
      initialized: false,
      authenticated: false,
      devAutoAuth: false,
      serverName: 'MMP Studio'
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/server-auth/status',
      expect.objectContaining({
        method: 'GET',
        credentials: 'include'
      })
    )
  })

  it('falls back cleanly to null on 404, non-JSON HTML, or network errors', async () => {
    const notFoundFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Not Found', { status: 404 }))
    const htmlFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response('<!doctype html><html><body>legacy</body></html>', { status: 200 })
      )
    const networkErrorFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Failed to fetch'))

    expect(await getServerAuthStatus({ fetchImpl: notFoundFetch })).toBeNull()
    expect(await getServerAuthStatus({ fetchImpl: htmlFetch })).toBeNull()
    expect(await getServerAuthStatus({ fetchImpl: networkErrorFetch })).toBeNull()
  })

  it('submits setup credentials and normalizes the session result', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          initialized: true,
          authenticated: true,
          devAutoAuth: false,
          username: 'admin',
          token: 'session-token',
          serverName: 'MMP Primary'
        },
        201
      )
    )

    const session = await setupServerAdmin('  admin  ', 'super-secret', { fetchImpl: fetchMock })

    expect(session).toEqual({
      enabled: true,
      initialized: true,
      authenticated: true,
      devAutoAuth: false,
      username: 'admin',
      token: 'session-token',
      serverName: 'MMP Primary'
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/server-auth/setup',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ username: 'admin', password: 'super-secret' })
      })
    )
  })

  it('surfaces structured server errors on setup 409 and login 401', async () => {
    const conflictFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse(
          { error: 'already_initialized', message: 'Admin account is already initialized.' },
          409
        )
      )
    const unauthorizedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse(
          { error: 'invalid_credentials', message: 'Invalid username or password.' },
          401
        )
      )

    await expect(
      setupServerAdmin('admin', 'secret123', { fetchImpl: conflictFetch })
    ).rejects.toMatchObject({
      name: 'ServerAuthClientError',
      status: 409,
      code: 'already_initialized',
      message: 'Admin account is already initialized.'
    })

    await expect(
      loginServer('admin', 'wrong', { fetchImpl: unauthorizedFetch })
    ).rejects.toMatchObject({
      name: 'ServerAuthClientError',
      status: 401,
      code: 'invalid_credentials',
      message: 'Invalid username or password.'
    })
  })

  it('parses bootstrap payload and rejects unauthenticated or malformed responses', async () => {
    const offerUrl = `orca://pair?code=${encodeOffer()}`
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        ok: true,
        offerUrl,
        endpoint: 'wss://mmp.example.com',
        serverName: 'MMP Cloud'
      })
    )
    const unauthFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: 'unauthorized', message: 'Sign in required.' }, 401))
    const malformedFetch = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: true }))

    await expect(bootstrapServerRuntime({ fetchImpl: okFetch })).resolves.toEqual({
      ok: true,
      offerUrl,
      endpoint: 'wss://mmp.example.com',
      serverName: 'MMP Cloud'
    })

    await expect(bootstrapServerRuntime({ fetchImpl: unauthFetch })).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof ServerAuthClientError &&
        error.status === 401 &&
        error.code === 'unauthorized'
    )

    await expect(bootstrapServerRuntime({ fetchImpl: malformedFetch })).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof ServerAuthClientError && error.code === 'invalid_bootstrap_payload'
    )
  })

  it('posts logout with credentials and reports non-2xx errors', async () => {
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: true }))
    const errFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: 'server_error', message: 'Logout failed.' }, 500))

    await expect(logoutServer({ fetchImpl: okFetch })).resolves.toEqual({ ok: true })
    await expect(logoutServer({ fetchImpl: errFetch })).rejects.toMatchObject({
      status: 500,
      message: 'Logout failed.'
    })
  })
})

describe('server-bootstrap helpers', () => {
  it('parses pairing offers from orca:// URLs, raw codes, and browser #pairing URLs', () => {
    const code = encodeOffer({ endpoint: 'wss://mmp.example.com' })

    expect(parseBootstrapOfferUrl(`orca://pair?code=${code}`)).toMatchObject({
      endpoint: 'wss://mmp.example.com',
      scope: 'runtime'
    })
    expect(parseBootstrapOfferUrl(code)).toMatchObject({
      endpoint: 'wss://mmp.example.com',
      scope: 'runtime'
    })
    expect(parseBootstrapOfferUrl(`https://mmp.example.com/#pairing=${code}`)).toMatchObject({
      endpoint: 'wss://mmp.example.com',
      scope: 'runtime'
    })
    expect(parseBootstrapOfferUrl('not-a-valid-offer')).toBeNull()
  })

  it('checks stored environment origin host and HTTPS protocol compatibility', () => {
    const makeEnv = (endpoint: string): StoredWebRuntimeEnvironment => ({
      id: 'web-1',
      name: 'MMP Server',
      createdAt: 1,
      updatedAt: 1,
      lastUsedAt: null,
      runtimeId: null,
      preferredEndpointId: 'ws-1',
      endpoints: [
        {
          id: 'ws-1',
          kind: 'websocket',
          label: 'WebSocket',
          endpoint,
          deviceToken: 'tok',
          publicKeyB64: 'pub'
        }
      ]
    })

    expect(
      storedEnvironmentMatchesOrigin(makeEnv('ws://127.0.0.1:7625'), {
        protocol: 'http:',
        host: '127.0.0.1:7625'
      })
    ).toBe(true)
    expect(
      storedEnvironmentMatchesOrigin(makeEnv('wss://mmp.example.com'), {
        protocol: 'https:',
        host: 'mmp.example.com'
      })
    ).toBe(true)
    expect(
      storedEnvironmentMatchesOrigin(makeEnv('ws://127.0.0.1:7625'), {
        protocol: 'http:',
        host: '127.0.0.1:9999'
      })
    ).toBe(false)
    expect(
      storedEnvironmentMatchesOrigin(makeEnv('ws://mmp.example.com'), {
        protocol: 'https:',
        host: 'mmp.example.com'
      })
    ).toBe(false)
    expect(
      storedEnvironmentMatchesOrigin(null, { protocol: 'http:', host: '127.0.0.1:7625' })
    ).toBe(false)
  })

  it('distinguishes Server-First active state from manual-paired Web sessions and notifies subscribers', () => {
    const prevWeb = (globalThis as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__
    const onAuthChange = vi.fn()
    const unsubscribe = subscribeMmpServerAuth(onAuthChange)
    try {
      clearMmpServerAuthHandle()
      Reflect.set(globalThis, '__ORCA_WEB_CLIENT__', true)
      expect(isServerFirstActive()).toBe(false)
      expect(isServerFirstWebClient()).toBe(false)

      installMmpServerAuthHandle({
        status: {
          enabled: false,
          initialized: false,
          authenticated: false,
          devAutoAuth: false
        },
        logout: async () => undefined,
        rebootstrap: async () => undefined
      })
      expect(isServerFirstActive()).toBe(false)

      installMmpServerAuthHandle({
        status: {
          enabled: true,
          initialized: true,
          authenticated: true,
          devAutoAuth: false,
          username: 'admin',
          serverName: 'MMP Server'
        },
        logout: async () => undefined,
        rebootstrap: async () => undefined
      })
      expect(isServerFirstActive()).toBe(true)
      expect(isServerFirstWebClient()).toBe(true)
      expect(onAuthChange).toHaveBeenCalledTimes(3)
    } finally {
      unsubscribe()
      clearMmpServerAuthHandle()
      if (prevWeb === undefined) {
        Reflect.deleteProperty(globalThis, '__ORCA_WEB_CLIENT__')
      } else {
        Reflect.set(globalThis, '__ORCA_WEB_CLIENT__', prevWeb)
      }
    }
  })

  it('preserves structured job error on HTTP 500 and emits session-expired on HTTP 401', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const onExpired = vi.fn()
    const unsubscribe = subscribeMmpServerSessionExpired(onExpired)
    try {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse(
          {
            ok: false,
            error: 'workspace_hydrate_failed',
            job: {
              id: 'job-1',
              nodeId: 'worker-1',
              nodeName: 'Worker 1',
              kind: 'workspace-hydrate',
              payload: {},
              status: 'failed',
              createdAt: 1,
              startedAt: 2,
              finishedAt: 3,
              exitCode: 128,
              error: 'git clone failed: repository not found',
              result: null,
              logs: ['fatal: repository not found']
            }
          },
          500
        )
      )

      await expect(
        executeClusterSchedule({ gitUrl: 'https://example.com/missing.git' })
      ).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof ClusterClientError &&
          error.status === 500 &&
          error.code === 'workspace_hydrate_failed' &&
          error.message === 'git clone failed: repository not found' &&
          error.job?.id === 'job-1'
      )
      expect(onExpired).not.toHaveBeenCalled()

      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ error: 'unauthorized', message: 'Session expired.' }, 401)
      )
      await expect(fetchClusterOverview()).rejects.toMatchObject({
        name: 'ClusterClientError',
        status: 401,
        code: 'unauthorized'
      })
      expect(onExpired).toHaveBeenCalledTimes(1)
    } finally {
      unsubscribe()
      fetchSpy.mockRestore()
    }
  })

  it('defaults Server-First Web language to zh when uiLanguage is system and honors explicit en', async () => {
    const prevWeb = (globalThis as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__
    try {
      Reflect.set(globalThis, '__ORCA_WEB_CLIENT__', true)
      await expect(loadRendererUiLanguage('system')).resolves.toBe('zh')
      await expect(loadRendererUiLanguage('en')).resolves.toBe('en')
    } finally {
      if (prevWeb === undefined) {
        Reflect.deleteProperty(globalThis, '__ORCA_WEB_CLIENT__')
      } else {
        Reflect.set(globalThis, '__ORCA_WEB_CLIENT__', prevWeb)
      }
    }
  })
})
