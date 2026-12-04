import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizePairingUrl } from '../../shared/network/pairing-url'
import { classifyRemotePairingHostname } from '../../shared/remote-runtime/pairing/remote-pairing-address'
import { isTrustedProxyPeer, resolveClientIp } from './server-auth-rate-limiter'
import { SERVER_AUTH_SESSION_COOKIE, SERVER_AUTH_SESSION_TTL_SECONDS } from './server-auth-store'

export { isTrustedProxyPeer, resolveClientIp }

const MAX_JSON_BODY_BYTES = 64 * 1024
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export type JsonBodyReadResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; statusCode: 400 | 413 | 415; error: string; message: string }

export type CsrfValidationResult =
  | { ok: true }
  | { ok: false; statusCode: 403; error: string; message: string }

export function deriveServerFirstWsEndpoint(
  request: IncomingMessage,
  publicUrl: string | null,
  env: NodeJS.ProcessEnv = process.env
): string | null {
  if (publicUrl) {
    const normalizedPublic = normalizePairingUrl(publicUrl)
    if (normalizedPublic) {
      return normalizedPublic
    }
  }
  const trustProxy = isTrustedProxyPeer(request.socket?.remoteAddress, env)
  const forwardedProto = trustProxy
    ? firstHeaderValue(request.headers['x-forwarded-proto'])?.toLowerCase()
    : null
  const scheme =
    forwardedProto === 'https' ||
    forwardedProto === 'wss' ||
    (!forwardedProto && isTlsSocket(request))
      ? 'wss:'
      : 'ws:'

  const rawHost =
    (trustProxy ? firstHeaderValue(request.headers['x-forwarded-host']) : null) ??
    firstHeaderValue(request.headers.host)
  if (!rawHost || /[\s/@\\?#]/.test(rawHost)) {
    return null
  }
  const normalized = normalizePairingUrl(`${scheme}//${rawHost}`)
  if (!normalized) {
    return null
  }
  const parsed = new URL(normalized)
  return parsed.pathname === '/' && parsed.search === '' ? normalized : null
}

export function extractSessionTokens(request: IncomingMessage): string[] {
  const bearer = extractBearerToken(request)
  const cookies = extractCookieSessionTokens(request)
  return bearer ? [bearer, ...cookies] : cookies
}

export function validateCookieMutationCsrf(
  request: IncomingMessage,
  options: { publicUrl: string | null; env?: NodeJS.ProcessEnv }
): CsrfValidationResult {
  const method = (request.method ?? 'GET').toUpperCase()
  if (
    !MUTATING_METHODS.has(method) ||
    extractBearerToken(request) ||
    extractCookieSessionTokens(request).length === 0
  ) {
    return { ok: true }
  }

  const rawOrigin = firstHeaderValue(request.headers.origin)
  if (rawOrigin) {
    const origin = parseHttpOrigin(rawOrigin)
    const allowed = buildAllowedOrigins(request, options.publicUrl, options.env ?? process.env)
    if (!origin || !allowed.has(origin)) {
      return {
        ok: false,
        statusCode: 403,
        error: 'csrf_origin_mismatch',
        message: 'Cross-origin request rejected.'
      }
    }
  }

  const fetchSite = firstHeaderValue(request.headers['sec-fetch-site'])?.toLowerCase()
  if (fetchSite === 'cross-site') {
    return {
      ok: false,
      statusCode: 403,
      error: 'csrf_origin_mismatch',
      message: 'Cross-site request rejected.'
    }
  }
  return { ok: true }
}

export function buildSessionCookie(token: string, secure: boolean): string {
  return formatSessionCookie(encodeURIComponent(token), SERVER_AUTH_SESSION_TTL_SECONDS, secure)
}

export function buildClearSessionCookie(secure: boolean): string {
  return formatSessionCookie('', 0, secure)
}

export function isSecureRequest(
  request: IncomingMessage,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (isTrustedProxyPeer(request.socket?.remoteAddress, env)) {
    const forwardedProto = firstHeaderValue(request.headers['x-forwarded-proto'])?.toLowerCase()
    if (forwardedProto) {
      return forwardedProto === 'https'
    }
  }
  return isTlsSocket(request)
}

export function isLoopbackEndpoint(endpoint: string | null): boolean {
  if (!endpoint) {
    return true
  }
  try {
    return classifyRemotePairingHostname(new URL(endpoint).hostname) === 'loopback'
  } catch {
    return false
  }
}

export function parseRequestPathname(rawUrl: string | undefined): string | null {
  try {
    return new URL(rawUrl ?? '/', 'http://127.0.0.1').pathname
  } catch {
    return null
  }
}

export async function readJsonObjectBody(request: IncomingMessage): Promise<JsonBodyReadResult> {
  const fail = (
    statusCode: 400 | 413 | 415,
    error: string,
    message: string
  ): JsonBodyReadResult => ({ ok: false, statusCode, error, message })

  const contentType = firstHeaderValue(request.headers['content-type'])?.toLowerCase() ?? ''
  const mediaType = contentType.split(';')[0]?.trim() ?? ''
  if (mediaType !== 'application/json' && !mediaType.endsWith('+json')) {
    request.resume()
    return fail(415, 'unsupported_media_type', 'Content-Type must be application/json.')
  }

  const declaredLength = Number(request.headers['content-length'])
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) {
    request.resume()
    return fail(413, 'payload_too_large', 'Request body exceeds 64 KiB limit.')
  }

  return new Promise<JsonBodyReadResult>((resolve) => {
    const chunks: Buffer[] = []
    let totalBytes = 0
    let settled = false
    const finish = (result: JsonBodyReadResult): void => {
      if (!settled) {
        settled = true
        resolve(result)
      }
    }

    request.on('data', (chunk: Buffer | string) => {
      if (settled) {
        return
      }
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
      totalBytes += buffer.length
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        request.pause()
        finish(fail(413, 'payload_too_large', 'Request body exceeds 64 KiB limit.'))
        return
      }
      chunks.push(buffer)
    })
    request.on('end', () => {
      if (settled) {
        return
      }
      const raw = Buffer.concat(chunks, totalBytes).toString('utf8').trim()
      if (!raw) {
        finish(fail(400, 'invalid_request', 'Expected a JSON object body.'))
        return
      }
      try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          finish(fail(400, 'invalid_request', 'Expected a JSON object body.'))
          return
        }
        finish({ ok: true, body: Object.fromEntries(Object.entries(parsed)) })
      } catch {
        finish(fail(400, 'invalid_request', 'Malformed JSON request body.'))
      }
    })
    request.on('error', () => finish(fail(400, 'invalid_request', 'Could not read request body.')))
  })
}

