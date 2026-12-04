export type ServerAuthStatus = {
  enabled: boolean
  initialized: boolean
  authenticated: boolean
  devAutoAuth: boolean
  username?: string
  serverName?: string
}

export type ServerAuthSessionResult = ServerAuthStatus & { token?: string }

export type ServerAuthBootstrapResult = {
  ok: true
  offerUrl: string
  endpoint: string
  serverName: string
}

export type ServerAuthPasswordChangeResult = {
  ok: true
  authenticated: true
  username?: string
  token?: string
  revokedSessions: number
  serverName: string
}

export type ServerAuthRequestOptions = { fetchImpl?: typeof fetch; signal?: AbortSignal }

export class ServerAuthClientError extends Error {
  readonly status: number
  readonly code?: string
  readonly retryAfterSeconds?: number

  constructor(message: string, status: number, code?: string, retryAfterSeconds?: number) {
    super(message)
    this.name = 'ServerAuthClientError'
    this.status = status
    this.code = code
    if (typeof retryAfterSeconds === 'number' && Number.isFinite(retryAfterSeconds)) {
      this.retryAfterSeconds = retryAfterSeconds
    }
  }
}

const DEFAULT_SERVER_NAME = 'MMP Server'
const resolveFetch = (options?: ServerAuthRequestOptions): typeof fetch =>
  options?.fetchImpl ?? globalThis.fetch
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const normalizeNonEmpty = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined

