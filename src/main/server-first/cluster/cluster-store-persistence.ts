import { randomBytes, randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ClusterProjectRecord, ClusterRuntimeBridgeMode } from './cluster-types'

export const CLUSTER_STATE_FILENAME = 'cluster-state.json'
export const CLUSTER_STATE_VERSION = 1

export type PersistedWorkerNode = {
  id: string
  name: string
  tokenHash: string
  cordoned: boolean
  labels: string[]
  agentVersion: string | null
  runtimeBridge: ClusterRuntimeBridgeMode
  createdAt: number
  lastSeenAt: number
}

export type PersistedJoinToken = {
  id: string
  tokenHash: string
  label: string
  defaultLabels: string[]
  singleUse: boolean
  usedCount: number
  createdAt: number
  expiresAt: number
  revokedAt: number | null
}

export type PersistedMasterNodeConfig = {
  name: string
  cordoned: boolean
  labels: string[]
  createdAt: number
}

export type PersistedClusterState = {
  version: typeof CLUSTER_STATE_VERSION
  masterNode: PersistedMasterNodeConfig
  workers: PersistedWorkerNode[]
  joinTokens: PersistedJoinToken[]
  projects: ClusterProjectRecord[]
}

export function sanitizeClusterLabels(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return []
  }
  const seen = new Set<string>()
  const labels: string[] = []
  for (const raw of input) {
    if (typeof raw !== 'string') {
      continue
    }
    const normalized = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32)
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized)
      labels.push(normalized)
    }
    if (labels.length >= 16) {
      break
    }
  }
  return labels
}

export function deriveProjectNameFromGitUrl(gitUrl: string): string {
  const cleaned = gitUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
  const segments = cleaned.split(/[/:]/)
  let tail = 'project'
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (segments[i]) {
      tail = segments[i]
      break
    }
  }
  return tail.slice(0, 64)
}

export function isValidGitUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512 || trimmed.startsWith('-')) {
    return false
  }
  if (/[\r\n\t\0]/.test(trimmed)) {
    return false
  }
  return (
    /^https?:\/\/[^\s]+$/i.test(trimmed) ||
    /^ssh:\/\/[^\s]+$/i.test(trimmed) ||
    /^git:\/\/[^\s]+$/i.test(trimmed) ||
    /^file:\/\/[^\s]+$/i.test(trimmed) ||
    /^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+:[^\s]+$/.test(trimmed) ||
    path.isAbsolute(trimmed)
  )
}

export function loadPersistedClusterState(
  filePath: string,
  masterName: string | undefined,
  now: number
): PersistedClusterState {
  const fallback: PersistedClusterState = {
    version: CLUSTER_STATE_VERSION,
    masterNode: {
      name: (masterName?.trim() || `${os.hostname()} (Master)`).slice(0, 64),
      cordoned: false,
      labels: sanitizeClusterLabels(['master', process.platform, process.arch]),
      createdAt: now
    },
    workers: [],
    joinTokens: [],
    projects: []
  }

  if (!existsSync(filePath)) {
    return fallback
  }

  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<PersistedClusterState>
    if (raw.version !== CLUSTER_STATE_VERSION) {
      return fallback
    }
    return {
      version: CLUSTER_STATE_VERSION,
      masterNode: {
        name:
          typeof raw.masterNode?.name === 'string' && raw.masterNode.name.trim()
            ? raw.masterNode.name.trim().slice(0, 64)
            : fallback.masterNode.name,
        cordoned: raw.masterNode?.cordoned === true,
        labels: sanitizeClusterLabels(raw.masterNode?.labels ?? fallback.masterNode.labels),
        createdAt:
          typeof raw.masterNode?.createdAt === 'number'
            ? raw.masterNode.createdAt
            : fallback.masterNode.createdAt
      },
      workers: Array.isArray(raw.workers) ? raw.workers : [],
      joinTokens: Array.isArray(raw.joinTokens) ? raw.joinTokens : [],
      projects: Array.isArray(raw.projects) ? raw.projects : []
    }
  } catch (error) {
    console.warn('[cluster-store] Could not parse persisted state, starting fresh:', error)
    return fallback
  }
}

export function upsertPersistedProject(
  state: PersistedClusterState,
  now: number,
  input: {
    gitUrl: string
    name?: string
    defaultBranch?: string
    requiredLabels?: string[]
    preferredCli?: string | null
  }
): { ok: true; project: ClusterProjectRecord } | { ok: false; message: string } {
  const gitUrl = input.gitUrl.trim()
  if (!isValidGitUrl(gitUrl)) {
    return { ok: false, message: '请输入有效的 Git 仓库地址（支持 HTTPS、SSH 或绝对路径）。' }
  }
  const existing = state.projects.find(
    (project) => project.gitUrl.toLowerCase() === gitUrl.toLowerCase()
  )
  const name = (input.name?.trim() || deriveProjectNameFromGitUrl(gitUrl)).slice(0, 64)
  const defaultBranch = (input.defaultBranch?.trim() || 'main').slice(0, 64)
  const requiredLabels = sanitizeClusterLabels(input.requiredLabels ?? [])
  const preferredCli = input.preferredCli?.trim() || null
  if (existing) {
    Object.assign(existing, { name, defaultBranch, requiredLabels, preferredCli, updatedAt: now })
    return { ok: true, project: { ...existing, requiredLabels: [...existing.requiredLabels] } }
  }
  const project: ClusterProjectRecord = {
    id: `proj_${randomUUID().slice(0, 8)}`,
    name,
    gitUrl,
    defaultBranch,
    requiredLabels,
    preferredCli,
    createdAt: now,
    updatedAt: now
  }
  state.projects.unshift(project)
  return { ok: true, project: { ...project, requiredLabels: [...project.requiredLabels] } }
}

export function savePersistedClusterState(filePath: string, state: PersistedClusterState): void {
  const dir = path.dirname(filePath)
  mkdirSync(dir, { recursive: true })
  const tempPath = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  try {
    writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600
    })
    if (process.platform !== 'win32') {
      chmodSync(tempPath, 0o600)
    }
    renameSync(tempPath, filePath)
  } catch (error) {
    try {
      unlinkSync(tempPath)
    } catch {
      // Ignore cleanup failures.
    }
    throw error
  }
}
