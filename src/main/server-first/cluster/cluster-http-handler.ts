import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  extractSessionTokens,
  parseRequestPathname,
  readJsonObjectBody,
  sendJson,
  sendMethodNotAllowed
} from '../server-auth-request'
import type { ServerAuthStore } from '../server-auth-store'
import { listClusterAgentCatalog, normalizeClusterAgentId } from './cluster-agent-catalog'
import type { ClusterControlPlane } from './cluster-control-plane'
import {
  buildWorkerJoinCommands,
  deriveServerFirstHttpOrigin,
  loadWorkerBundleArtifact
} from './cluster-join-script'
import { handlePublicClusterRoute } from './cluster-public-http'
import { handleClusterProjectsAndScheduleRoute } from './cluster-schedule-http'
import {
  handleClusterWorkerRuntimeAuthRoute,
  handleClusterWorkerRuntimePublicRoute
} from './cluster-worker-runtime-http'
import { sanitizeClusterLabels } from './cluster-store'
import type { ClusterJobPayload } from './cluster-types'

export type ClusterHttpHandlerOptions = {
  controlPlane: ClusterControlPlane
  authStore: ServerAuthStore
}

export function isClusterHttpPath(pathname: string): boolean {
  return (
    pathname === '/join.sh' || pathname === '/api/cluster' || pathname.startsWith('/api/cluster/')
  )
}

export async function handleClusterHttpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: ClusterHttpHandlerOptions
): Promise<boolean> {
  const pathname = parseRequestPathname(request.url)
  if (!pathname || !isClusterHttpPath(pathname)) {
    return false
  }
  try {
    await dispatchClusterHttp(pathname, request, response, options)
  } catch (error) {
    console.error('[cluster-http] Request failed:', error)
    sendJson(response, 500, { error: 'internal_error', message: 'Internal cluster error.' })
  }
  return true
}

