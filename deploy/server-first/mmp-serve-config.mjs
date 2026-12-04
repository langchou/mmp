import { existsSync } from 'node:fs'
import { isIP } from 'node:net'
import { join, resolve } from 'node:path'

export const DEFAULT_MMP_PORT = 7620
export const DEFAULT_MMP_BIND = '0.0.0.0'
export const LOOPBACK_MMP_BIND = '127.0.0.1'
export const DEFAULT_MMP_DATA_DIR = './.mmp-server-data'
export const DEFAULT_MMP_ADMIN_USER = 'admin'
export const DEFAULT_MMP_SERVER_NAME = 'MMP Server'

export const MMP_SERVE_USAGE = `MMP Server — Server-First launcher for MMP Workbench.

Usage:
  node deploy/server-first/mmp-serve.mjs [options]

Options:
  --local                 Bind to 127.0.0.1 (loopback only) instead of 0.0.0.0.
  --port <n>              HTTP/WebSocket port (0-65535, default ${DEFAULT_MMP_PORT}).
  --bind <ip>             Literal IP to bind (default ${DEFAULT_MMP_BIND}).
  --data-dir <dir>        Persistent server data directory (default ${DEFAULT_MMP_DATA_DIR}).
  --public-url <url>      Public origin behind a reverse proxy (e.g. https://mmp.example.com).
  --server-name <name>    Display name shown in MMP Workbench (default "${DEFAULT_MMP_SERVER_NAME}").
  --allow-public          Allow browser connections from public addresses.
  --no-allow-public       Restrict connections to loopback, LAN, and private ranges.
  --dev-auto-auth         Enable local loopback dev auto-login (refused on non-loopback binds).
  --help, -h              Show this help text and exit.

Environment:
  MMP_PORT                Port override (default ${DEFAULT_MMP_PORT}).
  MMP_BIND                Bind IP override (default ${DEFAULT_MMP_BIND}).
  MMP_DATA_DIR            Persistent data directory (default ${DEFAULT_MMP_DATA_DIR}).
  MMP_PUBLIC_URL          Public HTTP(S) URL for reverse-proxy WebSocket derivation.
  MMP_ADMIN_USER          Initial admin username (default ${DEFAULT_MMP_ADMIN_USER}).
  MMP_ADMIN_PASSWORD      Optional headless seed password for initial admin creation.
  MMP_DEV_AUTO_AUTH       Set to 1 for passwordless local development auto-login.
  MMP_SERVER_NAME         Display name for this server (default "${DEFAULT_MMP_SERVER_NAME}").
  MMP_ALLOW_PUBLIC        1/0 override (defaults to 1 for non-loopback bind or MMP_PUBLIC_URL).

Examples:
  node deploy/server-first/mmp-serve.mjs --local
  MMP_ADMIN_PASSWORD=changeme node deploy/server-first/mmp-serve.mjs --port 7620
  MMP_PUBLIC_URL=https://mmp.example.com node deploy/server-first/mmp-serve.mjs --local
`

function trimNonEmpty(value) {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function parseBooleanFlag(raw, name) {
  const value = trimNonEmpty(raw)
  if (value === undefined) {
    return undefined
  }
  const normalized = value.toLowerCase()
  if (normalized === '1' || normalized === 'true' || normalized === 'yes') {
    return true
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no') {
    return false
  }
  throw new Error(`${name} expects 1/0 or true/false, got "${raw}"`)
}

export function parsePort(raw, source = 'MMP_PORT') {
  const text = trimNonEmpty(String(raw ?? ''))
  if (text === undefined || !/^\d+$/.test(text)) {
    throw new Error(`${source} expects an integer 0-65535, got "${raw ?? ''}"`)
  }
  const port = Number.parseInt(text, 10)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`${source} expects an integer 0-65535, got "${raw}"`)
  }
  return port
}

export function normalizeBindAddress(raw, source = 'MMP_BIND') {
  const value = trimNonEmpty(raw)
  if (value === undefined) {
    return DEFAULT_MMP_BIND
  }
  if (value === 'localhost') {
    return LOOPBACK_MMP_BIND
  }
  if (value.includes('%')) {
    throw new Error(`${source} does not support scoped IPv6 addresses (got "${value}")`)
  }
  if (isIP(value) === 0) {
    throw new Error(
      `${source} expects a literal IP address (got "${value}"). Use 127.0.0.1 for local only or 0.0.0.0 for all interfaces.`
    )
  }
  return value
}

export function isLoopbackBindAddress(bind) {
  if (bind === 'localhost' || bind === '::1') {
    return true
  }
  return isIP(bind) === 4 && bind.startsWith('127.')
}

