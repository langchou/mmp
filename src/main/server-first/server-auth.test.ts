import '../runtime/rpc/dispatch/testing/unused-default-rpc-methods.test-fixture'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decodePairingOffer } from '../../shared/remote-runtime/pairing/pairing'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { STATUS_METHODS } from '../runtime/rpc/methods/host-management/status'
import { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { WebSocketTransport } from '../runtime/rpc/transports/websocket/ws-transport'
import { resolveServeConfig } from '../../../deploy/server-first/mmp-serve-config.mjs'
import { createServerFirstHttpHandler } from './server-auth-http-handler'
import {
  SERVER_AUTH_SESSION_COOKIE,
  SERVER_AUTH_SESSION_TTL_MS,
  ServerAuthStore
} from './server-auth-store'

type HttpResponseSnapshot = {
  statusCode: number
  headers: Record<string, string | string[] | undefined>
  text: string
  json: () => Record<string, unknown>
}

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function sendHttp(options: {
  port: number
  method?: string
  path: string
  headers?: Record<string, string>
  body?: string
}): Promise<HttpResponseSnapshot> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: options.port,
        method: options.method ?? 'GET',
        path: options.path,
        headers: options.headers
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            text,
            json: () => JSON.parse(text) as Record<string, unknown>
          })
        })
      }
    )
    req.on('error', reject)
    if (options.body !== undefined) {
      req.write(options.body)
    }
    req.end()
  })
}

