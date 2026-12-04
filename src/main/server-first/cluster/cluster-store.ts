import path from 'node:path'
import { hashSessionToken, timingSafeHexEqual } from '../server-auth-crypto'
import { ClusterJobStore, type ClusterJobStatusPatch } from './cluster-job-store'
import {
  applyNodeConfigPatch,
  buildMasterNodeSummary,
  buildWorkerNodeSummary,
  CLUSTER_STATE_FILENAME,
  createDefaultClusterState,
  loadPersistedClusterState,
  mergeLoadedClusterState,
  savePersistedClusterState,
  upsertPersistedProject,
  type PersistedClusterState,
  type PersistedWorkerNode
} from './cluster-store-persistence'
import {
  createPersistedJoinToken,
  listActiveJoinTokens,
  redeemPersistedJoinToken,
  revokePersistedJoinToken,
  type RedeemJoinTokenResult
} from './cluster-token-store'
import {
  MASTER_BUILTIN_NODE_ID,
  type ClusterJobPayload,
  type ClusterJobRecord,
  type ClusterJoinTokenSummary,
  type ClusterNodeStatus,
  type ClusterNodeSummary,
  type ClusterNodeTelemetry,
  type ClusterProjectRecord,
  type ClusterRuntimeBridgeMode
} from './cluster-types'

export {
  deriveProjectNameFromGitUrl,
  isValidGitUrl,
  sanitizeClusterLabels
} from './cluster-store-persistence'
export type { RedeemJoinTokenResult }

type LiveStatePatch = {
  status?: ClusterNodeStatus
  telemetry?: ClusterNodeTelemetry
  agentVersion?: string | null
  runtimeBridge?: ClusterRuntimeBridgeMode
}

export class ClusterStore {
  readonly userDataPath: string
  private readonly filePath: string
  private readonly now: () => number
  private readonly jobStore: ClusterJobStore
  private state: PersistedClusterState
  private readonly liveTelemetry = new Map<string, ClusterNodeTelemetry>()
  private readonly liveStatus = new Map<string, ClusterNodeStatus>()
  private readonly liveRuntimeBridge = new Map<string, ClusterRuntimeBridgeMode>()
  private readonly readyPromise: Promise<void>
  private writeChain: Promise<void> = Promise.resolve()
  private loaded = false
  private mutatedBeforeLoad = false

  constructor(options: { userDataPath: string; masterName?: string; now?: () => number }) {
    this.userDataPath = options.userDataPath
    this.filePath = path.join(options.userDataPath, CLUSTER_STATE_FILENAME)
    this.now = options.now ?? (() => Date.now())
    this.jobStore = new ClusterJobStore(this.now, options.userDataPath)
    this.state = createDefaultClusterState(options.masterName, this.now())
    this.liveStatus.set(MASTER_BUILTIN_NODE_ID, 'online')
    this.liveRuntimeBridge.set(MASTER_BUILTIN_NODE_ID, 'builtin')
    this.readyPromise = this.hydrateFromDisk(options.masterName)
  }

  ready(): Promise<void> {
    return this.readyPromise
  }

  async flush(): Promise<void> {
    await this.readyPromise
    await Promise.all([this.writeChain, this.jobStore.flush()])
  }

  flushJobs(): Promise<void> {
    return this.jobStore.flush()
  }

  getStateFilePath(): string {
    return this.filePath
  }

  listNodes(): ClusterNodeSummary[] {
    const masterNode = buildMasterNodeSummary(
      this.state.masterNode,
      this.liveStatus.get(MASTER_BUILTIN_NODE_ID),
      this.liveTelemetry.get(MASTER_BUILTIN_NODE_ID),
      this.now()
    )
    return [masterNode, ...this.state.workers.map((worker) => this.toWorkerSummary(worker))]
  }

  getNode(nodeId: string): ClusterNodeSummary | null {
    return this.listNodes().find((node) => node.id === nodeId) ?? null
  }

