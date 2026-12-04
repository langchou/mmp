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
  verifyPassword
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

export type ServerAuthSessionIdentity = {
  username: string
  devAutoAuth: boolean
}

export type ServerAuthMutationResult =
  | { ok: true; username: string; token: string }
  | {
      ok: false
      code: 'already_initialized' | 'not_initialized' | 'invalid_credentials' | 'invalid_request'
      message: string
    }

export class ServerAuthStore {
  private readonly filePath: string
  private readonly now: () => number
  private readonly serverName: string
  private readonly defaultAdminUsername: string
  private readonly devAutoAuth: boolean
  private readonly publicUrl: string | null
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
    this.readyPromise = this.hydrateFromDisk(env.MMP_ADMIN_PASSWORD)
  }

  ready(): Promise<void> {
    return this.readyPromise
  }

  async flush(): Promise<void> {
    await this.readyPromise
    await this.writeChain
  }

  getFilePath(): string {
    return this.filePath
  }

  getServerName(): string {
    return this.serverName
  }

  getPublicUrl(): string | null {
    return this.publicUrl
  }

  isDevAutoAuth(): boolean {
    return this.devAutoAuth
  }

  isInitialized(): boolean {
    return this.state.admin !== null
  }

  async setupAdmin(input: {
    username?: unknown
    password?: unknown
  }): Promise<ServerAuthMutationResult> {
    await this.readyPromise
    if (this.state.admin !== null || this.setupInFlight) {
      return {
        ok: false,
        code: 'already_initialized',
        message: 'Admin account is already initialized.'
      }
    }

    let username: string
    if (input.username === undefined || input.username === null || input.username === '') {
      username = this.defaultAdminUsername
    } else if (typeof input.username === 'string') {
      const parsed = parseValidUsername(input.username)
      if (!parsed) {
        return {
          ok: false,
          code: 'invalid_request',
          message: `Username must be 1-${maxUsernameLength()} printable characters.`
        }
      }
      username = parsed
    } else {
      return { ok: false, code: 'invalid_request', message: 'Username must be a string.' }
    }

    const passwordError = validatePassword(input.password)
    if (passwordError) {
      return { ok: false, code: 'invalid_request', message: passwordError }
    }
    const password = input.password as string

    this.setupInFlight = true
    try {
      const createdAt = this.now()
      const admin = await createAdminRecord(username, password, createdAt)
      const { token, record } = mintSessionRecord(username, createdAt)
      this.state = { version: 1, admin, sessions: [record] }
      await this.persist()
      return { ok: true, username, token }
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
      return {
        ok: false,
        code: 'not_initialized',
        message: 'Admin account has not been initialized yet.'
      }
    }

    if (typeof input.username !== 'string' || typeof input.password !== 'string') {
      return { ok: false, code: 'invalid_request', message: 'Username and password are required.' }
    }

    const username = input.username.trim()
    const password = input.password
    if (username.length === 0 || !isWithinPasswordMaxLength(password)) {
      return {
        ok: false,
        code: 'invalid_credentials',
        message: 'Invalid username or password.'
      }
    }

    const admin = this.state.admin
    // Always run scrypt verification before combining with username match to avoid timing differences.
    const passwordMatches = await verifyPassword(
      password,
      admin.passwordSaltHex,
      admin.passwordHashHex
    )
    const usernameMatches = timingSafeStringEqual(username, admin.username)
    if (!passwordMatches || !usernameMatches) {
      return {
        ok: false,
        code: 'invalid_credentials',
        message: 'Invalid username or password.'
      }
    }

    const createdAt = this.now()
    const liveSessions = pruneExpiredSessions(this.state.sessions, createdAt)
    const { token, record } = mintSessionRecord(admin.username, createdAt)
    this.state = { ...this.state, sessions: [...liveSessions, record].slice(-MAX_ACTIVE_SESSIONS) }
    await this.persist()
    return { ok: true, username: admin.username, token }
  }

  authenticate(tokens: readonly string[]): ServerAuthSessionIdentity | null {
    const now = this.now()
    const liveSessions = pruneExpiredSessions(this.state.sessions, now)
    if (liveSessions.length !== this.state.sessions.length) {
      this.state = { ...this.state, sessions: liveSessions }
      this.persistBestEffort()
    }

    for (const token of tokens) {
      if (!token) {
        continue
      }
      const candidateHash = hashSessionToken(token)
      const matched = liveSessions.find((session) =>
        timingSafeHexEqual(candidateHash, session.tokenHash)
      )
      if (matched) {
        return { username: matched.username, devAutoAuth: this.devAutoAuth }
      }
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
    const loaded = await readServerAuthState(this.filePath, this.now())
    this.state = loaded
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

  private persistBestEffort(): void {
    void this.persist().catch((error) => {
      console.warn('[server-auth] Failed to prune expired sessions on disk:', error)
    })
  }
}

function readNonEmptyEnv(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]?.trim()
  return value && value.length > 0 ? value : undefined
}