function extractCookiePair(setCookie: string | string[] | undefined): string {
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie
  if (!first) {
    throw new Error('Expected Set-Cookie header')
  }
  return first.split(';')[0] ?? ''
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('ServerAuthStore', () => {
  it('persists scrypt password hashes and SHA-256 session hashes with mode 0600, surviving reload and enforcing expiry', async () => {
    const userDataPath = makeTempDir('mmp-server-auth-store-')
    let clock = 1_700_000_000_000
    const store = new ServerAuthStore({
      userDataPath,
      env: { MMP_SERVER_NAME: 'Studio MMP' },
      now: () => clock
    })
    await store.ready()

    expect(store.isInitialized()).toBe(false)
    expect(store.getServerName()).toBe('Studio MMP')
    expect(await store.login({ username: 'admin', password: 'secret-password' })).toMatchObject({
      ok: false,
      code: 'not_initialized'
    })
    expect(await store.setupAdmin({ username: 'owner', password: 'short' })).toMatchObject({
      ok: false,
      code: 'invalid_request'
    })

    const [setup, concurrentSetup] = await Promise.all([
      store.setupAdmin({ username: 'owner', password: 'correct-horse-password' }),
      store.setupAdmin({ username: 'racer', password: 'racer-password-123' })
    ])
    expect(setup.ok).toBe(true)
    expect(concurrentSetup).toMatchObject({ ok: false, code: 'already_initialized' })
    if (!setup.ok) {
      return
    }
    expect(setup.username).toBe('owner')
    expect(setup.token).toMatch(/^[0-9a-f]{64}$/u)

    expect(
      await store.setupAdmin({ username: 'other', password: 'another-password' })
    ).toMatchObject({
      ok: false,
      code: 'already_initialized'
    })

    const diskContent = readFileSync(store.getFilePath(), 'utf8')
    expect(diskContent).not.toContain('correct-horse-password')
    expect(diskContent).not.toContain(setup.token)
    if (process.platform !== 'win32') {
      expect(statSync(store.getFilePath()).mode & 0o777).toBe(0o600)
    }

    const reloaded = new ServerAuthStore({ userDataPath, env: {}, now: () => clock })
    await reloaded.ready()
    expect(reloaded.isInitialized()).toBe(true)
    expect(reloaded.authenticate([setup.token])).toEqual({
      username: 'owner',
      devAutoAuth: false
    })
    expect(await reloaded.login({ username: 'owner', password: 'wrong-password' })).toMatchObject({
      ok: false,
      code: 'invalid_credentials'
    })
    expect(
      await reloaded.login({ username: 'nobody', password: 'correct-horse-password' })
    ).toMatchObject({
      ok: false,
      code: 'invalid_credentials'
    })

    const login = await reloaded.login({ username: 'owner', password: 'correct-horse-password' })
    expect(login.ok).toBe(true)
    if (!login.ok) {
      return
    }
    expect(reloaded.authenticate([login.token])).toEqual({
      username: 'owner',
      devAutoAuth: false
    })

    expect(await reloaded.revokeSessions([setup.token])).toBe(true)
    expect(reloaded.authenticate([setup.token])).toBeNull()
    expect(reloaded.authenticate([login.token])).toEqual({
      username: 'owner',
      devAutoAuth: false
    })

    clock += SERVER_AUTH_SESSION_TTL_MS + 1
    expect(reloaded.authenticate([login.token])).toBeNull()
    await reloaded.flush()
  })

  it('auto-seeds admin credentials from MMP_ADMIN_PASSWORD without overwriting existing admin', async () => {
    const userDataPath = makeTempDir('mmp-server-auth-seed-')
    const seeded = new ServerAuthStore({
      userDataPath,
      env: {
        MMP_ADMIN_USER: 'ops-admin',
        MMP_ADMIN_PASSWORD: 'seed-password-123'
      }
    })
    await seeded.ready()

    expect(seeded.isInitialized()).toBe(true)
    const login = await seeded.login({ username: 'ops-admin', password: 'seed-password-123' })
    expect(login.ok).toBe(true)

    const restarted = new ServerAuthStore({
      userDataPath,
      env: {
        MMP_ADMIN_USER: 'different-user',
        MMP_ADMIN_PASSWORD: 'different-password-456'
      }
    })
    await restarted.ready()
    expect(
      await restarted.login({ username: 'different-user', password: 'different-password-456' })
    ).toMatchObject({
      ok: false,
      code: 'invalid_credentials'
    })
    expect(
      await restarted.login({ username: 'ops-admin', password: 'seed-password-123' })
    ).toMatchObject({
      ok: true,
      username: 'ops-admin'
    })
  })

  it('treats requests as authenticated dev when MMP_DEV_AUTO_AUTH=1', async () => {
    const userDataPath = makeTempDir('mmp-server-auth-dev-')
    const store = new ServerAuthStore({
      userDataPath,
      env: { MMP_DEV_AUTO_AUTH: '1' }
    })
    await store.ready()

    expect(store.isDevAutoAuth()).toBe(true)
    expect(store.authenticate([])).toEqual({ username: 'dev', devAutoAuth: true })
  })

  it('refuses MMP_DEV_AUTO_AUTH on non-loopback binds in mmp-serve-config unless explicitly overridden', () => {
    expect(() =>
      resolveServeConfig({
        argv: ['--dev-auto-auth'],
        env: {},
        cwd: '/work/run',
        repoRoot: '/repo/mmp'
      })
    ).toThrow(/non-loopback/i)

    expect(() =>
      resolveServeConfig({
        argv: ['--bind', '10.0.0.8'],
        env: { MMP_DEV_AUTO_AUTH: '1' },
        cwd: '/work/run',
        repoRoot: '/repo/mmp'
      })
    ).toThrow(/non-loopback/i)

    const localCfg = resolveServeConfig({
      argv: ['--local', '--dev-auto-auth'],
      env: {},
      cwd: '/work/run',
      repoRoot: '/repo/mmp'
    })
    expect(localCfg.help).toBe(false)
    if (!localCfg.help) {
      expect(localCfg.bind).toBe('127.0.0.1')
      expect(localCfg.devAutoAuth).toBe(true)
    }

    const unsafeCfg = resolveServeConfig({
      argv: ['--bind', '0.0.0.0', '--dev-auto-auth'],
      env: { MMP_UNSAFE_PUBLIC_DEV_AUTH: '1' },
      cwd: '/work/run',
      repoRoot: '/repo/mmp'
    })
    expect(unsafeCfg.help).toBe(false)
    if (!unsafeCfg.help) {
      expect(unsafeCfg.devAutoAuth).toBe(true)
    }
  })
})

describe('Server-First HTTP API, static root serving, and live runtime bootstrap', () => {
  it('serves /, /favicon.svg, /manifest.webmanifest, auth lifecycle, and dynamic runtime bootstrap over OrcaRuntimeRpcServer', async () => {
    const userDataPath = makeTempDir('mmp-server-first-rpc-')
    const staticRoot = makeTempDir('mmp-server-first-web-')
    writeFileSync(join(staticRoot, 'web-index.html'), '<!doctype html><title>MMP Workbench</title>')
    writeFileSync(join(staticRoot, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    writeFileSync(join(staticRoot, 'manifest.webmanifest'), '{"name":"MMP Workbench"}')

    const runtime = new OrcaRuntimeService()
    const server = new OrcaRuntimeRpcServer({
      runtime,
      methods: STATUS_METHODS,
      userDataPath,
      enableWebSocket: true,
      wsPort: 0,
      webClientRoot: staticRoot
    })
    await server.start()

    try {
      const wsEndpoint = server.getWebSocketEndpoint()
      expect(wsEndpoint).toMatch(/^ws:\/\//u)
      const port = Number(new URL(wsEndpoint!).port)

      // Static root & web manifest/favicon
      const rootGet = await sendHttp({ port, path: '/' })
      expect(rootGet.statusCode).toBe(200)
      expect(rootGet.headers['content-type']).toBe('text/html; charset=utf-8')
      expect(rootGet.text).toContain('MMP Workbench')

      const rootHead = await sendHttp({ port, method: 'HEAD', path: '/' })
      expect(rootHead.statusCode).toBe(200)
      expect(rootHead.headers['content-type']).toBe('text/html; charset=utf-8')
      expect(rootHead.text).toBe('')

      const favicon = await sendHttp({ port, path: '/favicon.svg' })
      expect(favicon.statusCode).toBe(200)
      expect(favicon.headers['content-type']).toBe('image/svg+xml; charset=utf-8')

      const manifest = await sendHttp({ port, path: '/manifest.webmanifest' })
      expect(manifest.statusCode).toBe(200)
      expect(manifest.headers['content-type']).toBe('application/manifest+json; charset=utf-8')

      // Health & initial auth status
      const health = await sendHttp({ port, path: '/api/health' })
      expect(health.statusCode).toBe(200)
      expect(health.headers['cache-control']).toBe('no-store')
      expect(health.json()).toEqual({
        ok: true,
        mode: 'server-first',
        runtimeId: runtime.getRuntimeId(),
        serverName: 'MMP Server'
      })

      const statusBefore = await sendHttp({ port, path: '/api/server-auth/status' })
      expect(statusBefore.statusCode).toBe(200)
      expect(statusBefore.json()).toEqual({
        enabled: true,
        initialized: false,
        authenticated: false,
        devAutoAuth: false,
        serverName: 'MMP Server'
      })

      // Bootstrap refused before authentication
      const unauthBootstrap = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/bootstrap'
      })
      expect(unauthBootstrap.statusCode).toBe(401)

      // Malformed JSON and oversized body rejected cleanly without stack traces
      const badJson = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/setup',
        headers: { 'Content-Type': 'application/json' },
        body: '{not-json'
      })
      expect(badJson.statusCode).toBe(400)
      expect(badJson.text).not.toContain('SyntaxError')

      const tooLarge = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/setup',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'a'.repeat(70 * 1024) })
      })
      expect(tooLarge.statusCode).toBe(413)

      // Setup admin over plain HTTP -> cookie without Secure
      const setup = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/setup',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'super-secret-password' })
      })
      expect(setup.statusCode).toBe(201)
      const setCookie = String(setup.headers['set-cookie'])
      expect(setCookie).toContain(`${SERVER_AUTH_SESSION_COOKIE}=`)
      expect(setCookie).toContain('HttpOnly')
      expect(setCookie).toContain('SameSite=Lax')
      expect(setCookie).toContain('Max-Age=2592000')
      expect(setCookie).not.toContain('Secure')

      const setupBody = setup.json()
      expect(setupBody).toMatchObject({
        initialized: true,
        authenticated: true,
        devAutoAuth: false,
        username: 'admin',
        serverName: 'MMP Server'
      })
      const sessionToken = String(setupBody.token)
      const cookieHeader = extractCookiePair(setup.headers['set-cookie'])

      // Duplicate setup rejected with 409
      const dupSetup = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/setup',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'another-password' })
      })
      expect(dupSetup.statusCode).toBe(409)

      // Cookie authentication on status & direct bootstrap
      const statusAuthed = await sendHttp({
        port,
        path: '/api/server-auth/status',
        headers: { Cookie: cookieHeader }
      })
      expect(statusAuthed.json()).toEqual({
        enabled: true,
        initialized: true,
        authenticated: true,
        devAutoAuth: false,
        username: 'admin',
        serverName: 'MMP Server'
      })

      const directBootstrap = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/bootstrap',
        headers: { Cookie: cookieHeader }
      })
      expect(directBootstrap.statusCode).toBe(200)
      const directBody = directBootstrap.json()
      expect(directBody).toMatchObject({
        ok: true,
        endpoint: `ws://127.0.0.1:${port}`,
        serverName: 'MMP Server'
      })
      const decodedDirect = decodePairingOffer(String(directBody.offerUrl))
      expect(decodedDirect.scope).toBe('runtime')
      expect(decodedDirect.endpoint).toBe(`ws://127.0.0.1:${port}`)

      // Reverse-proxy headers rewrite endpoint to wss:// using Bearer auth
      const proxiedBootstrap = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/bootstrap',
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          'X-Forwarded-Proto': 'https',
          'X-Forwarded-Host': 'mmp.example.com'
        }
      })
      expect(proxiedBootstrap.statusCode).toBe(200)
      const proxiedBody = proxiedBootstrap.json()
      expect(proxiedBody.endpoint).toBe('wss://mmp.example.com')
      const decodedProxied = decodePairingOffer(String(proxiedBody.offerUrl))
      expect(decodedProxied.endpoint).toBe('wss://mmp.example.com')
      expect(decodedProxied.scope).toBe('runtime')

      // Logout revokes token and clears cookie
      const logout = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/logout',
        headers: { Cookie: cookieHeader }
      })
      expect(logout.statusCode).toBe(200)
      expect(logout.json()).toEqual({ ok: true })
      expect(String(logout.headers['set-cookie'])).toContain('Max-Age=0')

      const afterLogout = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/bootstrap',
        headers: { Cookie: cookieHeader }
      })
      expect(afterLogout.statusCode).toBe(401)

      // Login over HTTPS proxy sets Secure cookie and restores access
      const badLogin = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/login',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'wrong' })
      })
      expect(badLogin.statusCode).toBe(401)

      const goodLogin = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/login',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-Proto': 'https'
        },
        body: JSON.stringify({ username: 'admin', password: 'super-secret-password' })
      })
      expect(goodLogin.statusCode).toBe(200)
      expect(String(goodLogin.headers['set-cookie'])).toContain('Secure')

      const refreshedBootstrap = await sendHttp({
        port,
        method: 'POST',
        path: '/api/server-auth/bootstrap',
        headers: { Cookie: extractCookiePair(goodLogin.headers['set-cookie']) }
      })
      expect(refreshedBootstrap.statusCode).toBe(200)
    } finally {
      await server.stop()
    }
  })

  it('honors MMP_PUBLIC_URL and MMP_DEV_AUTO_AUTH=1 on bootstrap and preserves 404 when server-first is inactive', async () => {
    const userDataPath = makeTempDir('mmp-server-first-public-')
    const store = new ServerAuthStore({
      userDataPath,
      env: {
        MMP_DEV_AUTO_AUTH: '1',
        MMP_PUBLIC_URL: 'https://public.mmp.dev/workspace/',
        MMP_SERVER_NAME: 'Edge MMP'
      }
    })
    let mintedAddress: string | null | undefined
    const transport = new WebSocketTransport({
      host: '127.0.0.1',
      port: 0,
      apiRequestHandler: createServerFirstHttpHandler({
        store,
        getRuntimeId: () => 'rt-edge',
        mintPairingOffer: ({ address }) => {
          mintedAddress = address
          return {
            available: true,
            pairingUrl: 'orca://pair?code=test-code',
            endpoint: address ?? 'ws://127.0.0.1:7620'
          }
        }
      })
    })
    const plainTransport = new WebSocketTransport({ host: '127.0.0.1', port: 0 })

    await transport.start()
    await plainTransport.start()
    try {
      const status = await sendHttp({
        port: transport.resolvedPort,
        path: '/api/server-auth/status'
      })
      expect(status.statusCode).toBe(200)
      expect(status.json()).toEqual({
        enabled: true,
        initialized: false,
        authenticated: true,
        devAutoAuth: true,
        username: 'dev',
        serverName: 'Edge MMP'
      })

      const bootstrap = await sendHttp({
        port: transport.resolvedPort,
        method: 'POST',
        path: '/api/server-auth/bootstrap',
        headers: {
          'X-Forwarded-Proto': 'http',
          'X-Forwarded-Host': 'ignored.local:9999'
        }
      })
      expect(bootstrap.statusCode).toBe(200)
      expect(mintedAddress).toBe('wss://public.mmp.dev/workspace/')
      expect(bootstrap.json()).toEqual({
        ok: true,
        offerUrl: 'orca://pair?code=test-code',
        endpoint: 'wss://public.mmp.dev/workspace/',
        serverName: 'Edge MMP'
      })

      // Desktop/test listener without apiRequestHandler preserves legacy 404 behavior
      const plainHealth = await sendHttp({ port: plainTransport.resolvedPort, path: '/api/health' })
      expect(plainHealth.statusCode).toBe(404)
    } finally {
      await transport.stop()
      await plainTransport.stop()
    }
  })
})
