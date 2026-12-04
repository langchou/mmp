import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  isNodeRuntimeTarget,
  NODE_RUNTIME_PIN,
  nodeRuntimeAsset,
  nodeRuntimeReleaseUrl
} from '../../../shared/node-runtime/node-runtime-pin'
import {
  decodePairingOffer,
  encodePairingOffer
} from '../../../shared/remote-runtime/pairing/pairing'
import { sendJson, sendMethodNotAllowed } from '../server-auth-request'
import type { ClusterControlPlane } from './cluster-control-plane'
import { detectLocalOrcadTarget, resolveOrcadBundleForTarget } from './cluster-orcad-bundle-store'

const NODE_BOOTSTRAP_REGEX = /^\/api\/cluster\/nodes\/([a-zA-Z0-9_-]+)\/bootstrap$/

function sendError(res: ServerResponse, status: number, error: string, message: string): true {
  sendJson(res, status, { ok: false, error, message })
  return true
}

function parseRequestedTarget(rawUrl: string | undefined): string | null {
  try {
    return new URL(rawUrl ?? '/', 'http://127.0.0.1').searchParams.get('target')?.trim() || null
  } catch {
    return null
  }
}

export async function handleClusterWorkerRuntimePublicRoute(
  pathname: string,
  method: string,
  request: IncomingMessage,
  response: ServerResponse,
  masterOrigin: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  if (
    pathname !== '/api/cluster/orcad-manifest' &&
    pathname !== '/api/cluster/orcad-bundle.tar.gz'
  ) {
    return false
  }
  if (method !== 'GET' && method !== 'HEAD') {
    sendMethodNotAllowed(response, 'GET, HEAD')
    return true
  }
  const requested = parseRequestedTarget(request.url)
  if (requested !== null && !isNodeRuntimeTarget(requested)) {
    return sendError(response, 400, 'invalid_target', `Unsupported target "${requested}".`)
  }
  const target = requested ?? (await detectLocalOrcadTarget(env))
  const bundle = target ? await resolveOrcadBundleForTarget(target, env) : null
  if (!bundle) {
    return sendError(
      response,
      404,
      'orcad_bundle_not_found',
      'No matching orcad bundle staged on Master.'
    )
  }
  if (pathname === '/api/cluster/orcad-manifest') {
    const asset = nodeRuntimeAsset(bundle.target)
    sendJson(
      response,
      200,
      {
        ok: true,
        target: bundle.target,
        version: bundle.version,
        sha256: bundle.sha256,
        sizeBytes: bundle.sizeBytes,
        runtimeNodeSha256: bundle.runtimeNodeSha256,
        downloadUrl: `${masterOrigin}/api/cluster/orcad-bundle.tar.gz?target=${encodeURIComponent(bundle.target)}`,
        ...(asset
          ? {
              nodeRuntime: {
                version: NODE_RUNTIME_PIN.version,
                archive: asset.archive,
                archiveSha256: asset.archiveSha256,
                executableSha256: asset.executableSha256,
                url: nodeRuntimeReleaseUrl(asset.source, asset.archive)
              }
            }
          : {})
      },
      { headOnly: method === 'HEAD' }
    )
    return true
  }
  if (response.destroyed || response.writableEnded) {
    return true
  }
  response.writeHead(200, {
    'Content-Type': 'application/gzip',
    'Content-Length': bundle.sizeBytes,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-MMP-Orcad-Target': bundle.target,
    'X-MMP-Orcad-Version': bundle.version,
    'X-MMP-Orcad-SHA256': bundle.sha256
  })
  if (method === 'HEAD') {
    response.end()
    return true
  }
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(bundle.archivePath)
    stream.on('error', reject)
    response.on('close', resolve)
    response.on('finish', resolve)
    stream.pipe(response)
  })
  return true
}

export async function handleClusterWorkerRuntimeAuthRoute(
  pathname: string,
  method: string,
  response: ServerResponse,
  controlPlane: ClusterControlPlane,
  masterOrigin: string,
  username: string
): Promise<boolean> {
  const match = pathname.match(NODE_BOOTSTRAP_REGEX)
  if (!match?.[1]) {
    return false
  }
  if (method !== 'POST') {
    sendMethodNotAllowed(response, 'POST')
    return true
  }
  const workerId = match[1]
  const node = controlPlane.store.getNode(workerId)
  if (!node) {
    return sendError(response, 404, 'node_not_found', 'Cluster node not found.')
  }
  if (node.kind !== 'probe-worker') {
    return sendError(response, 400, 'not_worker_node', 'Use /api/server-auth/bootstrap for Master.')
  }
  if (node.status !== 'online' || !controlPlane.tunnelGateway.isWorkerConnected(workerId)) {
    return sendError(response, 503, 'worker_offline', 'Worker node is offline.')
  }
  if (node.runtimeBridge !== 'full') {
    return sendError(response, 503, 'worker_probe_only', 'Worker is in probe-only mode.')
  }
  const wsOrigin = masterOrigin
    .replace(/^https:/i, 'wss:')
    .replace(/^http:/i, 'ws:')
    .replace(/\/+$/, '')
  const proxyEndpoint = `${wsOrigin}/api/cluster/workers/${encodeURIComponent(workerId)}/rpc`
  const outcome = await controlPlane.tunnelGateway.requestWorkerBootstrap(
    workerId,
    `Web (${username})`,
    { endpoint: proxyEndpoint }
  )
  if (!outcome.ok) {
    return sendError(response, outcome.statusCode ?? 503, 'worker_bootstrap_failed', outcome.error)
  }
  const decoded = decodePairingOffer(outcome.offerUrl)
  sendJson(response, 200, {
    ok: true,
    workerId,
    nodeId: workerId,
    nodeName: node.name,
    offerUrl: encodePairingOffer({ ...decoded, endpoint: proxyEndpoint }),
    endpoint: proxyEndpoint,
    publicKeyB64: decoded.publicKeyB64,
    runtimeId: outcome.runtimeId
  })
  return true
}