async function dispatchClusterHttp(
  pathname: string,
  request: IncomingMessage,
  response: ServerResponse,
  options: ClusterHttpHandlerOptions
): Promise<void> {
  const method = (request.method ?? 'GET').toUpperCase()
  const { controlPlane, authStore } = options
  const masterOrigin = deriveServerFirstHttpOrigin(request, authStore.getPublicUrl())

  if (
    await handlePublicClusterRoute(pathname, method, request, response, controlPlane, masterOrigin)
  ) {
    return
  }

  if (
    await handleClusterWorkerRuntimePublicRoute(pathname, method, request, response, masterOrigin)
  ) {
    return
  }

  const identity = authStore.authenticate(extractSessionTokens(request))
  if (!identity) {
    sendJson(response, 401, { error: 'unauthorized', message: 'Authentication required.' })
    return
  }

  if (pathname === '/api/cluster/overview') {
    if (method !== 'GET') {
      sendMethodNotAllowed(response, 'GET')
      return
    }
    const artifact = await Promise.resolve(loadWorkerBundleArtifact())
    sendJson(response, 200, {
      masterName: authStore.getServerName(),
      masterOrigin,
      latestWorkerVersion: artifact?.version ?? null,
      nodes: controlPlane.store.listNodes(),
      projects: controlPlane.store.listProjects(),
      joinTokens: controlPlane.store.listJoinTokens(),
      jobs: controlPlane.store.listJobs(30),
      agentCatalog: listClusterAgentCatalog()
    })
    return
  }

  if (pathname === '/api/cluster/join-tokens') {
    if (method === 'GET') {
      sendJson(response, 200, { tokens: controlPlane.store.listJoinTokens() })
      return
    }
    if (method === 'POST') {
      const bodyResult = await readJsonObjectBody(request)
      if (!bodyResult.ok) {
        sendJson(response, bodyResult.statusCode, {
          error: bodyResult.error,
          message: bodyResult.message
        })
        return
      }
      const body = bodyResult.body
      const created = controlPlane.store.createJoinToken({
        label: typeof body.label === 'string' ? body.label : undefined,
        defaultLabels: sanitizeClusterLabels(body.defaultLabels),
        ttlSeconds: typeof body.ttlSeconds === 'number' ? body.ttlSeconds : undefined,
        singleUse: body.singleUse === true
      })
      const commands = buildWorkerJoinCommands({
        masterOrigin,
        joinToken: created.token,
        labels: created.summary.defaultLabels
      })
      sendJson(response, 201, { token: created.token, summary: created.summary, commands })
      return
    }
    sendMethodNotAllowed(response, 'GET, POST')
    return
  }

  const revokeTokenMatch = pathname.match(/^\/api\/cluster\/join-tokens\/([a-zA-Z0-9_-]+)$/)
  if (revokeTokenMatch?.[1]) {
    if (method !== 'DELETE') {
      sendMethodNotAllowed(response, 'DELETE')
      return
    }
    const revoked = controlPlane.store.revokeJoinToken(revokeTokenMatch[1])
    sendJson(response, revoked ? 200 : 404, { ok: revoked })
    return
  }

  const nodeMatch = pathname.match(/^\/api\/cluster\/nodes\/([a-zA-Z0-9_-]+)$/)
  if (nodeMatch?.[1]) {
    const nodeId = nodeMatch[1]
    if (method === 'PATCH') {
      const bodyResult = await readJsonObjectBody(request)
      if (!bodyResult.ok) {
        sendJson(response, bodyResult.statusCode, {
          error: bodyResult.error,
          message: bodyResult.message
        })
        return
      }
      const body = bodyResult.body
      const updated = controlPlane.store.updateNodeConfig(nodeId, {
        ...(typeof body.name === 'string' ? { name: body.name } : {}),
        ...(typeof body.cordoned === 'boolean' ? { cordoned: body.cordoned } : {}),
        ...(Array.isArray(body.labels) ? { labels: sanitizeClusterLabels(body.labels) } : {})
      })
      sendJson(
        response,
        updated ? 200 : 404,
        updated ? { node: updated } : { error: 'node_not_found' }
      )
      return
    }
    if (method === 'DELETE') {
      const removed = controlPlane.removeNode(nodeId)
      sendJson(
        response,
        removed ? 200 : 400,
        removed
          ? { ok: true }
          : {
              error: 'cannot_remove_node',
              message:
                'Built-in master node cannot be removed (use Cordon instead), or node not found.'
            }
      )
      return
    }
    sendMethodNotAllowed(response, 'PATCH, DELETE')
    return
  }

  const nodeJobsMatch = pathname.match(/^\/api\/cluster\/nodes\/([a-zA-Z0-9_-]+)\/jobs$/)
  if (nodeJobsMatch?.[1]) {
    if (method !== 'POST') {
      sendMethodNotAllowed(response, 'POST')
      return
    }
    const bodyResult = await readJsonObjectBody(request)
    if (!bodyResult.ok) {
      sendJson(response, bodyResult.statusCode, {
        error: bodyResult.error,
        message: bodyResult.message
      })
      return
    }
    const payload = parseJobPayload(bodyResult.body)
    if (!payload) {
      sendJson(response, 400, {
        error: 'invalid_job_payload',
        message: 'Invalid job kind or agentId.'
      })
      return
    }
    const dispatched = controlPlane.dispatchJobToNode(nodeJobsMatch[1], payload)
    if (!dispatched.ok) {
      sendJson(response, dispatched.statusCode, {
        error: dispatched.error,
        message: dispatched.message
      })
      return
    }
    sendJson(response, 202, { job: dispatched.job })
    return
  }

  if (pathname === '/api/cluster/jobs/broadcast') {
    if (method !== 'POST') {
      sendMethodNotAllowed(response, 'POST')
      return
    }
    const bodyResult = await readJsonObjectBody(request)
    if (!bodyResult.ok) {
      sendJson(response, bodyResult.statusCode, {
        error: bodyResult.error,
        message: bodyResult.message
      })
      return
    }
    const payload = parseJobPayload(bodyResult.body)
    if (!payload) {
      sendJson(response, 400, {
        error: 'invalid_job_payload',
        message: 'Invalid broadcast payload.'
      })
      return
    }
    const nodeIds = Array.isArray(bodyResult.body.nodeIds)
      ? bodyResult.body.nodeIds.filter((id): id is string => typeof id === 'string')
      : undefined
    sendJson(response, 202, controlPlane.broadcastJob(payload, nodeIds))
    return
  }

  if (pathname === '/api/cluster/jobs') {
    if (method !== 'GET') {
      sendMethodNotAllowed(response, 'GET')
      return
    }
    sendJson(response, 200, { jobs: controlPlane.store.listJobs(50) })
    return
  }

  const jobDetailMatch = pathname.match(/^\/api\/cluster\/jobs\/([a-zA-Z0-9_-]+)$/)
  if (jobDetailMatch?.[1]) {
    if (method !== 'GET') {
      sendMethodNotAllowed(response, 'GET')
      return
    }
    const job = controlPlane.store.getJob(jobDetailMatch[1])
    sendJson(response, job ? 200 : 404, job ? { job } : { error: 'job_not_found' })
    return
  }

  if (
    await handleClusterWorkerRuntimeAuthRoute(
      pathname,
      method,
      response,
      controlPlane,
      masterOrigin,
      identity.username
    )
  ) {
    return
  }

  if (
    await handleClusterProjectsAndScheduleRoute(pathname, method, request, response, controlPlane)
  ) {
    return
  }

  sendJson(response, 404, { error: 'not_found', message: 'Cluster endpoint not found.' })
}

function parseJobPayload(body: Record<string, unknown>): ClusterJobPayload | null {
  const kind = body.kind
  if (kind === 'cli-install' || kind === 'cli-upgrade') {
    if (typeof body.agentId !== 'string' || !body.agentId.trim()) {
      return null
    }
    return { kind, agentId: normalizeClusterAgentId(body.agentId) }
  }
  if (kind === 'cli-upgrade-all') {
    return { kind }
  }
  if (kind === 'worker-self-update') {
    return {
      kind,
      ...(typeof body.targetVersion === 'string' ? { targetVersion: body.targetVersion } : {})
    }
  }
  return null
}