  updateMasterTelemetry(telemetry: ClusterNodeTelemetry): void {
    this.liveTelemetry.set(MASTER_BUILTIN_NODE_ID, telemetry)
    this.liveStatus.set(MASTER_BUILTIN_NODE_ID, 'online')
  }

  setNodeLiveState(nodeId: string, patch: LiveStatePatch): ClusterNodeSummary | null {
    if (nodeId === MASTER_BUILTIN_NODE_ID) {
      if (patch.status) {
        this.liveStatus.set(nodeId, patch.status)
      }
      if (patch.telemetry) {
        this.liveTelemetry.set(nodeId, patch.telemetry)
      }
      return this.getNode(nodeId)
    }
    const worker = this.state.workers.find((item) => item.id === nodeId)
    if (!worker) {
      return null
    }
    let dirty = false
    if (patch.status) {
      this.liveStatus.set(nodeId, patch.status)
      if (patch.status === 'offline') {
        this.jobStore.failActiveJobsForNode(nodeId, 'Worker disconnected before job completed.')
      }
    }
    if (patch.telemetry) {
      this.liveTelemetry.set(nodeId, patch.telemetry)
      worker.lastSeenAt = patch.telemetry.collectedAt
    } else if (patch.status === 'online') {
      worker.lastSeenAt = this.now()
    }
    if (patch.agentVersion !== undefined && patch.agentVersion !== worker.agentVersion) {
      worker.agentVersion = patch.agentVersion
      dirty = true
    }
    if (patch.runtimeBridge && patch.runtimeBridge !== worker.runtimeBridge) {
      worker.runtimeBridge = patch.runtimeBridge
      this.liveRuntimeBridge.set(nodeId, patch.runtimeBridge)
      dirty = true
    }
    if (dirty) {
      this.save()
    }
    return this.toWorkerSummary(worker)
  }

  updateNodeConfig(
    nodeId: string,
    patch: { name?: string; cordoned?: boolean; labels?: string[] }
  ): ClusterNodeSummary | null {
    const target =
      nodeId === MASTER_BUILTIN_NODE_ID
        ? this.state.masterNode
        : this.state.workers.find((item) => item.id === nodeId)
    if (!target) {
      return null
    }
    applyNodeConfigPatch(target, patch)
    this.save()
    return this.getNode(nodeId)
  }

  removeWorkerNode(nodeId: string): boolean {
    const index =
      nodeId === MASTER_BUILTIN_NODE_ID
        ? -1
        : this.state.workers.findIndex((worker) => worker.id === nodeId)
    if (index === -1) {
      return false
    }
    this.state.workers.splice(index, 1)
    this.liveTelemetry.delete(nodeId)
    this.liveStatus.delete(nodeId)
    this.liveRuntimeBridge.delete(nodeId)
    this.jobStore.failActiveJobsForNode(nodeId, 'Worker node was removed before job completed.')
    this.save()
    return true
  }

  createJoinToken(
    options: Parameters<typeof createPersistedJoinToken>[2]
  ): ReturnType<typeof createPersistedJoinToken> {
    const created = createPersistedJoinToken(this.state, this.now(), options)
    this.save()
    return created
  }

  listJoinTokens(): ClusterJoinTokenSummary[] {
    return listActiveJoinTokens(this.state, this.now())
  }

  revokeJoinToken(tokenId: string): boolean {
    const revoked = revokePersistedJoinToken(this.state, tokenId, this.now())
    if (revoked) {
      this.save()
    }
    return revoked
  }

  redeemJoinToken(input: Parameters<typeof redeemPersistedJoinToken>[2]): RedeemJoinTokenResult {
    const outcome = redeemPersistedJoinToken(this.state, this.now(), input)
    if (!outcome.ok) {
      return outcome
    }
    if (input.telemetry) {
      this.liveTelemetry.set(outcome.worker.id, input.telemetry)
    }
    this.liveStatus.set(outcome.worker.id, 'offline')
    this.liveRuntimeBridge.set(outcome.worker.id, outcome.worker.runtimeBridge)
    this.save()
    return {
      ok: true,
      node: this.toWorkerSummary(outcome.worker),
      workerToken: outcome.workerToken
    }
  }

