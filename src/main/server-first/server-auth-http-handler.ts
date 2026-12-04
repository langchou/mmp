import type { IncomingMessage, ServerResponse } from 'node:http'
import type { RuntimePairingReach } from '../../shared/remote-runtime/pairing/runtime-pairing-reach'
import type { ClusterControlPlane } from './cluster/cluster-control-plane'
import { handleClusterHttpRequest, isClusterHttpPath } from './cluster/cluster-http-handler'
import { ServerAuthStore } from './server-auth-store'
import {
  buildClearSessionCookie,
  buildSessionCookie,
  deriveServerFirstWsEndpoint,
  extractSessionTokens,
  isLoopbackEndpoint,
  isSecureRequest,
  parseRequestPathname,
  readJsonObjectBody,
  sendJson,
  sendMethodNotAllowed
} from './server-auth-request'

export { deriveServerFirstWsEndpoint }

export type ServerFirstPairingOfferResult =
  | { available: true; pairingUrl: string; endpoint: string }
  | { available: false; reason: string; guidance: string }

export type ServerFirstHttpHandlerOptions = {
  store: ServerAuthStore
  clusterControlPlane?: ClusterControlPlane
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

export function isServerFirstEnabled(
  webClientRoot: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return Boolean(webClientRoot) || env.MMP_SERVER_FIRST === '1'
}

export function createServerFirstStoreForRuntime(
  userDataPath: string,
  env: NodeJS.ProcessEnv = process.env
): ServerAuthStore {
  return new ServerAuthStore({ userDataPath, env })
}

export function createServerFirstHttpHandler(
  options: ServerFirstHttpHandlerOptions
): ServerFirstHttpHandler {
  return async (request, response) => {
    const pathname = parseRequestPathname(request.url)
    if (!pathname) {
      return false
    }

    if (options.clusterControlPlane && isClusterHttpPath(pathname)) {
      await options.store.ready()
      await options.clusterControlPlane.store.ready()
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
      await dispatchServerFirstApi(pathname, request, response, options)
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
  options: ServerFirstHttpHandlerOptions
): Promise<void> {
  const { store } = options
  const method = (request.method ?? 'GET').toUpperCase()

  if (pathname === '/api/health') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendMethodNotAllowed(response, 'GET, HEAD')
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
    if (method !== 'GET' && method !== 'HEAD') {
      sendMethodNotAllowed(response, 'GET, HEAD')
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

  if (pathname === '/api/server-auth/setup' || pathname === '/api/server-auth/login') {
    if (method !== 'POST') {
      sendMethodNotAllowed(response, 'POST')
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
    const isSetup = pathname === '/api/server-auth/setup'
    const result = isSetup
      ? await store.setupAdmin({
          username: bodyResult.body.username,
          password: bodyResult.body.password
        })
      : await store.login({
          username: bodyResult.body.username,
          password: bodyResult.body.password
        })
    if (!result.ok) {
      const statusCode =
        result.code === 'already_initialized'
          ? 409
          : result.code === 'invalid_credentials'
            ? 401
            : 400
      sendJson(response, statusCode, { error: result.code, message: result.message })
      return
    }
    response.setHeader('Set-Cookie', buildSessionCookie(result.token, isSecureRequest(request)))
    sendJson(response, isSetup ? 201 : 200, {
      initialized: true,
      authenticated: true,
      devAutoAuth: false,
      username: result.username,
      token: result.token,
      serverName: store.getServerName()
    })
    return
  }

  if (pathname === '/api/server-auth/logout') {
    if (method !== 'POST') {
      sendMethodNotAllowed(response, 'POST')
      return
    }
    await store.revokeSessions(extractSessionTokens(request))
    response.setHeader('Set-Cookie', buildClearSessionCookie(isSecureRequest(request)))
    sendJson(response, 200, { ok: true })
    return
  }

  if (pathname === '/api/server-auth/bootstrap') {
    if (method !== 'POST') {
      sendMethodNotAllowed(response, 'POST')
      return
    }
    const identity = store.authenticate(extractSessionTokens(request))
    if (!identity) {
      sendJson(response, 401, { error: 'unauthorized', message: 'Authentication required.' })
      return
    }

    const derivedEndpoint = deriveServerFirstWsEndpoint(request, store.getPublicUrl())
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

function isServerFirstApiPath(pathname: string): boolean {
  return (
    pathname === '/api/health' ||
    pathname === '/api/server-auth' ||
    pathname.startsWith('/api/server-auth/')
  )
}
