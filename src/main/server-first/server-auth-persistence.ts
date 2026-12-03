import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { dirname } from 'node:path'
import { isHex, type StoredAdminRecord, type StoredSessionRecord } from './server-auth-crypto'

export type StoredServerAuthState = {
  version: 1
  admin: StoredAdminRecord | null
  sessions: StoredSessionRecord[]
}

export function readServerAuthState(filePath: string, now: number): StoredServerAuthState {
  if (!existsSync(filePath)) {
    return { version: 1, admin: null, sessions: [] }
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    return sanitizeStoredState(parsed, now)
  } catch (error) {
    console.warn(
      '[server-auth] Could not read server-auth state; treating as uninitialized:',
      error
    )
    return { version: 1, admin: null, sessions: [] }
  }
}

export function writeServerAuthStateAtomic(filePath: string, state: StoredServerAuthState): void {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
  const tmpPath = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  const serialized = `${JSON.stringify(state, null, 2)}\n`
  try {
    writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 })
    if (process.platform !== 'win32') {
      chmodSync(tmpPath, 0o600)
    }
    renameSync(tmpPath, filePath)
  } catch (error) {
    try {
      unlinkSync(tmpPath)
    } catch {
      // Ignore cleanup errors for partial temp files.
    }
    throw error
  }
}

export function pruneExpiredSessions(
  sessions: readonly StoredSessionRecord[],
  now: number
): StoredSessionRecord[] {
  return sessions.filter((session) => session.expiresAt > now)
}

function sanitizeStoredState(raw: unknown, now: number): StoredServerAuthState {
  if (typeof raw !== 'object' || raw === null) {
    return { version: 1, admin: null, sessions: [] }
  }
  const candidate = raw as Partial<StoredServerAuthState>
  const admin = sanitizeAdminRecord(candidate.admin)
  const sessions = Array.isArray(candidate.sessions)
    ? candidate.sessions
        .map(sanitizeSessionRecord)
        .filter((item): item is StoredSessionRecord => item !== null && item.expiresAt > now)
    : []
  return { version: 1, admin, sessions }
}

function sanitizeAdminRecord(raw: unknown): StoredAdminRecord | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const record = raw as Partial<StoredAdminRecord>
  if (
    typeof record.username !== 'string' ||
    record.username.trim().length === 0 ||
    typeof record.passwordSaltHex !== 'string' ||
    !isHex(record.passwordSaltHex) ||
    typeof record.passwordHashHex !== 'string' ||
    !isHex(record.passwordHashHex) ||
    typeof record.createdAt !== 'number' ||
    !Number.isFinite(record.createdAt)
  ) {
    return null
  }
  return {
    username: record.username.trim(),
    passwordSaltHex: record.passwordSaltHex,
    passwordHashHex: record.passwordHashHex,
    createdAt: record.createdAt
  }
}

function sanitizeSessionRecord(raw: unknown): StoredSessionRecord | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const record = raw as Partial<StoredSessionRecord>
  if (
    typeof record.tokenHash !== 'string' ||
    !isHex(record.tokenHash) ||
    record.tokenHash.length !== 64 ||
    typeof record.username !== 'string' ||
    record.username.trim().length === 0 ||
    typeof record.createdAt !== 'number' ||
    !Number.isFinite(record.createdAt) ||
    typeof record.expiresAt !== 'number' ||
    !Number.isFinite(record.expiresAt)
  ) {
    return null
  }
  return {
    tokenHash: record.tokenHash,
    username: record.username.trim(),
    createdAt: record.createdAt,
    expiresAt: record.expiresAt
  }
}
