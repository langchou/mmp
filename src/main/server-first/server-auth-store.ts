import { join } from 'node:path'
import {
  createAdminRecord,
  hashSessionToken,
  isWithinPasswordMaxLength,
  maxUsernameLength,
  mintSessionRecord,
  parseValidUsername,
  SERVER_AUTH_MIN_PASSWORD_LENGTH,
  SERVER_AUTH_SESSION_TTL_MS,
  SERVER_AUTH_SESSION_TTL_SECONDS,
  timingSafeHexEqual,
  timingSafeStringEqual,
  validatePassword,
  verifyPassword,
  type StoredSessionRecord
} from './server-auth-crypto'
import {
  pruneExpiredSessions,
  readServerAuthState,
  writeServerAuthStateAtomic,
  type StoredServerAuthState
} from './server-auth-persistence'

export {
  SERVER_AUTH_MIN_PASSWORD_LENGTH,
  SERVER_AUTH_SESSION_TTL_MS,
  SERVER_AUTH_SESSION_TTL_SECONDS
}

export const SERVER_AUTH_FILENAME = 'server-auth.json'
export const SERVER_AUTH_SESSION_COOKIE = 'mmp_server_session'

const DEFAULT_SERVER_NAME = 'MMP Server'
const DEFAULT_ADMIN_USERNAME = 'admin'
const MAX_ACTIVE_SESSIONS = 64

export type ServerAuthStoreOptions = {
  userDataPath: string
  env?: NodeJS.ProcessEnv
  now?: () => number
}
export type ServerAuthSessionIdentity = { username: string; devAutoAuth: boolean }
export type ServerAuthErrorCode =
  | 'already_initialized'
  | 'not_initialized'
  | 'invalid_credentials'
  | 'invalid_request'
export type ServerAuthMutationResult =
  | { ok: true; username: string; token: string }
  | { ok: false; code: ServerAuthErrorCode; message: string }
export type ServerAuthPasswordChangeResult =
  | { ok: true; username: string; token: string; revokedSessions: number }
  | { ok: false; code: Exclude<ServerAuthErrorCode, 'already_initialized'>; message: string }

const fail = <C extends ServerAuthErrorCode>(code: C, message: string) => ({
  ok: false as const,
  code,
  message
})

export class ServerAuthStore {
  private readonly filePath: string
  private readonly now: () => number
  private readonly serverName: string
  private readonly defaultAdminUsername: string
  private readonly devAutoAuth: boolean
  private readonly publicUrl: string | null
  private readonly trustProxyOverride: string | undefined
  private state: StoredServerAuthState = { version: 1, admin: null, sessions: [] }
  private readonly readyPromise: Promise<void>
  private writeChain: Promise<void> = Promise.resolve()
  private setupInFlight = false

  constructor({ userDataPath, env = process.env, now = Date.now }: ServerAuthStoreOptions) {
    this.filePath = join(userDataPath, SERVER_AUTH_FILENAME)
    this.now = now
    this.serverName = readNonEmptyEnv(env, 'MMP_SERVER_NAME') ?? DEFAULT_SERVER_NAME
    this.defaultAdminUsername =
      parseValidUsername(readNonEmptyEnv(env, 'MMP_ADMIN_USER')) ?? DEFAULT_ADMIN_USERNAME
    this.devAutoAuth = env.MMP_DEV_AUTO_AUTH === '1'
    this.publicUrl = readNonEmptyEnv(env, 'MMP_PUBLIC_URL') ?? null
    this.trustProxyOverride = env.MMP_TRUST_PROXY
    this.readyPromise = this.hydrateFromDisk(env.MMP_ADMIN_PASSWORD)
  }

  ready = (): Promise<void> => this.readyPromise
  getFilePath = (): string => this.filePath
  getServerName = (): string => this.serverName
  getPublicUrl = (): string | null => this.publicUrl
  isDevAutoAuth = (): boolean => this.devAutoAuth
  isInitialized = (): boolean => this.state.admin !== null

