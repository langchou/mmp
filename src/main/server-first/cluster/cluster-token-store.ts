import { randomBytes, randomUUID } from 'node:crypto'
import { hashSessionToken, timingSafeHexEqual } from '../server-auth-crypto'
import {
  sanitizeClusterLabels,
  type PersistedClusterState,
  type PersistedJoinToken,
  type PersistedWorkerNode
} from './cluster-store-persistence'
import type {
  ClusterJoinTokenSummary,
  ClusterNodeSummary,
  ClusterNodeTelemetry,
  ClusterRuntimeBridgeMode
} from './cluster-types'

const DEFAULT_JOIN_TOKEN_TTL_MS = 24 * 60 * 60 * 1000
const MIN_JOIN_TOKEN_TTL_MS = 5 * 60 * 1000
const MAX_JOIN_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000

export type RedeemJoinTokenResult =
  | { ok: true; node: ClusterNodeSummary; workerToken: string }
  | {
      ok: false
      code: 'invalid_token' | 'expired_token' | 'token_exhausted' | 'invalid_input'
      message: string
    }

export function createPersistedJoinToken(
  state: PersistedClusterState,
  now: number,
  options: {
    label?: string
    defaultLabels?: string[]
    ttlSeconds?: number
    singleUse?: boolean
  }
): { token: string; summary: ClusterJoinTokenSummary } {
  const rawTtlMs =
    typeof options.ttlSeconds === 'number' && Number.isFinite(options.ttlSeconds)
      ? Math.floor(options.ttlSeconds * 1000)
      : DEFAULT_JOIN_TOKEN_TTL_MS
  const ttlMs = Math.min(MAX_JOIN_TOKEN_TTL_MS, Math.max(MIN_JOIN_TOKEN_TTL_MS, rawTtlMs))
  const token = `mmp_join_${randomBytes(24).toString('hex')}`
  const record: PersistedJoinToken = {
    id: `tok_${randomUUID().slice(0, 8)}`,
    tokenHash: hashSessionToken(token),
    label: (options.label?.trim() || 'Worker 接入令牌').slice(0, 64),
    defaultLabels: sanitizeClusterLabels(options.defaultLabels ?? []),
    singleUse: options.singleUse === true,
    usedCount: 0,
    createdAt: now,
    expiresAt: now + ttlMs,
    revokedAt: null
  }
  state.joinTokens = state.joinTokens.filter(
    (item) => item.revokedAt === null && item.expiresAt > now
  )
  state.joinTokens.unshift(record)
  state.joinTokens = state.joinTokens.slice(0, 32)
  return { token, summary: toJoinTokenSummary(record) }
}

export function listActiveJoinTokens(
  state: PersistedClusterState,
  now: number
): ClusterJoinTokenSummary[] {
  return state.joinTokens
    .filter((token) => !token.revokedAt && token.expiresAt > now)
    .map(toJoinTokenSummary)
}

export function revokePersistedJoinToken(
  state: PersistedClusterState,
  tokenId: string,
  now: number
): boolean {
  const record = state.joinTokens.find((item) => item.id === tokenId)
  if (!record || record.revokedAt !== null) {
    return false
  }
  record.revokedAt = now
  return true
}

export function redeemPersistedJoinToken(
  state: PersistedClusterState,
  now: number,
  input: {
    joinToken: string
    name?: string
    labels?: string[]
    agentVersion?: string | null
    runtimeBridge?: ClusterRuntimeBridgeMode
    telemetry?: ClusterNodeTelemetry | null
  }
):
  | { ok: true; worker: PersistedWorkerNode; workerToken: string }
  | {
      ok: false
      code: 'invalid_token' | 'expired_token' | 'token_exhausted' | 'invalid_input'
      message: string
    } {
  const rawToken = typeof input.joinToken === 'string' ? input.joinToken.trim() : ''
  if (!rawToken) {
    return { ok: false, code: 'invalid_token', message: 'Join token is required.' }
  }
  const candidateHash = hashSessionToken(rawToken)
  const tokenRecord = state.joinTokens.find((item) =>
    timingSafeHexEqual(item.tokenHash, candidateHash)
  )
  if (!tokenRecord || tokenRecord.revokedAt !== null) {
    return { ok: false, code: 'invalid_token', message: 'Invalid or revoked join token.' }
  }
  if (tokenRecord.expiresAt <= now) {
    return { ok: false, code: 'expired_token', message: 'Join token has expired.' }
  }
  if (tokenRecord.singleUse && tokenRecord.usedCount >= 1) {
    return {
      ok: false,
      code: 'token_exhausted',
      message: 'Single-use join token has already been redeemed.'
    }
  }

  const workerId = `worker-${randomUUID().slice(0, 8)}`
  const workerToken = `mmp_wk_${randomBytes(32).toString('hex')}`
  const mergedLabels = sanitizeClusterLabels([
    ...tokenRecord.defaultLabels,
    ...(input.labels ?? []),
    ...(input.telemetry?.platform ? [input.telemetry.platform] : []),
    ...(input.telemetry?.arch ? [input.telemetry.arch] : [])
  ])
  const derivedName =
    (typeof input.name === 'string' && input.name.trim()) ||
    input.telemetry?.hostname?.trim() ||
    workerId

  const worker: PersistedWorkerNode = {
    id: workerId,
    name: derivedName.slice(0, 64),
    tokenHash: hashSessionToken(workerToken),
    cordoned: false,
    labels: mergedLabels,
    agentVersion: input.agentVersion ?? null,
    runtimeBridge: input.runtimeBridge ?? 'probe-only',
    createdAt: now,
    lastSeenAt: now
  }
  tokenRecord.usedCount += 1
  state.workers.push(worker)
  return { ok: true, worker, workerToken }
}

function toJoinTokenSummary(token: PersistedJoinToken): ClusterJoinTokenSummary {
  return {
    id: token.id,
    label: token.label,
    defaultLabels: [...token.defaultLabels],
    singleUse: token.singleUse,
    usedCount: token.usedCount,
    createdAt: token.createdAt,
    expiresAt: token.expiresAt,
    revokedAt: token.revokedAt
  }
}
