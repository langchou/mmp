export type ServerAuthStatus = {
  enabled: boolean
  initialized: boolean
  authenticated: boolean
  devAutoAuth: boolean
  username?: string
  serverName?: string
}

export type ServerAuthSessionResult = ServerAuthStatus & {
  token?: string
}

export type ServerAuthBootstrapResult = {
  ok: true
  offerUrl: string
  endpoint: string
  serverName: string
}

export type ServerAuthRequestOptions = {
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}

export class ServerAuthClientError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ServerAuthClientError'
    this.status = status
    this.code = code
  }
}

const DEFAULT_SERVER_NAME = 'MMP Server'

function resolveFetch(options?: ServerAuthRequestOptions): typeof fetch {
  return options?.fetchImpl ?? globalThis.fetch
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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
    typeof errorField === 'string' && errorField.trim()
      ? errorField.trim()
      : isRecord(errorField) && typeof errorField.code === 'string' && errorField.code.trim()
        ? errorField.code.trim()
        : typeof payload.code === 'string' && payload.code.trim()
          ? payload.code.trim()
          : undefined
  const messageCandidates = [
    payload.message,
    isRecord(errorField) ? errorField.message : undefined,
    typeof errorField === 'string' ? errorField : undefined
  ]
  for (const candidate of messageCandidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return { message: candidate.trim(), ...(code ? { code } : {}) }
    }
  }
  return { message: fallbackMessage, ...(code ? { code } : {}) }
}

function normalizeNonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function parseStatusPayload(payload: unknown): ServerAuthStatus | null {
  if (!isRecord(payload)) {
    return null
  }
  if (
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
  const fetchFn = resolveFetch(args.options)
  let response: Response
  try {
    response = await fetchFn(args.path, {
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
    throw new ServerAuthClientError(info.message, response.status, info.code)
  }
  return { status: response.status, payload }
}

export async function getServerAuthStatus(
  options?: ServerAuthRequestOptions
): Promise<ServerAuthStatus | null> {
  const fetchFn = resolveFetch(options)
  let response: Response
  try {
    response = await fetchFn('/api/server-auth/status', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: options?.signal
    })
  } catch {
    return null
  }

  if (!response.ok) {
    return null
  }

  return parseStatusPayload(await parseJsonSafely(response))
}

export async function setupServerAdmin(
  username: string,
  password: string,
  options?: ServerAuthRequestOptions
): Promise<ServerAuthSessionResult> {
  const trimmedUsername = username.trim()
  const { status, payload } = await postServerAuthJson({
    path: '/api/server-auth/setup',
    body: {
      ...(trimmedUsername ? { username: trimmedUsername } : {}),
      password
    },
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

export async function bootstrapServerRuntime(
  options?: ServerAuthRequestOptions
): Promise<ServerAuthBootstrapResult> {
  const { status, payload } = await postServerAuthJson({
    path: '/api/server-auth/bootstrap',
    fallbackErrorPrefix: 'Runtime bootstrap failed',
    options
  })

  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    typeof payload.offerUrl !== 'string' ||
    payload.offerUrl.trim().length === 0
  ) {
    throw new ServerAuthClientError(
      'Server returned an invalid runtime bootstrap payload.',
      status,
      'invalid_bootstrap_payload'
    )
  }

  return {
    ok: true,
    offerUrl: payload.offerUrl.trim(),
    endpoint: typeof payload.endpoint === 'string' ? payload.endpoint.trim() : '',
    serverName: normalizeNonEmpty(payload.serverName) ?? DEFAULT_SERVER_NAME
  }
}
