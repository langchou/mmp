import type { IncomingMessage, ServerResponse } from 'node:http'
import { readJsonObjectBody, sendJson, sendMethodNotAllowed } from '../server-auth-request'
import type { ClusterControlPlane } from './cluster-control-plane'
import { loadWorkerBundleArtifact, renderPosixJoinInstallerScript } from './cluster-join-script'
import { sanitizeClusterLabels } from './cluster-store'
import type { ClusterNodeTelemetry, ClusterRuntimeBridgeMode } from './cluster-types'

export async function handlePublicClusterRoute(
  pathname: string,
  method: string,
  request: IncomingMessage,
  response: ServerResponse,
  controlPlane: ClusterControlPlane,
  masterOrigin: string
): Promise<boolean> {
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
    const artifact = await loadWorkerBundleArtifact()
    if (!artifact) {
      sendJson(response, 503, {
        error: 'worker_bundle_unavailable',
        message: 'Worker probe bundle was not found on Master.'
      })
      return true
    }
    sendJson(
      response,
      200,
      {
        version: artifact.version,
        sha256: artifact.sha256,
        jobsSha256: artifact.jobsSha256,
        sizeBytes: artifact.sizeBytes,
        downloadUrl: `${masterOrigin}/api/cluster/worker-agent.mjs`,
        jobsDownloadUrl: `${masterOrigin}/api/cluster/worker-jobs.mjs`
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
    const artifact = await loadWorkerBundleArtifact()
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
      sendJson(response, redeemed.code === 'invalid_input' ? 400 : 401, {
        error: redeemed.code,
        message: redeemed.message
      })
      return true
    }
    const wsBase = masterOrigin.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')
    sendJson(response, 201, {
      ok: true,
      workerId: redeemed.node.id,
      workerToken: redeemed.workerToken,
      node: redeemed.node,
      tunnelUrl: `${wsBase}/api/cluster/worker-tunnel`
    })
    return true
  }

  return false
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