export function normalizePublicUrl(raw, source = 'MMP_PUBLIC_URL') {
  const value = trimNonEmpty(raw)
  if (value === undefined) {
    return undefined
  }
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    throw new Error(`${source} must be a valid http:// or https:// URL, got "${value}"`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${source} must use http:// or https://, got "${value}"`)
  }
  const pathname = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${pathname}`
}

function readNextArg(argv, index, flag) {
  const next = argv[index + 1]
  if (next === undefined || next.length === 0) {
    throw new Error(`${flag} expects a value`)
  }
  return next
}

function readInlineArg(token, flag) {
  const value = token.slice(`${flag}=`.length)
  if (value.trim().length === 0) {
    throw new Error(`${flag} expects a value`)
  }
  return value
}

export function parseServeCliArgs(argv = []) {
  const parsed = {
    help: false,
    local: false,
    port: undefined,
    bind: undefined,
    dataDir: undefined,
    publicUrl: undefined,
    serverName: undefined,
    allowPublic: undefined,
    devAutoAuth: undefined
  }

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--help' || token === '-h') {
      parsed.help = true
      continue
    }
    if (token === '--local') {
      parsed.local = true
      parsed.bind = LOOPBACK_MMP_BIND
      continue
    }
    if (token === '--allow-public') {
      parsed.allowPublic = true
      continue
    }
    if (token === '--no-allow-public') {
      parsed.allowPublic = false
      continue
    }
    if (token === '--dev-auto-auth') {
      parsed.devAutoAuth = true
      continue
    }
    if (token === '--port') {
      parsed.port = readNextArg(argv, i, '--port')
      i += 1
      continue
    }
    if (token.startsWith('--port=')) {
      parsed.port = readInlineArg(token, '--port')
      continue
    }
    if (token === '--bind') {
      parsed.bind = readNextArg(argv, i, '--bind')
      parsed.local = false
      i += 1
      continue
    }
    if (token.startsWith('--bind=')) {
      parsed.bind = readInlineArg(token, '--bind')
      parsed.local = false
      continue
    }
    if (token === '--data-dir') {
      parsed.dataDir = readNextArg(argv, i, '--data-dir')
      i += 1
      continue
    }
    if (token.startsWith('--data-dir=')) {
      parsed.dataDir = readInlineArg(token, '--data-dir')
      continue
    }
    if (token === '--public-url') {
      parsed.publicUrl = readNextArg(argv, i, '--public-url')
      i += 1
      continue
    }
    if (token.startsWith('--public-url=')) {
      parsed.publicUrl = readInlineArg(token, '--public-url')
      continue
    }
    if (token === '--server-name') {
      parsed.serverName = readNextArg(argv, i, '--server-name')
      i += 1
      continue
    }
    if (token.startsWith('--server-name=')) {
      parsed.serverName = readInlineArg(token, '--server-name')
      continue
    }
    throw new Error(`Unknown argument: ${token}. Run with --help for usage.`)
  }

  return parsed
}

export function formatDirectUrl(bind, port) {
  if (bind === '0.0.0.0') {
    return `http://127.0.0.1:${port}/`
  }
  if (bind === '::') {
    return `http://[::1]:${port}/`
  }
  if (bind.includes(':')) {
    return `http://[${bind}]:${port}/`
  }
  return `http://${bind}:${port}/`
}

