import type { ClusterNodeTelemetry, ClusterRuntimeBridgeMode } from './cluster-types'

export type WorkerInboundMessage =
  | {
      type: 'hello'
      workerId: string
      workerToken: string
      agentVersion?: string
      runtimeBridge?: ClusterRuntimeBridgeMode
      telemetry?: ClusterNodeTelemetry
    }
  | {
      type: 'heartbeat'
      telemetry?: ClusterNodeTelemetry
      agentVersion?: string
      runtimeBridge?: ClusterRuntimeBridgeMode
    }
  | { type: 'job.started'; jobId: string }
  | { type: 'job.log'; jobId: string; chunk: string }
  | {
      type: 'job.result'
      jobId: string
      ok: boolean
      exitCode: number
      error?: string
      result?: Record<string, unknown>
      telemetry?: ClusterNodeTelemetry
    }
  | { type: 'rpc.open.ok'; streamId: string }
  | { type: 'rpc.open.err'; streamId: string; message: string }
  | { type: 'rpc.frame'; streamId: string; binary?: boolean; data: string }
  | { type: 'rpc.close'; streamId: string; code?: number; reason?: string }