export function sendMethodNotAllowed(response: ServerResponse, allow: string): void {
  if (response.destroyed || response.writableEnded) {
    return
  }
  response.setHeader('Allow', allow)
  sendJson(response, 405, { error: 'method_not_allowed', message: 'Method not allowed.' })
}

export function sendJson(
  response: ServerResponse,
  statusCode: number,
  payload: unknown,
  options: { headOnly?: boolean } = {}
): void {
  if (response.destroyed || response.writableEnded) {
    return
  }
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Content-Length', body.length)
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.end(options.headOnly ? undefined : body)
}

function formatSessionCookie(value: string, maxAge: number, secure: boolean): string {
  const parts = [
    `${SERVER_AUTH_SESSION_COOKIE}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`
  ]
  if (secure) {
    parts.push('Secure')
  }
  return parts.join('; ')
}

function extractBearerToken(request: IncomingMessage): string | null {
  const authHeader = request.headers.authorization
  return typeof authHeader === 'string'
    ? (authHeader.match(/^\s*Bearer\s+(\S+)\s*$/i)?.[1] ?? null)
    : null
}

function extractCookieSessionTokens(request: IncomingMessage): string[] {
  const cookieHeader = request.headers.cookie
  if (typeof cookieHeader !== 'string') {
    return []
  }
  const tokens: string[] = []
  for (const part of cookieHeader.split(';')) {
    const sep = part.indexOf('=')
    const rawValue = sep === -1 ? '' : part.slice(sep + 1).trim()
    if (sep === -1 || part.slice(0, sep).trim() !== SERVER_AUTH_SESSION_COOKIE || !rawValue) {
      continue
    }
    try {
      tokens.push(decodeURIComponent(rawValue))
    } catch {
      tokens.push(rawValue)
    }
  }
  return tokens
}

function buildAllowedOrigins(
  request: IncomingMessage,
  publicUrl: string | null,
  env: NodeJS.ProcessEnv
): Set<string> {
  const allowed = new Set<string>()
  const wsEndpoint = deriveServerFirstWsEndpoint(request, null, env)
  const derived = wsEndpoint
    ? parseHttpOrigin(wsEndpoint.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:'))
    : null
  if (derived) {
    allowed.add(derived)
  }
  const publicOrigin = publicUrl ? parseHttpOrigin(publicUrl) : null
  if (publicOrigin) {
    allowed.add(publicOrigin)
  }
  return allowed
}

function parseHttpOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null
  } catch {
    return null
  }
}

function isTlsSocket(request: IncomingMessage): boolean {
  return 'encrypted' in request.socket && Boolean(request.socket.encrypted)
}

function firstHeaderValue(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header
  const first = typeof value === 'string' ? value.split(',')[0]?.trim() : null
  return first && first.length > 0 ? first : null
}
