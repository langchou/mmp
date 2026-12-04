import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPair,
  randomBytes,
  sign,
  verify,
  type KeyObject
} from 'node:crypto'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const generateKeyPairAsync = promisify(generateKeyPair)

export const WORKER_MANIFEST_SIGNING_VERSION = 'mmp-worker-manifest-v1'
export const WORKER_SIGNING_KEY_FILENAME = 'worker-signing-key.json'
export const WORKER_OFFLINE_SIG_FILENAME = 'mmp-worker.sig.json'

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i

export type WorkerManifestSigningMode = 'offline' | 'master'

export type WorkerManifestSigningMetadata = {
  algorithm: 'ed25519'
  mode: WorkerManifestSigningMode
  keyId: string
  publicKey: string
  signature: string
}

export type WorkerManifestSigningPayload = { version: string; sha256: string; jobsSha256: string }

type LoadedSigningKey = { privateKey: KeyObject; publicKey: string; keyId: string }

const cachedMasterKeys = new Map<string, LoadedSigningKey>()
const inFlightMasterKeyLoads = new Map<string, Promise<LoadedSigningKey>>()

export function buildCanonicalWorkerManifestPayload(input: WorkerManifestSigningPayload): string {
  return `${WORKER_MANIFEST_SIGNING_VERSION}\n${input.version}\n${input.sha256.toLowerCase()}\n${input.jobsSha256.toLowerCase()}`
}

export function computeEd25519KeyId(publicKeyBase64: string): string | null {
  const parsed = parseEd25519PublicKey(publicKeyBase64)
  return parsed ? createHash('sha256').update(parsed.spkiDer).digest('hex').slice(0, 16) : null
}

export function normalizeEd25519PublicKey(raw: string): string | null {
  return parseEd25519PublicKey(raw)?.base64 ?? null
}

export function verifyWorkerManifestSignature(
  input: WorkerManifestSigningPayload & { publicKey: string; signature: string }
): boolean {
  if (
    !input.version ||
    !SHA256_HEX_RE.test(input.sha256) ||
    !SHA256_HEX_RE.test(input.jobsSha256)
  ) {
    return false
  }
  const parsedKey = parseEd25519PublicKey(input.publicKey)
  const sigBytes = decodeBase64Strict(input.signature)
  if (!parsedKey || !sigBytes || sigBytes.length !== 64) {
    return false
  }
  const payload = Buffer.from(buildCanonicalWorkerManifestPayload(input), 'utf8')
  try {
    return verify(null, payload, parsedKey.keyObject, sigBytes)
  } catch {
    return false
  }
}

export async function signWorkerManifest(options: {
  version: string
  sha256: string
  jobsSha256: string
  agentFilePath: string
  userDataPath: string
  env?: NodeJS.ProcessEnv
}): Promise<WorkerManifestSigningMetadata> {
  const payload = {
    version: options.version,
    sha256: options.sha256,
    jobsSha256: options.jobsSha256
  }
  const offline = await tryLoadOfflineSignature(options.agentFilePath, payload)
  if (offline) {
    return offline
  }
  const key = await loadOrCreateMasterSigningKey(options.userDataPath, options.env ?? process.env)
  const canonical = buildCanonicalWorkerManifestPayload(payload)
  const signature = sign(null, Buffer.from(canonical, 'utf8'), key.privateKey).toString('base64')
  return {
    algorithm: 'ed25519',
    mode: 'master',
    keyId: key.keyId,
    publicKey: key.publicKey,
    signature
  }
}

