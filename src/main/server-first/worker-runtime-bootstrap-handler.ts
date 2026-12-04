import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { decodePairingOffer } from '../../shared/remote-runtime/pairing/pairing'
import { classifyNetworkSource } from '../runtime/rpc/transports/websocket/source-admission/network-source-class'
import type { WebSocketHttpApiHandler } from '../runtime/rpc/transports/websocket/ws-transport'
import {
  parseRequestPathname,
  sendJson,
  sendMethodNotAllowed,
  type JsonBodyReadResult
} from './server-auth-request'

export const WORKER_RUNTIME_SECRET_HEADER = 'x-mmp-worker-secret'
export const WORKER_BOOTSTRAP_OFFER_TTL_MS = 5 * 60_000
const MAX_BOOTSTRAP_BODY_BYTES = 16 * 1024

export type WorkerRuntimeBootstrapOfferResult =
  | { available: true; pairingUrl: string; endpoint: string; deviceId: string }
  | { available: false; reason: string; guidance: string }

export type WorkerRuntimeBootstrapHandlerOptions = {
  secret: string
  getRuntimeId: () => string
  mintPairingOffer: (args: {
    address?: string | null
    name?: string
  }) => WorkerRuntimeBootstrapOfferResult
}

export function readWorkerRuntimeSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.MMP_WORKER_RUNTIME_SECRET?.trim() || env.MMP_WORKER_INTERNAL_SECRET?.trim() || null
}

export function isWorkerRuntimeBootstrapEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return readWorkerRuntimeSecret(env) !== null
}

export function createWorkerRuntimeBootstrapHttpHandler(
  options: WorkerRuntimeBootstrapHandlerOptions
): WebSocketHttpApiHandler {
  return async (request, response) => {
    const pathname = parseRequestPathname(request.url)
    if (pathname !== '/api/worker-runtime/health' && pathname !== '/api/worker-runtime/bootstrap') {
      return false
    }
    if (classifyNetworkSource(request.socket.remoteAddress) !== 'loopback') {
      sendJson(response, 403, {
        ok: false,
        error: 'loopback_only',
        message: 'Worker runtime bootstrap is restricted to loopback.'
      })
      return true
    }
    const provided = readSecretHeader(request)
    if (!provided || !timingSafeSecretEqual(provided, options.secret)) {
      sendJson(response, 401, {
        ok: false,
        error: 'unauthorized',
        message: 'Invalid worker runtime secret.'
      })
      return true
    }

    const method = (request.method ?? 'GET').toUpperCase()
    if (pathname === '/api/worker-runtime/health') {
      if (method !== 'GET' && method !== 'HEAD') {
        sendMethodNotAllowed(response, 'GET, HEAD')
        return true
      }
      sendJson(
        response,
        200,
        { ok: true, mode: 'worker-runtime', runtimeId: options.getRuntimeId() },
        { headOnly: method === 'HEAD' }
      )
      return true
    }

    if (method !== 'POST') {
      sendMethodNotAllowed(response, 'POST')
      return true
    }
    const bodyResult = await readOptionalJsonObjectBody(request)
    if (!bodyResult.ok) {
      sendJson(response, bodyResult.statusCode, {
        ok: false,
        error: bodyResult.error,
        message: bodyResult.message
      })
      return true
    }

    const rawName = bodyResult.body.clientName
    const clientName =
      typeof rawName === 'string' && rawName.trim()
        ? rawName.trim().slice(0, 64)
        : 'MMP Worker Web Client'
    const rawEndpoint = bodyResult.body.endpoint
    const address =
      typeof rawEndpoint === 'string' && rawEndpoint.trim() ? rawEndpoint.trim() : undefined

    const offer = options.mintPairingOffer({ address, name: clientName })
    if (!offer.available) {
      sendJson(response, 503, { ok: false, error: offer.reason, message: offer.guidance })
      return true
    }
    try {
      const decoded = decodePairingOffer(offer.pairingUrl)
      sendJson(response, 200, {
        ok: true,
        offerUrl: offer.pairingUrl,
        endpoint: offer.endpoint,
        deviceId: offer.deviceId,
        publicKeyB64: decoded.publicKeyB64,
        deviceToken: decoded.deviceToken,
        runtimeId: options.getRuntimeId()
      })
    } catch (error) {
      sendJson(response, 500, {
        ok: false,
        error: 'invalid_pairing_offer',
        message: error instanceof Error ? error.message : 'Failed to encode pairing offer.'
      })
    }
    return true
  }
}

function readSecretHeader(request: IncomingMessage): string | null {
  const raw = request.headers[WORKER_RUNTIME_SECRET_HEADER]
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim()
  return value || null
}

function timingSafeSecretEqual(left: string, right: string): boolean {
  const leftDigest = createHash('sha256').update(left, 'utf8').digest()
  const rightDigest = createHash('sha256').update(right, 'utf8').digest()
  return timingSafeEqual(leftDigest, rightDigest)
}

function readOptionalJsonObjectBody(request: IncomingMessage): Promise<JsonBodyReadResult> {
  const declared = Number(request.headers['content-length'] ?? 0)
  if (Number.isFinite(declared) && declared > MAX_BOOTSTRAP_BODY_BYTES) {
    request.resume()
    return Promise.resolve({
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: 'Bootstrap request body exceeds 16 KiB limit.'
    })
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
      if (totalBytes > MAX_BOOTSTRAP_BODY_BYTES) {
        request.pause()
        finish({
          ok: false,
          statusCode: 413,
          error: 'payload_too_large',
          message: 'Bootstrap request body exceeds 16 KiB limit.'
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
        finish({ ok: true, body: {} })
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
        finish({ ok: true, body: Object.fromEntries(Object.entries(parsed)) })
      } catch {
        finish({
          ok: false,
          statusCode: 400,
          error: 'invalid_request',
          message: 'Malformed JSON request body.'
        })
      }
    })
    request.on('error', () =>
      finish({
        ok: false,
        statusCode: 400,
        error: 'invalid_request',
        message: 'Could not read request body.'
      })
    )
  })
}