  authenticateWorker(workerId: string, workerToken: string): ClusterNodeSummary | null {
    const worker =
      workerId && workerToken ? this.state.workers.find((item) => item.id === workerId) : null
    if (!worker || !timingSafeHexEqual(worker.tokenHash, hashSessionToken(workerToken.trim()))) {
      return null
    }
    return this.toWorkerSummary(worker)
  }

  listProjects(): ClusterProjectRecord[] {
    return this.state.projects.map((p) => ({ ...p, requiredLabels: [...p.requiredLabels] }))
  }

  getProject(projectId: string): ClusterProjectRecord | null {
    return this.state.projects.find((project) => project.id === projectId) ?? null
  }

  upsertProject(
    input: Parameters<typeof upsertPersistedProject>[2]
  ): ReturnType<typeof upsertPersistedProject> {
    const result = upsertPersistedProject(this.state, this.now(), input)
    if (result.ok) {
      this.save()
    }
    return result
  }

  deleteProject(projectId: string): boolean {
    const index = this.state.projects.findIndex((project) => project.id === projectId)
    if (index === -1) {
      return false
    }
    this.state.projects.splice(index, 1)
    this.save()
    return true
  }

  createJob(nodeId: string, nodeName: string, payload: ClusterJobPayload): ClusterJobRecord {
    return this.jobStore.create(nodeId, nodeName, payload)
  }

  updateJobStatus(jobId: string, patch: ClusterJobStatusPatch): ClusterJobRecord | null {
    return this.jobStore.updateStatus(jobId, patch)
  }

  appendJobLog(jobId: string, chunk: string): void {
    this.jobStore.appendLog(jobId, chunk)
  }

  listJobs(limit = 40): ClusterJobRecord[] {
    return this.jobStore.list(limit)
  }

  getJob(jobId: string): ClusterJobRecord | null {
    return this.jobStore.get(jobId)
  }

  onJobChanged(listener: (job: ClusterJobRecord) => void): () => void {
    return this.jobStore.subscribe(listener)
  }

  failActiveJobsForNode(nodeId: string, reason: string): ClusterJobRecord[] {
    return this.jobStore.failActiveJobsForNode(nodeId, reason)
  }

  private async hydrateFromDisk(masterName: string | undefined): Promise<void> {
    const [loaded] = await Promise.all([
      loadPersistedClusterState(this.filePath, masterName, this.now()),
      this.jobStore.ready()
    ])
    if (loaded) {
      if (!this.mutatedBeforeLoad) {
        this.state = loaded
      } else {
        mergeLoadedClusterState(this.state, loaded)
      }
      for (const worker of this.state.workers) {
        if (!this.liveRuntimeBridge.has(worker.id)) {
          this.liveRuntimeBridge.set(worker.id, worker.runtimeBridge)
        }
      }
    }
    this.loaded = true
  }

  private toWorkerSummary(worker: PersistedWorkerNode): ClusterNodeSummary {
    return buildWorkerNodeSummary(
      worker,
      this.liveStatus.get(worker.id),
      this.liveRuntimeBridge.get(worker.id),
      this.liveTelemetry.get(worker.id)
    )
  }

  private save(): void {
    if (!this.loaded) {
      this.mutatedBeforeLoad = true
    }
    const snapshot = structuredClone(this.state)
    this.writeChain = this.writeChain
      .catch(() => {})
      .then(() => this.readyPromise)
      .then(() => savePersistedClusterState(this.filePath, snapshot))
      .catch((error) => {
        console.warn('[cluster-store] Failed to persist cluster state:', error)
      })
  }
}