async function parseJsonSafely(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => '')
  if (!text.trim()) {
    return null
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function extractErrorInfo(
  payload: unknown,
  fallbackMessage: string
): { message: string; code?: string } {
  if (!isRecord(payload)) {
    return { message: fallbackMessage }
  }
  const errorField = payload.error
  const code =
    normalizeNonEmpty(errorField) ??
    (isRecord(errorField) ? normalizeNonEmpty(errorField.code) : undefined) ??
    normalizeNonEmpty(payload.code)
  const message =
    normalizeNonEmpty(payload.message) ??
    (isRecord(errorField) ? normalizeNonEmpty(errorField.message) : undefined) ??
    normalizeNonEmpty(errorField) ??
    fallbackMessage
  return { message, ...(code ? { code } : {}) }
}

function extractRetryAfterSeconds(payload: unknown, response: Response): number | undefined {
  const fromBody = isRecord(payload) ? payload.retryAfterSeconds : undefined
  if (typeof fromBody === 'number' && Number.isFinite(fromBody) && fromBody > 0) {
    return Math.ceil(fromBody)
  }
  const parsed = Number.parseInt(response.headers.get('retry-after') ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function parseStatusPayload(payload: unknown): ServerAuthStatus | null {
  if (
    !isRecord(payload) ||
    typeof payload.enabled !== 'boolean' ||
    typeof payload.initialized !== 'boolean' ||
    typeof payload.authenticated !== 'boolean'
  ) {
    return null
  }
  const username = normalizeNonEmpty(payload.username)
  const serverName = normalizeNonEmpty(payload.serverName)
  return {
    enabled: payload.enabled,
    initialized: payload.initialized,
    authenticated: payload.authenticated,
    devAutoAuth: Boolean(payload.devAutoAuth),
    ...(username ? { username } : {}),
    ...(serverName ? { serverName } : {})
  }
}

function parseSessionPayload(
  payload: unknown,
  fallbackUsername: string
): ServerAuthSessionResult | null {
  if (!isRecord(payload)) {
    return null
  }
  const username = normalizeNonEmpty(payload.username) ?? normalizeNonEmpty(fallbackUsername)
  const serverName = normalizeNonEmpty(payload.serverName)
  const token = normalizeNonEmpty(payload.token)
  return {
    enabled: typeof payload.enabled === 'boolean' ? payload.enabled : true,
    initialized: typeof payload.initialized === 'boolean' ? payload.initialized : true,
    authenticated: typeof payload.authenticated === 'boolean' ? payload.authenticated : true,
    devAutoAuth: Boolean(payload.devAutoAuth),
    ...(username ? { username } : {}),
    ...(serverName ? { serverName } : {}),
    ...(token ? { token } : {})
  }
}

async function postServerAuthJson(args: {
  path: string
  body?: Record<string, unknown>
  fallbackErrorPrefix: string
  options?: ServerAuthRequestOptions
}): Promise<{ status: number; payload: unknown }> {
  let response: Response
  try {
    response = await resolveFetch(args.options)(args.path, {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...(args.body ? { 'Content-Type': 'application/json' } : {}),
        Accept: 'application/json'
      },
      ...(args.body ? { body: JSON.stringify(args.body) } : {}),
      signal: args.options?.signal
    })
  } catch (error) {
    throw new ServerAuthClientError(
      error instanceof Error && error.message ? error.message : 'Unable to reach MMP server.',
      0,
      'network_error'
    )
  }
  const payload = await parseJsonSafely(response)
  if (!response.ok) {
    const info = extractErrorInfo(payload, `${args.fallbackErrorPrefix} (HTTP ${response.status}).`)
    throw new ServerAuthClientError(
      info.message,
      response.status,
      info.code,
      extractRetryAfterSeconds(payload, response)
    )
  }
  return { status: response.status, payload }
}

export async function getServerAuthStatus(
  options?: ServerAuthRequestOptions
): Promise<ServerAuthStatus | null> {
  try {
    const response = await resolveFetch(options)('/api/server-auth/status', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: options?.signal
    })
    return response.ok ? parseStatusPayload(await parseJsonSafely(response)) : null
  } catch {
    return null
  }
}

export async function setupServerAdmin(
  username: string,
  password: string,
  options?: ServerAuthRequestOptions
): Promise<ServerAuthSessionResult> {
  const trimmedUsername = username.trim()
  const { status, payload } = await postServerAuthJson({
    path: '/api/server-auth/setup',
    body: { ...(trimmedUsername ? { username: trimmedUsername } : {}), password },
    fallbackErrorPrefix: 'Setup failed',
    options
  })
  const session = parseSessionPayload(payload, trimmedUsername || 'admin')
  if (!session || !session.authenticated) {
    throw new ServerAuthClientError(
      'Server returned an invalid setup response.',
      status,
      'invalid_response'
    )
  }
  return session
}

export async function loginServer(
  username: string,
  password: string,
  options?: ServerAuthRequestOptions
): Promise<ServerAuthSessionResult> {
  const trimmedUsername = username.trim()
  const { status, payload } = await postServerAuthJson({
    path: '/api/server-auth/login',
    body: { username: trimmedUsername, password },
    fallbackErrorPrefix: 'Sign-in failed',
    options
  })
  const session = parseSessionPayload(payload, trimmedUsername)
  if (!session || !session.authenticated) {
    throw new ServerAuthClientError(
      'Server returned an invalid sign-in response.',
      status,
      'invalid_response'
    )
  }
  return session
}

export async function logoutServer(options?: ServerAuthRequestOptions): Promise<{ ok: true }> {
  await postServerAuthJson({
    path: '/api/server-auth/logout',
    fallbackErrorPrefix: 'Logout failed',
    options
  })
  return { ok: true }
}

export async function changeServerAdminPassword(
  currentPassword: string,
  newPassword: string,
  options?: ServerAuthRequestOptions
): Promise<ServerAuthPasswordChangeResult> {
  const { status, payload } = await postServerAuthJson({
    path: '/api/server-auth/password',
    body: { currentPassword, newPassword },
    fallbackErrorPrefix: 'Password change failed',
    options
  })
  if (!isRecord(payload) || payload.ok !== true) {
    throw new ServerAuthClientError(
      'Server returned an invalid password change response.',
      status,
      'invalid_response'
    )
  }
  const username = normalizeNonEmpty(payload.username)
  const token = normalizeNonEmpty(payload.token)
  const revokedSessions =
    typeof payload.revokedSessions === 'number' && Number.isFinite(payload.revokedSessions)
      ? Math.max(0, Math.floor(payload.revokedSessions))
      : 0
  return {
    ok: true,
    authenticated: true,
    ...(username ? { username } : {}),
    ...(token ? { token } : {}),
    revokedSessions,
    serverName: normalizeNonEmpty(payload.serverName) ?? DEFAULT_SERVER_NAME
  }
}

export async function bootstrapServerRuntime(
  options?: ServerAuthRequestOptions
): Promise<ServerAuthBootstrapResult> {
  const { status, payload } = await postServerAuthJson({
    path: '/api/server-auth/bootstrap',
    fallbackErrorPrefix: 'Runtime bootstrap failed',
    options
  })
  const offerUrl = isRecord(payload) ? normalizeNonEmpty(payload.offerUrl) : undefined
  if (!isRecord(payload) || payload.ok !== true || !offerUrl) {
    throw new ServerAuthClientError(
      'Server returned an invalid runtime bootstrap payload.',
      status,
      'invalid_bootstrap_payload'
    )
  }
  return {
    ok: true,
    offerUrl,
    endpoint: typeof payload.endpoint === 'string' ? payload.endpoint.trim() : '',
    serverName: normalizeNonEmpty(payload.serverName) ?? DEFAULT_SERVER_NAME
  }
}