export async function loadOrCreateMasterSigningKey(
  userDataPath: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<LoadedSigningKey> {
  const envKey = env.MMP_WORKER_SIGNING_PRIVATE_KEY?.trim()
  if (envKey) {
    const parsed = parseEd25519PrivateKey(envKey)
    if (!parsed) {
      throw new Error('MMP_WORKER_SIGNING_PRIVATE_KEY is not a valid Ed25519 private key.')
    }
    return parsed
  }
  const keyPath = path.join(userDataPath, WORKER_SIGNING_KEY_FILENAME)
  const cached = cachedMasterKeys.get(keyPath)
  if (cached) {
    return cached
  }
  const pending = inFlightMasterKeyLoads.get(keyPath)
  if (pending) {
    return pending
  }
  const loader = (async () => {
    const existing = await readMasterSigningKeyFile(keyPath)
    if (existing) {
      cachedMasterKeys.set(keyPath, existing)
      return existing
    }
    const { privateKey } = await generateKeyPairAsync('ed25519')
    const created = keyFromPrivateKeyObject(privateKey)
    await writeJsonAtomicPrivate(keyPath, {
      version: 1,
      algorithm: 'ed25519',
      keyId: created.keyId,
      publicKey: created.publicKey,
      privateKeyPkcs8: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
      createdAt: Date.now()
    })
    cachedMasterKeys.set(keyPath, created)
    return created
  })()
  inFlightMasterKeyLoads.set(keyPath, loader)
  try {
    return await loader
  } finally {
    inFlightMasterKeyLoads.delete(keyPath)
  }
}

async function tryLoadOfflineSignature(
  agentFilePath: string,
  expected: WorkerManifestSigningPayload
): Promise<WorkerManifestSigningMetadata | null> {
  const sigPath = path.join(path.dirname(agentFilePath), WORKER_OFFLINE_SIG_FILENAME)
  let raw: string
  try {
    raw = await readFile(sigPath, 'utf8')
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) {
      console.warn('[cluster-signing] Could not read offline signature file:', error)
    }
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    console.warn('[cluster-signing] Malformed offline worker signature JSON; using master key.')
    return null
  }
  if (!isPlainRecord(parsed)) {
    return null
  }
  const version = typeof parsed.version === 'string' ? parsed.version : ''
  const sha256 = typeof parsed.sha256 === 'string' ? parsed.sha256.toLowerCase() : ''
  const jobsSha256 = typeof parsed.jobsSha256 === 'string' ? parsed.jobsSha256.toLowerCase() : ''
  const publicKey =
    typeof parsed.publicKey === 'string' ? normalizeEd25519PublicKey(parsed.publicKey) : null
  const signature = typeof parsed.signature === 'string' ? parsed.signature : ''
  const matches =
    publicKey !== null &&
    version === expected.version &&
    sha256 === expected.sha256.toLowerCase() &&
    jobsSha256 === expected.jobsSha256.toLowerCase() &&
    verifyWorkerManifestSignature({ version, sha256, jobsSha256, publicKey, signature })
  if (!matches || !publicKey) {
    console.warn(
      '[cluster-signing] Offline mmp-worker.sig.json invalid or stale; using master key.'
    )
    return null
  }
  const keyId = computeEd25519KeyId(publicKey)
  return keyId ? { algorithm: 'ed25519', mode: 'offline', keyId, publicKey, signature } : null
}

async function readMasterSigningKeyFile(keyPath: string): Promise<LoadedSigningKey | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(keyPath, 'utf8'))
    return isPlainRecord(parsed) && typeof parsed.privateKeyPkcs8 === 'string'
      ? parseEd25519PrivateKey(parsed.privateKeyPkcs8)
      : null
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) {
      console.warn('[cluster-signing] Could not read master signing key; regenerating:', error)
    }
    return null
  }
}

function parseEd25519PrivateKey(raw: string): LoadedSigningKey | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  try {
    const privateKey = trimmed.includes('BEGIN PRIVATE KEY')
      ? createPrivateKey(trimmed)
      : createPrivateKey({
          key: decodeBase64Strict(trimmed) ?? Buffer.alloc(0),
          format: 'der',
          type: 'pkcs8'
        })
    return privateKey.asymmetricKeyType === 'ed25519' ? keyFromPrivateKeyObject(privateKey) : null
  } catch {
    return null
  }
}

function keyFromPrivateKeyObject(privateKey: KeyObject): LoadedSigningKey {
  const spkiDer = createPublicKey(privateKey).export({ format: 'der', type: 'spki' })
  return {
    privateKey,
    publicKey: spkiDer.toString('base64'),
    keyId: createHash('sha256').update(spkiDer).digest('hex').slice(0, 16)
  }
}

function parseEd25519PublicKey(
  raw: string
): { keyObject: KeyObject; spkiDer: Buffer; base64: string } | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  try {
    const decoded = trimmed.includes('BEGIN PUBLIC KEY') ? null : decodeBase64Strict(trimmed)
    const keyObject = trimmed.includes('BEGIN PUBLIC KEY')
      ? createPublicKey(trimmed)
      : decoded
        ? createPublicKey({
            key: decoded.length === 32 ? Buffer.concat([ED25519_SPKI_PREFIX, decoded]) : decoded,
            format: 'der',
            type: 'spki'
          })
        : null
    if (!keyObject || keyObject.asymmetricKeyType !== 'ed25519') {
      return null
    }
    const spkiDer = keyObject.export({ format: 'der', type: 'spki' })
    return { keyObject, spkiDer, base64: spkiDer.toString('base64') }
  } catch {
    return null
  }
}

function decodeBase64Strict(raw: string): Buffer | null {
  const normalized = raw.trim().replace(/-/g, '+').replace(/_/g, '/')
  if (!normalized || !/^[A-Za-z0-9+/]+=*$/.test(normalized)) {
    return null
  }
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const decoded = Buffer.from(padded, 'base64')
  return decoded.length > 0 ? decoded : null
}

async function writeJsonAtomicPrivate(filePath: string, payload: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 })
  const tmpPath = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  try {
    await writeFile(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600
    })
    if (process.platform !== 'win32') {
      await chmod(tmpPath, 0o600)
    }
    await rename(tmpPath, filePath)
  } catch (error) {
    await unlink(tmpPath).catch(() => {})
    throw error
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
