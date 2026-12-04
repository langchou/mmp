import type { IncomingMessage, ServerResponse } from 'node:http'
import { readJsonObjectBody, sendJson, sendMethodNotAllowed } from '../server-auth-request'
import { normalizeClusterAgentId } from './cluster-agent-catalog'
import type { ClusterControlPlane } from './cluster-control-plane'
import { selectNodeForWorkspace } from './cluster-scheduler'
import { sanitizeClusterLabels } from './cluster-store'

export async function handleClusterProjectsAndScheduleRoute(
  pathname: string,
  method: string,
  request: IncomingMessage,
  response: ServerResponse,
  controlPlane: ClusterControlPlane
): Promise<boolean> {
  if (pathname === '/api/cluster/projects') {
    if (method === 'GET') {
      sendJson(response, 200, { projects: controlPlane.store.listProjects() })
      return true
    }
    if (method === 'POST') {
      const bodyResult = await readJsonObjectBody(request)
      if (!bodyResult.ok) {
        sendJson(response, bodyResult.statusCode, {
          error: bodyResult.error,
          message: bodyResult.message
        })
        return true
      }
      const body = bodyResult.body
      const saved = controlPlane.store.upsertProject({
        gitUrl: typeof body.gitUrl === 'string' ? body.gitUrl : '',
        name: typeof body.name === 'string' ? body.name : undefined,
        defaultBranch: typeof body.defaultBranch === 'string' ? body.defaultBranch : undefined,
        requiredLabels: sanitizeClusterLabels(body.requiredLabels),
        preferredCli: typeof body.preferredCli === 'string' ? body.preferredCli : null
      })
      if (!saved.ok) {
        sendJson(response, 400, { error: 'invalid_project', message: saved.message })
        return true
      }
      sendJson(response, 201, { project: saved.project })
      return true
    }
    sendMethodNotAllowed(response, 'GET, POST')
    return true
  }

  const projectMatch = pathname.match(/^\/api\/cluster\/projects\/([a-zA-Z0-9_-]+)$/)
  if (projectMatch?.[1]) {
    if (method !== 'DELETE') {
      sendMethodNotAllowed(response, 'DELETE')
      return true
    }
    const deleted = controlPlane.store.deleteProject(projectMatch[1])
    sendJson(response, deleted ? 200 : 404, { ok: deleted })
    return true
  }

  if (pathname !== '/api/cluster/schedule') {
    return false
  }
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
  const project =
    typeof body.projectId === 'string' ? controlPlane.store.getProject(body.projectId) : null
  const gitUrl = (typeof body.gitUrl === 'string' && body.gitUrl.trim()) || project?.gitUrl || ''
  const requiredLabels = sanitizeClusterLabels([
    ...(project?.requiredLabels ?? []),
    ...(Array.isArray(body.requiredLabels) ? body.requiredLabels : [])
  ])
  const requiredCli =
    typeof body.requiredCli === 'string' && body.requiredCli.trim()
      ? body.requiredCli.trim()
      : (project?.preferredCli ?? null)
  const preferredNodeId =
    typeof body.preferredNodeId === 'string' && body.preferredNodeId.trim()
      ? body.preferredNodeId.trim()
      : null

  const decision = selectNodeForWorkspace(controlPlane.store.listNodes(), {
    projectId: project?.id,
    gitUrl,
    requiredCli,
    requiredLabels,
    preferredNodeId,
    autoInstallMissingCli: body.autoInstallMissingCli === true
  })

  if (!decision.ok) {
    sendJson(response, 409, decision)
    return true
  }
  if (body.execute !== true) {
    sendJson(response, 200, { decision })
    return true
  }
  if (!gitUrl) {
    sendJson(response, 400, {
      error: 'git_url_required',
      message: 'A cluster project or Git repository URL is required to hydrate a workspace.'
    })
    return true
  }

  const projectName =
    (typeof body.projectName === 'string' && body.projectName.trim()) ||
    project?.name ||
    'workspace'
  const baseBranch =
    (typeof body.baseBranch === 'string' && body.baseBranch.trim()) ||
    project?.defaultBranch ||
    'main'
  const branchName =
    (typeof body.branchName === 'string' && body.branchName.trim()) ||
    `mmp/${Date.now().toString(36)}`

  const isAsync = body.async === true
  let cliInstallJob: Record<string, unknown> | null = null
  if (decision.needsCliInstall && body.autoInstallMissingCli === true && requiredCli) {
    const installDispatch = controlPlane.dispatchJobToNode(decision.selectedNode.id, {
      kind: 'cli-install',
      agentId: normalizeClusterAgentId(requiredCli)
    })
    if (installDispatch.ok) {
      cliInstallJob = isAsync
        ? installDispatch.job
        : ((await controlPlane.waitForJobCompletion(installDispatch.job.id, 180_000)) ??
          installDispatch.job)
    }
  }

  const hydrateDispatch = controlPlane.dispatchJobToNode(decision.selectedNode.id, {
    kind: 'workspace-hydrate',
    projectId: project?.id ?? 'adhoc',
    projectName,
    gitUrl,
    branchName,
    baseBranch
  })
  if (!hydrateDispatch.ok) {
    sendJson(response, hydrateDispatch.statusCode, {
      error: hydrateDispatch.error,
      message: hydrateDispatch.message,
      decision
    })
    return true
  }

  if (isAsync) {
    sendJson(response, 202, {
      ok: true,
      async: true,
      decision,
      job: hydrateDispatch.job,
      ...(cliInstallJob ? { cliInstallJob } : {})
    })
    return true
  }

  const completedJob =
    (await controlPlane.waitForJobCompletion(hydrateDispatch.job.id, 180_000)) ??
    hydrateDispatch.job
  const failed = completedJob.status === 'failed'
  sendJson(response, failed ? 500 : 200, {
    ok: completedJob.status === 'succeeded',
    ...(failed
      ? {
          error: 'workspace_hydrate_failed',
          message: completedJob.error || 'Failed to hydrate workspace on scheduled node.'
        }
      : {}),
    decision,
    job: completedJob,
    ...(cliInstallJob ? { cliInstallJob } : {}),
    hydrated: completedJob.result
  })
  return true
}
