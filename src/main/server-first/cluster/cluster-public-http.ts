import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createJoinRateLimiter, type SlidingWindowRateLimiter } from '../server-auth-rate-limiter'
import {
  readJsonObjectBody,
  resolveClientIp,
  sendJson,
  sendMethodNotAllowed
} from '../server-auth-request'
import type { ClusterControlPlane } from './cluster-control-plane'
import { loadWorkerBundleArtifact, renderPosixJoinInstallerScript } from './cluster-join-script'
import {
  loadOrCreateMasterSigningKey,
  signWorkerManifest,
  type WorkerManifestSigningMetadata
} from './cluster-manifest-signing'
import { sanitizeClusterLabels } from './cluster-store'
import type { ClusterNodeTelemetry, ClusterRuntimeBridgeMode } from './cluster-types'

const joinRateLimiters = new WeakMap<ClusterControlPlane, SlidingWindowRateLimiter>()

export type PublicClusterRouteOptions = {
  joinRateLimiter?: SlidingWindowRateLimiter
  env?: NodeJS.ProcessEnv
}

export async function handlePublicClusterRoute(
  pathname: string,
  method: string,
  request: IncomingMessage,
  response: ServerResponse,
  controlPlane: ClusterControlPlane,
  masterOrigin: string,
  options: PublicClusterRouteOptions = {}
): Promise<boolean> {
  const env = options.env ?? process.env

  if (pathname === '/join.sh') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendMethodNotAllowed(response, 'GET, HEAD')
      return true
    }
    const script = renderPosixJoinInstallerScript(masterOrigin)
    sendText(response, 200, script, 'text/x-shellscript; charset=utf-8', method === 'HEAD')
    return true
  }

  if (pathname === '/api/cluster/worker-manifest') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendMethodNotAllowed(response, 'GET, HEAD')
      return true
    }
    const artifact = await loadWorkerBundleArtifact(env)
    if (!artifact || !artifact.jobsSha256) {
      sendJson(response, 503, {
        error: 'worker_bundle_unavailable',
        message: 'Worker probe bundle was not found on Master.'
      })
      return true
    }
    const signing = await signWorkerManifest({
      version: artifact.version,
      sha256: artifact.sha256,
      jobsSha256: artifact.jobsSha256,
      agentFilePath: artifact.filePath,
      userDataPath: resolveClusterUserDataPath(controlPlane, env),
      env
    })
    sendJson(
      response,
      200,
      {
        version: artifact.version,
        sha256: artifact.sha256,
        jobsSha256: artifact.jobsSha256,
        sizeBytes: artifact.sizeBytes,
        downloadUrl: `${masterOrigin}/api/cluster/worker-agent.mjs`,
        jobsDownloadUrl: `${masterOrigin}/api/cluster/worker-jobs.mjs`,
        ...formatSigningFields(signing)
      },
      { headOnly: method === 'HEAD' }
    )
    return true
  }

  if (pathname === '/api/cluster/worker-agent.mjs' || pathname === '/api/cluster/worker-jobs.mjs') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendMethodNotAllowed(response, 'GET, HEAD')
      return true
    }
    const artifact = await loadWorkerBundleArtifact(env)
    const isJobs = pathname === '/api/cluster/worker-jobs.mjs'
    const source = isJobs ? artifact?.jobsSource : artifact?.source
    const sha256 = isJobs ? artifact?.jobsSha256 : artifact?.sha256
    if (!artifact || !source || !sha256) {
      sendJson(response, 503, {
        error: 'worker_bundle_unavailable',
        message: 'Worker probe bundle was not found on Master.'
      })
      return true
    }
    response.setHeader('X-MMP-Worker-Version', artifact.version)
    response.setHeader('X-MMP-Worker-SHA256', sha256)
    sendText(response, 200, source, 'application/javascript; charset=utf-8', method === 'HEAD')
    return true
  }

  if (pathname === '/api/cluster/join') {
    if (method !== 'POST') {
      sendMethodNotAllowed(response, 'POST')
      return true
    }
    const rateLimiter = options.joinRateLimiter ?? getJoinRateLimiter(controlPlane, env)
    const rateKey = `join:${resolveClientIp(request, env)}`
    const limit = rateLimiter.consume(rateKey)
    if (!limit.allowed) {
      response.setHeader('Retry-After', String(limit.retryAfterSeconds))
      sendJson(response, 429, {
        error: 'rate_limited',
        message: 'Too many join attempts. Please try again later.',
        retryAfterSeconds: limit.retryAfterSeconds
      })
      return true
    }

    const bodyResult = await readJsonObjectBody(request)
    if (!bodyResult.ok) {
      sendJson(response, bodyResult.statusCode, {
        error: bodyResult.error,
        message: bodyResult.message
      })
      return true
    }
    const body = bodyResult.body
    const redeemed = controlPlane.store.redeemJoinToken({
      joinToken: typeof body.token === 'string' ? body.token : '',
      name: typeof body.name === 'string' ? body.name : undefined,
      labels: sanitizeClusterLabels(body.labels),
      agentVersion: typeof body.agentVersion === 'string' ? body.agentVersion : null,
      runtimeBridge: parseRuntimeBridge(body.runtimeBridge),
      telemetry:
        body.telemetry && typeof body.telemetry === 'object'
          ? (body.telemetry as ClusterNodeTelemetry)
          : null
    })
    if (!redeemed.ok) {
      if (redeemed.code !== 'invalid_input') {
        rateLimiter.recordFailure(rateKey)
      }
      sendJson(response, redeemed.code === 'invalid_input' ? 400 : 401, {
        error: redeemed.code,
        message: redeemed.message
      })
      return true
    }
    rateLimiter.recordSuccess(rateKey)

    const signingFields = await resolveJoinSigningFields(controlPlane, env)
    const wsBase = masterOrigin.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')
    sendJson(response, 201, {
      ok: true,
      workerId: redeemed.node.id,
      workerToken: redeemed.workerToken,
      node: redeemed.node,
      tunnelUrl: `${wsBase}/api/cluster/worker-tunnel`,
      ...signingFields
    })
    return true
  }

  return false
}