export function resolveServeConfig({
  argv = [],
  env = process.env,
  cwd = process.cwd(),
  repoRoot = resolve(import.meta.dirname, '..', '..')
} = {}) {
  const cli = parseServeCliArgs(argv)
  if (cli.help) {
    return { help: true }
  }

  const port =
    cli.port !== undefined
      ? parsePort(cli.port, '--port')
      : trimNonEmpty(env.MMP_PORT) !== undefined
        ? parsePort(env.MMP_PORT, 'MMP_PORT')
        : DEFAULT_MMP_PORT

  const bind =
    cli.bind !== undefined
      ? normalizeBindAddress(cli.bind, cli.local ? '--local' : '--bind')
      : normalizeBindAddress(env.MMP_BIND, 'MMP_BIND')

  const rawDataDir = cli.dataDir ?? trimNonEmpty(env.MMP_DATA_DIR) ?? DEFAULT_MMP_DATA_DIR
  const dataDir = resolve(cwd, rawDataDir)

  const publicUrl =
    cli.publicUrl !== undefined
      ? normalizePublicUrl(cli.publicUrl, '--public-url')
      : normalizePublicUrl(env.MMP_PUBLIC_URL, 'MMP_PUBLIC_URL')

  const adminUser = trimNonEmpty(env.MMP_ADMIN_USER) ?? DEFAULT_MMP_ADMIN_USER
  const adminPassword = trimNonEmpty(env.MMP_ADMIN_PASSWORD)
  const serverName =
    trimNonEmpty(cli.serverName) ?? trimNonEmpty(env.MMP_SERVER_NAME) ?? DEFAULT_MMP_SERVER_NAME

  const envDevAutoAuth = parseBooleanFlag(env.MMP_DEV_AUTO_AUTH, 'MMP_DEV_AUTO_AUTH')
  const devAutoAuth = cli.devAutoAuth ?? envDevAutoAuth ?? false
  const unsafePublicDevAuth =
    parseBooleanFlag(env.MMP_UNSAFE_PUBLIC_DEV_AUTH, 'MMP_UNSAFE_PUBLIC_DEV_AUTH') ?? false
  if (devAutoAuth && !isLoopbackBindAddress(bind) && !unsafePublicDevAuth) {
    throw new Error(
      `Refusing to enable MMP_DEV_AUTO_AUTH on non-loopback bind address "${bind}". Use --local (127.0.0.1) for dev auto-auth, or set MMP_UNSAFE_PUBLIC_DEV_AUTH=1 to override.`
    )
  }

  const envAllowPublic = parseBooleanFlag(env.MMP_ALLOW_PUBLIC, 'MMP_ALLOW_PUBLIC')
  const defaultAllowPublic = !isLoopbackBindAddress(bind) || publicUrl !== undefined
  const allowPublic = cli.allowPublic ?? envAllowPublic ?? defaultAllowPublic

  const orcadEntry = join(repoRoot, 'out', 'orcad', 'orcad.js')
  const webClientRoot = join(repoRoot, 'out', 'web')
  const webClientIndex = join(webClientRoot, 'web-index.html')

  const orcadArgs = [
    orcadEntry,
    '--bind',
    bind,
    '--port',
    String(port),
    '--web-client-root',
    webClientRoot,
    '--no-pairing',
    ...(allowPublic ? ['--allow-public'] : [])
  ]

  const childEnv = {
    ...env,
    ORCA_USER_DATA: dataDir,
    ORCA_BACKGROUND_LAUNCH: '1',
    MMP_SERVER_FIRST: '1',
    MMP_SERVER_NAME: serverName,
    MMP_ADMIN_USER: adminUser,
    MMP_ALLOW_PUBLIC: allowPublic ? '1' : '0'
  }

  if (publicUrl !== undefined) {
    childEnv.MMP_PUBLIC_URL = publicUrl
  } else {
    delete childEnv.MMP_PUBLIC_URL
  }

  if (adminPassword !== undefined) {
    childEnv.MMP_ADMIN_PASSWORD = adminPassword
  } else {
    delete childEnv.MMP_ADMIN_PASSWORD
  }

  if (devAutoAuth) {
    childEnv.MMP_DEV_AUTO_AUTH = '1'
  } else {
    delete childEnv.MMP_DEV_AUTO_AUTH
  }

  return {
    help: false,
    port,
    bind,
    dataDir,
    publicUrl,
    adminUser,
    hasAdminPassword: adminPassword !== undefined,
    devAutoAuth,
    serverName,
    allowPublic,
    orcadEntry,
    webClientRoot,
    webClientIndex,
    orcadArgs,
    childEnv,
    directUrl: formatDirectUrl(bind, port)
  }
}

export function validateBuildArtifacts({ orcadEntry, webClientIndex }) {
  const missing = []
  const commands = []

  if (!existsSync(orcadEntry)) {
    missing.push(orcadEntry)
    commands.push('pnpm run build:mobile-web && pnpm run build:orcad')
  }
  if (!existsSync(webClientIndex)) {
    missing.push(webClientIndex)
    commands.push('pnpm run build:web')
  }

  return {
    ok: missing.length === 0,
    missing,
    buildCommand: commands.join(' && ')
  }
}

export function formatStartupBanner(config) {
  const authSummary = config.devAutoAuth
    ? 'dev auto-auth enabled (MMP_DEV_AUTO_AUTH=1)'
    : config.hasAdminPassword
      ? `admin "${config.adminUser}" (seeded via MMP_ADMIN_PASSWORD)`
      : `admin "${config.adminUser}" (first-run setup in browser)`

  const lines = [
    `[MMP Server] Starting ${config.serverName}`,
    `  URL:          ${config.directUrl}`,
    `  Listen:       ${config.bind}:${config.port} (${config.allowPublic ? 'public access enabled' : 'private/loopback only'})`
  ]
  if (config.publicUrl) {
    lines.push(`  Public URL:   ${config.publicUrl}/`)
  }
  lines.push(
    `  Data dir:     ${config.dataDir}`,
    `  Auth:         ${authSummary}`,
    `  Health check: ${config.directUrl}api/health`
  )
  return lines.join('\n')
}
