import type { IncomingMessage, ServerResponse } from 'node:http'
import type { RuntimePairingReach } from '../../shared/remote-runtime/pairing/runtime-pairing-reach'
import type { ClusterControlPlane } from './cluster/cluster-control-plane'
import { handleClusterHttpRequest, isClusterHttpPath } from './cluster/cluster-http-handler'
import { createAuthRateLimiter, type SlidingWindowRateLimiter } from './server-auth-rate-limiter'
import {
  buildClearSessionCookie,
  buildSessionCookie,
  deriveServerFirstWsEndpoint,
  extractSessionTokens,
  isLoopbackEndpoint,
  isSecureRequest,
  parseRequestPathname,
  readJsonObjectBody,
  resolveClientIp,
  sendJson,
  sendMethodNotAllowed,
  validateCookieMutationCsrf
} from './server-auth-request'
import { ServerAuthStore, type ServerAuthErrorCode } from './server-auth-store'

export { deriveServerFirstWsEndpoint }

export type ServerFirstPairingOfferResult =
  | { available: true; pairingUrl: string; endpoint: string }
  | { available: false; reason: string; guidance: string }

export type ServerFirstHttpHandlerOptions = {
  store: ServerAuthStore
  clusterControlPlane?: ClusterControlPlane
  rateLimiter?: SlidingWindowRateLimiter
  getRuntimeId: () => string
  mintPairingOffer: (args: {
    address?: string | null
    name?: string
    reach?: RuntimePairingReach
  }) => ServerFirstPairingOfferResult
}

export type ServerFirstHttpHandler = (
  request: IncomingMessage,
  response: ServerResponse
) => Promise<boolean>