async function resolveJoinSigningFields(
  controlPlane: ClusterControlPlane,
  env: NodeJS.ProcessEnv
): Promise<Record<string, unknown>> {
  const userDataPath = resolveClusterUserDataPath(controlPlane, env)
  const artifact = await loadWorkerBundleArtifact(env)
  if (artifact && artifact.jobsSha256) {
    const signing = await signWorkerManifest({
      version: artifact.version,
      sha256: artifact.sha256,
      jobsSha256: artifact.jobsSha256,
      agentFilePath: artifact.filePath,
      userDataPath,
      env
    })
    return formatSigningFields(signing)
  }
  const key = await loadOrCreateMasterSigningKey(userDataPath, env)
  return {
    signing: {
      algorithm: 'ed25519',
      mode: 'master',
      keyId: key.keyId,
      publicKey: key.publicKey,
      signature: null
    },
    signingMode: 'master',
    keyId: key.keyId,
    publicKey: key.publicKey,
    signature: null
  }
}

function formatSigningFields(signing: WorkerManifestSigningMetadata): {
  signing: WorkerManifestSigningMetadata
  signingMode: WorkerManifestSigningMetadata['mode']
  keyId: string
  publicKey: string
  signature: string
} {
  return {
    signing,
    signingMode: signing.mode,
    keyId: signing.keyId,
    publicKey: signing.publicKey,
    signature: signing.signature
  }
}

function getJoinRateLimiter(
  controlPlane: ClusterControlPlane,
  env: NodeJS.ProcessEnv
): SlidingWindowRateLimiter {
  const existing = joinRateLimiters.get(controlPlane)
  if (existing) {
    return existing
  }
  const created = createJoinRateLimiter(env)
  joinRateLimiters.set(controlPlane, created)
  return created
}

function resolveClusterUserDataPath(
  controlPlane: ClusterControlPlane,
  env: NodeJS.ProcessEnv
): string {
  if (
    'userDataPath' in controlPlane.store &&
    typeof controlPlane.store.userDataPath === 'string' &&
    controlPlane.store.userDataPath.trim().length > 0
  ) {
    return controlPlane.store.userDataPath
  }
  const statePath = controlPlane.store.getStateFilePath()
  if (statePath) {
    return path.dirname(statePath)
  }
  return env.ORCA_USER_DATA?.trim() || env.MMP_DATA_DIR?.trim() || os.tmpdir()
}

function parseRuntimeBridge(raw: unknown): ClusterRuntimeBridgeMode {
  return raw === 'full' || raw === 'builtin' ? raw : 'probe-only'
}

function sendText(
  response: ServerResponse,
  statusCode: number,
  content: string,
  contentType: string,
  headOnly: boolean
): void {
  if (response.destroyed || response.writableEnded) {
    return
  }
  const body = Buffer.from(content, 'utf8')
  response.statusCode = statusCode
  response.setHeader('Content-Type', contentType)
  response.setHeader('Content-Length', body.length)
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  if (headOnly) {
    response.end()
    return
  }
  response.end(body)
}
