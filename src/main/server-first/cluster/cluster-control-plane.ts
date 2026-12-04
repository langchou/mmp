import {
  MASTER_BUILTIN_NODE_ID,
  type ClusterJobPayload,
  type ClusterJobRecord,
  type ClusterNodeSummary
} from './cluster-types'
import { collectHostTelemetry } from './cluster-host-probe'
import { runLocalClusterJob } from './cluster-job-runner'
import { ClusterStore } from './cluster-store'
import { ClusterTunnelGateway } from './cluster-tunnel-gateway'
import type { ServerAuthStore } from '../server-auth-store'

const MASTER_TELEMETRY_REFRESH_MS = 30_000

export class ClusterControlPlane {
  readonly store: ClusterStore
  readonly tunnelGateway: ClusterTunnelGateway
  private readonly userDataPath: string
  private readonly telemetryTimer: NodeJS.Timeout
  private stopped = false

  constructor(options: { userDataPath: string; authStore: ServerAuthStore; masterName?: string }) {
    this.userDataPath = options.userDataPath
    this.store = new ClusterStore({
      userDataPath: options.userDataPath,
      masterName: options.masterName
    })
    this.tunnelGateway = new ClusterTunnelGateway({
      store: this.store,
      authStore: options.authStore
    })

    void this.refreshMasterTelemetry()
    this.telemetryTimer = setInterval(() => {
      void this.refreshMasterTelemetry()
    }, MASTER_TELEMETRY_REFRESH_MS)
    this.telemetryTimer.unref()
  }

  async refreshMasterTelemetry(): Promise<void> {
    if (this.stopped) {
      return
    }
    try {
      const telemetry = await collectHostTelemetry({ dataDir: this.userDataPath })
      if (!this.stopped) {
        this.store.updateMasterTelemetry(telemetry)
      }
    } catch (error) {
      console.warn('[cluster] Failed to collect master telemetry:', error)
    }
  }

  dispatchJobToNode(
    nodeId: string,
    payload: ClusterJobPayload
  ):
    | { ok: true; job: ClusterJobRecord }
    | { ok: false; statusCode: number; error: string; message: string } {
    const node = this.store.getNode(nodeId)
    if (!node) {
      return {
        ok: false,
        statusCode: 404,
        error: 'node_not_found',
        message: `Node "${nodeId}" not found.`
      }
    }

    if (nodeId === MASTER_BUILTIN_NODE_ID) {
      const job = this.store.createJob(node.id, node.name, payload)
      this.runBuiltInJobAsync(job.id, payload)
      return { ok: true, job }
    }

    if (!this.tunnelGateway.isWorkerConnected(nodeId)) {
      return {
        ok: false,
        statusCode: 409,
        error: 'node_offline',
        message: `Worker "${node.name}" is currently offline.`
      }
    }

    const job = this.store.createJob(node.id, node.name, payload)
    const sent = this.tunnelGateway.dispatchJob(nodeId, job.id, payload)
    if (!sent) {
      this.store.updateJobStatus(job.id, {
        status: 'failed',
        exitCode: 1,
        error: 'Failed to dispatch job over worker tunnel.'
      })
      return {
        ok: false,
        statusCode: 409,
        error: 'dispatch_failed',
        message: `Could not reach worker "${node.name}".`
      }
    }
    return { ok: true, job }
  }

  broadcastJob(
    payload: ClusterJobPayload,
    nodeIds?: readonly string[]
  ): { jobs: ClusterJobRecord[]; skipped: { nodeId: string; reason: string }[] } {
    const allNodes = this.store.listNodes()
    const targets: ClusterNodeSummary[] =
      nodeIds && nodeIds.length > 0
        ? allNodes.filter((node) => nodeIds.includes(node.id))
        : allNodes.filter((node) => node.status === 'online')

    const jobs: ClusterJobRecord[] = []
    const skipped: { nodeId: string; reason: string }[] = []

    for (const node of targets) {
      if (node.id === MASTER_BUILTIN_NODE_ID && payload.kind === 'worker-self-update') {
        skipped.push({
          nodeId: node.id,
          reason: '内置 Master 节点随主服务版本同步，无需单独自更新'
        })
        continue
      }
      const dispatched = this.dispatchJobToNode(node.id, payload)
      if (dispatched.ok) {
        jobs.push(dispatched.job)
      } else {
        skipped.push({ nodeId: node.id, reason: dispatched.message })
      }
    }

    return { jobs, skipped }
  }

  waitForJobCompletion(jobId: string, timeoutMs = 120_000): Promise<ClusterJobRecord | null> {
    const existing = this.store.getJob(jobId)
    if (!existing) {
      return Promise.resolve(null)
    }
    if (existing.status === 'succeeded' || existing.status === 'failed') {
      return Promise.resolve(existing)
    }

    return new Promise((resolve) => {
      let settled = false
      const finish = (job: ClusterJobRecord | null): void => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timer)
        unsubscribe()
        resolve(job)
      }

      const timer = setTimeout(() => {
        finish(this.store.getJob(jobId))
      }, timeoutMs)
      timer.unref()

      const unsubscribe = this.store.onJobChanged((job) => {
        if (job.id === jobId && (job.status === 'succeeded' || job.status === 'failed')) {
          finish(job)
        }
      })
    })
  }

  removeNode(nodeId: string): boolean {
    if (nodeId === MASTER_BUILTIN_NODE_ID) {
      return false
    }
    this.tunnelGateway.disconnectWorker(nodeId, 'Node removed by administrator')
    return this.store.removeWorkerNode(nodeId)
  }

  flush(): Promise<void> {
    return this.store.flush()
  }

  stop(): void {
    this.stopped = true
    clearInterval(this.telemetryTimer)
    this.tunnelGateway.stop()
    void this.store.flushJobs()
  }

  async stopAsync(): Promise<void> {
    this.stop()
    await this.store.flush()
  }

  private runBuiltInJobAsync(jobId: string, payload: ClusterJobPayload): void {
    this.store.updateJobStatus(jobId, { status: 'running' })
    void runLocalClusterJob({
      payload,
      dataDir: this.userDataPath,
      onLog: (chunk) => this.store.appendJobLog(jobId, chunk)
    })
      .then(async (outcome) => {
        this.store.updateJobStatus(jobId, {
          status: outcome.ok ? 'succeeded' : 'failed',
          exitCode: outcome.exitCode,
          error: outcome.error ?? null,
          result: outcome.result ?? null
        })
        await this.refreshMasterTelemetry()
      })
      .catch((error) => {
        this.store.updateJobStatus(jobId, {
          status: 'failed',
          exitCode: 1,
          error: error instanceof Error ? error.message : String(error)
        })
      })
  }
}