export const isServerFirstEnabled = (
  webClientRoot: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean => Boolean(webClientRoot) || env.MMP_SERVER_FIRST === '1'

export const createServerFirstStoreForRuntime = (
  userDataPath: string,
  env: NodeJS.ProcessEnv = process.env
): ServerAuthStore => new ServerAuthStore({ userDataPath, env })

export function createServerFirstHttpHandler(
  options: ServerFirstHttpHandlerOptions
): ServerFirstHttpHandler {
  const rateLimiter = options.rateLimiter ?? createAuthRateLimiter()

  return async (request, response) => {
    const pathname = parseRequestPathname(request.url)
    if (!pathname) {
      return false
    }
    if (options.clusterControlPlane && isClusterHttpPath(pathname)) {
      await Promise.all([options.store.ready(), options.clusterControlPlane.store.ready()])
      if (!enforceCsrf(request, response, options.store)) {
        return true
      }
      return handleClusterHttpRequest(request, response, {
        controlPlane: options.clusterControlPlane,
        authStore: options.store
      })
    }
    if (!isServerFirstApiPath(pathname)) {
      return false
    }
    try {
      await options.store.ready()
      await dispatchServerFirstApi(pathname, request, response, options, rateLimiter)
    } catch (error) {
      console.error('[server-first] HTTP API request failed:', error)
      sendJson(response, 500, { error: 'internal_error', message: 'Internal server error.' })
    }
    return true
  }
}

async function dispatchServerFirstApi(
  pathname: string,
  request: IncomingMessage,
  response: ServerResponse,
  options: ServerFirstHttpHandlerOptions,
  rateLimiter: SlidingWindowRateLimiter
): Promise<void> {
  const { store } = options
  const method = (request.method ?? 'GET').toUpperCase()
  const trustEnv = store.getTrustProxyEnv()
  if (!enforceCsrf(request, response, store)) {
    return
  }

  if (pathname === '/api/health') {
    if (!requireMethod(method, 'GET, HEAD', response)) {
      return
    }
    sendJson(
      response,
      200,
      {
        ok: true,
        mode: 'server-first',
        runtimeId: options.getRuntimeId(),
        serverName: store.getServerName()
      },
      { headOnly: method === 'HEAD' }
    )
    return
  }

  if (pathname === '/api/server-auth/status') {
    if (!requireMethod(method, 'GET, HEAD', response)) {
      return
    }
    const identity = store.authenticate(extractSessionTokens(request))
    sendJson(
      response,
      200,
      {
        enabled: true,
        initialized: store.isInitialized(),
        authenticated: identity !== null,
        devAutoAuth: identity ? identity.devAutoAuth : store.isDevAutoAuth(),
        ...(identity ? { username: identity.username } : {}),
        serverName: store.getServerName()
      },
      { headOnly: method === 'HEAD' }
    )
    return
  }

  if (
    pathname === '/api/server-auth/setup' ||
    pathname === '/api/server-auth/login' ||
    pathname === '/api/server-auth/password'
  ) {
    await handleAuthCredentialMutation(pathname, method, request, response, store, rateLimiter)
    return
  }

  if (pathname === '/api/server-auth/logout') {
    if (!requireMethod(method, 'POST', response)) {
      return
    }
    await store.revokeSessions(extractSessionTokens(request))
    response.setHeader('Set-Cookie', buildClearSessionCookie(isSecureRequest(request, trustEnv)))
    sendJson(response, 200, { ok: true })
    return
  }

  if (pathname === '/api/server-auth/bootstrap') {
    if (!requireMethod(method, 'POST', response)) {
      return
    }
    const identity = store.authenticate(extractSessionTokens(request))
    if (!identity) {
      sendJson(response, 401, { error: 'unauthorized', message: 'Authentication required.' })
      return
    }
    const derivedEndpoint = deriveServerFirstWsEndpoint(request, store.getPublicUrl(), trustEnv)
    const reach: RuntimePairingReach = isLoopbackEndpoint(derivedEndpoint)
      ? 'this-computer'
      : 'network'
    const offer = options.mintPairingOffer({
      address: derivedEndpoint,
      name: `Web (${identity.username})`,
      reach
    })
    if (!offer.available) {
      sendJson(response, 503, { ok: false, error: offer.reason, message: offer.guidance })
      return
    }
    sendJson(response, 200, {
      ok: true,
      offerUrl: offer.pairingUrl,
      endpoint: offer.endpoint,
      serverName: store.getServerName()
    })
    return
  }

  sendJson(response, 404, { error: 'not_found', message: 'Not found.' })
}

async function handleAuthCredentialMutation(
  pathname: '/api/server-auth/setup' | '/api/server-auth/login' | '/api/server-auth/password',
  method: string,
  request: IncomingMessage,
  response: ServerResponse,
  store: ServerAuthStore,
  rateLimiter: SlidingWindowRateLimiter
): Promise<void> {
  if (!requireMethod(method, 'POST', response)) {
    return
  }
  const trustEnv = store.getTrustProxyEnv()
  const tokens = pathname === '/api/server-auth/password' ? extractSessionTokens(request) : []
  if (pathname === '/api/server-auth/password' && !store.authenticate(tokens)) {
    sendJson(response, 401, { error: 'unauthorized', message: 'Authentication required.' })
    return
  }

  const rateKey = `auth:${resolveClientIp(request, trustEnv)}`
  const limit = rateLimiter.consume(rateKey)
  if (!limit.allowed) {
    response.setHeader('Retry-After', String(limit.retryAfterSeconds))
    sendJson(response, 429, {
      error: 'rate_limited',
      message: 'Too many requests. Please try again later.',
      retryAfterSeconds: limit.retryAfterSeconds
    })
    return
  }

  const bodyResult = await readJsonObjectBody(request)
  if (!bodyResult.ok) {
    if (bodyResult.statusCode === 413) {
      response.setHeader('Connection', 'close')
    }
    sendJson(response, bodyResult.statusCode, {
      error: bodyResult.error,
      message: bodyResult.message
    })
    return
  }

  const { body } = bodyResult
  const result =
    pathname === '/api/server-auth/setup'
      ? await store.setupAdmin({ username: body.username, password: body.password })
      : pathname === '/api/server-auth/login'
        ? await store.login({ username: body.username, password: body.password })
        : await store.changePassword({
            currentPassword: body.currentPassword,
            newPassword: body.newPassword,
            activeTokens: tokens
          })

  if (!result.ok) {
    if (result.code === 'invalid_credentials') {
      rateLimiter.recordFailure(rateKey)
    }
    sendJson(response, authErrorStatus(result.code), {
      error: result.code,
      message: result.message
    })
    return
  }

  rateLimiter.recordSuccess(rateKey)
  response.setHeader(
    'Set-Cookie',
    buildSessionCookie(result.token, isSecureRequest(request, trustEnv))
  )
  if (pathname === '/api/server-auth/password' && 'revokedSessions' in result) {
    sendJson(response, 200, {
      ok: true,
      authenticated: true,
      username: result.username,
      token: result.token,
      revokedSessions: result.revokedSessions,
      serverName: store.getServerName()
    })
    return
  }
  sendJson(response, pathname === '/api/server-auth/setup' ? 201 : 200, {
    initialized: true,
    authenticated: true,
    devAutoAuth: false,
    username: result.username,
    token: result.token,
    serverName: store.getServerName()
  })
}

function authErrorStatus(code: ServerAuthErrorCode): number {
  if (code === 'already_initialized') {
    return 409
  }
  return code === 'invalid_credentials' ? 401 : 400
}

function enforceCsrf(
  request: IncomingMessage,
  response: ServerResponse,
  store: ServerAuthStore
): boolean {
  const csrf = validateCookieMutationCsrf(request, {
    publicUrl: store.getPublicUrl(),
    env: store.getTrustProxyEnv()
  })
  if (!csrf.ok) {
    sendJson(response, csrf.statusCode, { error: csrf.error, message: csrf.message })
    return false
  }
  return true
}

function requireMethod(method: string, allow: string, response: ServerResponse): boolean {
  if (allow.split(', ').includes(method)) {
    return true
  }
  sendMethodNotAllowed(response, allow)
  return false
}

function isServerFirstApiPath(pathname: string): boolean {
  return (
    pathname === '/api/health' ||
    pathname === '/api/server-auth' ||
    pathname.startsWith('/api/server-auth/')
  )
}
