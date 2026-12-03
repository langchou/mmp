import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizePairingUrl } from '../../shared/network/pairing-url'
import { classifyRemotePairingHostname } from '../../shared/remote-runtime/pairing/remote-pairing-address'
import { SERVER_AUTH_SESSION_COOKIE, SERVER_AUTH_SESSION_TTL_SECONDS } from './server-auth-store'

const MAX_JSON_BODY_BYTES = 64 * 1024

export type JsonBodyReadResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; statusCode: 400 | 413; error: string; message: string }

export function deriveServerFirstWsEndpoint(
  request: IncomingMessage,
  publicUrl: string | null
): string | null {
  if (publicUrl) {
    const normalizedPublic = normalizePairingUrl(publicUrl)
    if (normalizedPublic) {
      return normalizedPublic
    }
  }

  const forwardedProto = firstHeaderValue(request.headers['x-forwarded-proto'])?.toLowerCase()
  const scheme =
    forwardedProto === 'https' ||
    forwardedProto === 'wss' ||
    (!forwardedProto && isTlsSocket(request))
      ? 'wss:'
      : 'ws:'

  const rawHost =
    firstHeaderValue(request.headers['x-forwarded-host']) ?? firstHeaderValue(request.headers.host)
  if (!rawHost || /[\s/@\\?#]/.test(rawHost)) {
    return null
  }

  const normalized = normalizePairingUrl(`${scheme}//${rawHost}`)
  if (!normalized) {
    return null
  }
  const parsed = new URL(normalized)
  if (parsed.pathname !== '/' || parsed.search !== '') {
    return null
  }
  return normalized
}

export function extractSessionTokens(request: IncomingMessage): string[] {
  const tokens: string[] = []
  const authHeader = request.headers.authorization
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^\s*Bearer\s+(\S+)\s*$/i)
    if (match?.[1]) {
      tokens.push(match[1])
    }
  }

  const cookieHeader = request.headers.cookie
  if (typeof cookieHeader === 'string') {
    for (const part of cookieHeader.split(';')) {
      const separatorIndex = part.indexOf('=')
      if (separatorIndex === -1) {
        continue
      }
      const name = part.slice(0, separatorIndex).trim()
      if (name !== SERVER_AUTH_SESSION_COOKIE) {
        continue
      }
      const rawValue = part.slice(separatorIndex + 1).trim()
      if (!rawValue) {
        continue
      }
      try {
        tokens.push(decodeURIComponent(rawValue))
      } catch {
        tokens.push(rawValue)
      }
    }
  }
  return tokens
}

export function buildSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${SERVER_AUTH_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SERVER_AUTH_SESSION_TTL_SECONDS}`
  ]
  if (secure) {
    parts.push('Secure')
  }
  return parts.join('; ')
}

export function buildClearSessionCookie(secure: boolean): string {
  const parts = [
    `${SERVER_AUTH_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ]
  if (secure) {
    parts.push('Secure')
  }
  return parts.join('; ')
}

export function isSecureRequest(request: IncomingMessage): boolean {
  const forwardedProto = firstHeaderValue(request.headers['x-forwarded-proto'])?.toLowerCase()
  if (forwardedProto) {
    return forwardedProto === 'https'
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
  const contentLengthHeader = request.headers['content-length']
  if (typeof contentLengthHeader === 'string') {
    const declaredLength = Number(contentLengthHeader)
    if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) {
      request.resume()
      return {
        ok: false,
        statusCode: 413,
        error: 'payload_too_large',
        message: 'Request body exceeds 64 KiB limit.'
      }
    }
  }

  return new Promise<JsonBodyReadResult>((resolve) => {
    const chunks: Buffer[] = []
    let totalBytes = 0
    let settled = false

    const finish = (result: JsonBodyReadResult): void => {
      if (settled) {
        return
      }
      settled = true
      resolve(result)
    }

    request.on('data', (chunk: Buffer | string) => {
      if (settled) {
        return
      }
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
      totalBytes += buffer.length
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        request.pause()
        finish({
          ok: false,
          statusCode: 413,
          error: 'payload_too_large',
          message: 'Request body exceeds 64 KiB limit.'
        })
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
        finish({
          ok: false,
          statusCode: 400,
          error: 'invalid_request',
          message: 'Expected a JSON object body.'
        })
        return
      }
      try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          finish({
            ok: false,
            statusCode: 400,
            error: 'invalid_request',
            message: 'Expected a JSON object body.'
          })
          return
        }
        finish({ ok: true, body: parsed as Record<string, unknown> })
      } catch {
        finish({
          ok: false,
          statusCode: 400,
          error: 'invalid_request',
          message: 'Malformed JSON request body.'
        })
      }
    })

    request.on('error', () => {
      finish({
        ok: false,
        statusCode: 400,
        error: 'invalid_request',
        message: 'Could not read request body.'
      })
    })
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
  if (options.headOnly) {
    response.end()
    return
  }
  response.end(body)
}

function isTlsSocket(request: IncomingMessage): boolean {
  return (
    'encrypted' in request.socket && Boolean((request.socket as { encrypted?: boolean }).encrypted)
  )
}

function firstHeaderValue(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header
  if (typeof value !== 'string') {
    return null
  }
  const first = value.split(',')[0]?.trim()
  return first && first.length > 0 ? first : null
}