  getTrustProxyEnv(): NodeJS.ProcessEnv {
    return this.trustProxyOverride !== undefined
      ? { MMP_TRUST_PROXY: this.trustProxyOverride }
      : process.env
  }

  async flush(): Promise<void> {
    await this.readyPromise
    await this.writeChain
  }

  async setupAdmin(input: {
    username?: unknown
    password?: unknown
  }): Promise<ServerAuthMutationResult> {
    await this.readyPromise
    if (this.state.admin !== null || this.setupInFlight) {
      return fail('already_initialized', 'Admin account is already initialized.')
    }
    const username = resolveSetupUsername(input.username, this.defaultAdminUsername)
    if (!username.ok) {
      return fail('invalid_request', username.message)
    }
    const passwordError = validatePassword(input.password)
    if (passwordError || typeof input.password !== 'string') {
      return fail('invalid_request', passwordError ?? 'Password is required.')
    }

    this.setupInFlight = true
    try {
      const createdAt = this.now()
      const admin = await createAdminRecord(username.value, input.password, createdAt)
      const { token, record } = mintSessionRecord(username.value, createdAt)
      this.state = { version: 1, admin, sessions: [record] }
      await this.persist()
      return { ok: true, username: username.value, token }
    } finally {
      this.setupInFlight = false
    }
  }

  async login(input: {
    username?: unknown
    password?: unknown
  }): Promise<ServerAuthMutationResult> {
    await this.readyPromise
    if (this.state.admin === null) {
      return fail('not_initialized', 'Admin account has not been initialized yet.')
    }
    if (typeof input.username !== 'string' || typeof input.password !== 'string') {
      return fail('invalid_request', 'Username and password are required.')
    }
    const username = input.username.trim()
    if (username.length === 0 || !isWithinPasswordMaxLength(input.password)) {
      return fail('invalid_credentials', 'Invalid username or password.')
    }
    const admin = this.state.admin
    // Always run scrypt verification before combining with username match to avoid timing differences.
    const okPassword = await verifyPassword(
      input.password,
      admin.passwordSaltHex,
      admin.passwordHashHex
    )
    if (!okPassword || !timingSafeStringEqual(username, admin.username)) {
      return fail('invalid_credentials', 'Invalid username or password.')
    }

    const createdAt = this.now()
    const live = pruneExpiredSessions(this.state.sessions, createdAt)
    const { token, record } = mintSessionRecord(admin.username, createdAt)
    this.state = { ...this.state, sessions: [...live, record].slice(-MAX_ACTIVE_SESSIONS) }
    await this.persist()
    return { ok: true, username: admin.username, token }
  }

  async changePassword(input: {
    currentPassword?: unknown
    newPassword?: unknown
    activeTokens?: readonly string[]
  }): Promise<ServerAuthPasswordChangeResult> {
    await this.readyPromise
    if (this.state.admin === null) {
      return fail('not_initialized', 'Admin account has not been initialized yet.')
    }
    if (typeof input.currentPassword !== 'string' || input.currentPassword.length === 0) {
      return fail('invalid_request', 'Current password is required.')
    }
    const newPasswordError = validatePassword(input.newPassword)
    if (newPasswordError || typeof input.newPassword !== 'string') {
      return fail('invalid_request', newPasswordError ?? 'New password is required.')
    }
    const admin = this.state.admin
    if (
      !isWithinPasswordMaxLength(input.currentPassword) ||
      !(await verifyPassword(input.currentPassword, admin.passwordSaltHex, admin.passwordHashHex))
    ) {
      return fail('invalid_credentials', 'Current password is incorrect.')
    }

    const now = this.now()
    const nextAdmin = await createAdminRecord(admin.username, input.newPassword, now)
    const live = pruneExpiredSessions(this.state.sessions, now)
    const caller = findMatchingSession(live, input.activeTokens ?? [])
    const nextSession = caller
      ? {
          token: caller.token,
          record: { ...caller.session, expiresAt: now + SERVER_AUTH_SESSION_TTL_MS }
        }
      : mintSessionRecord(nextAdmin.username, now)
    const revokedSessions = caller ? Math.max(0, live.length - 1) : live.length
    this.state = { version: 1, admin: nextAdmin, sessions: [nextSession.record] }
    await this.persist()
    return { ok: true, username: nextAdmin.username, token: nextSession.token, revokedSessions }
  }

