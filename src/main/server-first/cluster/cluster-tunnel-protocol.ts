import type { ClusterNodeTelemetry, ClusterRuntimeBridgeMode } from './cluster-types'

export type WorkerBootstrapOutcome =
  | {
      ok: true
      offerUrl: string
      endpoint: string
      publicKeyB64: string
      deviceToken: string
      runtimeId: string
    }
  | {
      ok: false
      error: string
      statusCode?: number
    }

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
  | {
      type: 'rpc.bootstrap.result'
      requestId: string
      ok: boolean
      offerUrl?: string
      endpoint?: string
      publicKeyB64?: string
      deviceToken?: string
      runtimeId?: string
      error?: string
    }
  | {
      type: 'rpc.bootstrap.ok'
      requestId: string
      offerUrl: string
      endpoint?: string
      publicKeyB64?: string
      deviceToken?: string
      runtimeId?: string
    }
  | {
      type: 'rpc.bootstrap.err'
      requestId: string
      message: string
    }