  authenticate(tokens: readonly string[]): ServerAuthSessionIdentity | null {
    const now = this.now()
    const live = pruneExpiredSessions(this.state.sessions, now)
    if (live.length !== this.state.sessions.length) {
      this.state = { ...this.state, sessions: live }
      void this.persist().catch((error) => {
        console.warn('[server-auth] Failed to prune expired sessions on disk:', error)
      })
    }
    const matched = findMatchingSession(live, tokens)
    if (matched) {
      return { username: matched.session.username, devAutoAuth: this.devAutoAuth }
    }
    return this.devAutoAuth ? { username: 'dev', devAutoAuth: true } : null
  }

  async revokeSessions(tokens: readonly string[]): Promise<boolean> {
    await this.readyPromise
    const now = this.now()
    const hashes = tokens.filter((token) => token.length > 0).map(hashSessionToken)
    const nextSessions = this.state.sessions.filter(
      (session) =>
        session.expiresAt > now &&
        !hashes.some((candidateHash) => timingSafeHexEqual(candidateHash, session.tokenHash))
    )
    if (nextSessions.length === this.state.sessions.length) {
      return false
    }
    this.state = { ...this.state, sessions: nextSessions }
    await this.persist()
    return true
  }

  private async hydrateFromDisk(seedPassword: string | undefined): Promise<void> {
    this.state = await readServerAuthState(this.filePath, this.now())
    if (
      this.state.admin === null &&
      typeof seedPassword === 'string' &&
      seedPassword.trim().length > 0
    ) {
      const admin = await createAdminRecord(this.defaultAdminUsername, seedPassword, this.now())
      this.state = { version: 1, admin, sessions: this.state.sessions }
      try {
        await this.persist()
      } catch (error) {
        console.warn('[server-auth] Failed to persist seeded admin credentials:', error)
      }
    }
  }

  private persist(): Promise<void> {
    const snapshot: StoredServerAuthState = {
      version: 1,
      admin: this.state.admin ? { ...this.state.admin } : null,
      sessions: this.state.sessions.map((session) => ({ ...session }))
    }
    const next = this.writeChain
      .catch(() => {})
      .then(() => writeServerAuthStateAtomic(this.filePath, snapshot))
    this.writeChain = next.catch(() => {})
    return next
  }
}

function resolveSetupUsername(
  raw: unknown,
  fallback: string
): { ok: true; value: string } | { ok: false; message: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: fallback }
  }
  if (typeof raw !== 'string') {
    return { ok: false, message: 'Username must be a string.' }
  }
  const parsed = parseValidUsername(raw)
  return parsed
    ? { ok: true, value: parsed }
    : { ok: false, message: `Username must be 1-${maxUsernameLength()} printable characters.` }
}

function findMatchingSession(
  liveSessions: readonly StoredSessionRecord[],
  tokens: readonly string[]
): { token: string; session: StoredSessionRecord } | null {
  for (const token of tokens) {
    if (!token) {
      continue
    }
    const candidateHash = hashSessionToken(token)
    const matched = liveSessions.find((session) =>
      timingSafeHexEqual(candidateHash, session.tokenHash)
    )
    if (matched) {
      return { token, session: matched }
    }
  }
  return null
}

function readNonEmptyEnv(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]?.trim()
  return value && value.length > 0 ? value : undefined
}
