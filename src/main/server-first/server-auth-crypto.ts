import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export const SERVER_AUTH_MIN_PASSWORD_LENGTH = 6
export const SERVER_AUTH_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60
export const SERVER_AUTH_SESSION_TTL_MS = SERVER_AUTH_SESSION_TTL_SECONDS * 1000

const SCRYPT_KEY_LENGTH = 64
const MAX_CONCURRENT_SCRYPT = 4
const PASSWORD_SALT_BYTES = 16
const SESSION_TOKEN_BYTES = 32
const MAX_USERNAME_LENGTH = 64
const MAX_PASSWORD_LENGTH = 256

let activeScryptOps = 0
const scryptWaitQueue: (() => void)[] = []

function deriveScryptBounded(password: string, saltHex: string): Promise<Buffer> {
  const execute = (): Promise<Buffer> =>
    new Promise<Buffer>((resolve, reject) => {
      scrypt(password, saltHex, SCRYPT_KEY_LENGTH, (error, derivedKey) => {
        activeScryptOps -= 1
        const next = scryptWaitQueue.shift()
        if (next) {
          next()
        }
        if (error) {
          reject(error)
          return
        }
        resolve(derivedKey)
      })
    })

  if (activeScryptOps < MAX_CONCURRENT_SCRYPT) {
    activeScryptOps += 1
    return execute()
  }
  return new Promise<Buffer>((resolve, reject) => {
    scryptWaitQueue.push(() => {
      activeScryptOps += 1
      void execute().then(resolve, reject)
    })
  })
}

export type StoredAdminRecord = {
  username: string
  passwordSaltHex: string
  passwordHashHex: string
  createdAt: number
}

export type StoredSessionRecord = {
  tokenHash: string
  username: string
  createdAt: number
  expiresAt: number
}

export async function createAdminRecord(
  username: string,
  password: string,
  createdAt: number
): Promise<StoredAdminRecord> {
  const passwordSaltHex = randomBytes(PASSWORD_SALT_BYTES).toString('hex')
  const passwordHashHex = await hashPassword(password, passwordSaltHex)
  return {
    username,
    passwordSaltHex,
    passwordHashHex,
    createdAt
  }
}

export function mintSessionRecord(
  username: string,
  createdAt: number
): { token: string; record: StoredSessionRecord } {
  const token = randomBytes(SESSION_TOKEN_BYTES).toString('hex')
  return {
    token,
    record: {
      tokenHash: hashSessionToken(token),
      username,
      createdAt,
      expiresAt: createdAt + SERVER_AUTH_SESSION_TTL_MS
    }
  }
}

export async function hashPassword(password: string, saltHex: string): Promise<string> {
  const derived = await deriveScryptBounded(password, saltHex)
  return derived.toString('hex')
}

export async function verifyPassword(
  password: string,
  saltHex: string,
  expectedHashHex: string
): Promise<boolean> {
  const actual = await deriveScryptBounded(password, saltHex)
  const expected = Buffer.from(expectedHashHex, 'hex')
  if (actual.length !== expected.length || expected.length !== SCRYPT_KEY_LENGTH) {
    return false
  }
  return timingSafeEqual(actual, expected)
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function timingSafeHexEqual(leftHex: string, rightHex: string): boolean {
  if (leftHex.length !== rightHex.length || leftHex.length === 0 || leftHex.length % 2 !== 0) {
    return false
  }
  const left = Buffer.from(leftHex, 'hex')
  const right = Buffer.from(rightHex, 'hex')
  if (left.length !== right.length || left.length === 0) {
    return false
  }
  return timingSafeEqual(left, right)
}

export function timingSafeStringEqual(left: string, right: string): boolean {
  const leftDigest = createHash('sha256').update(left, 'utf8').digest()
  const rightDigest = createHash('sha256').update(right, 'utf8').digest()
  return timingSafeEqual(leftDigest, rightDigest)
}

export function validatePassword(value: unknown): string | null {
  if (typeof value !== 'string') {
    return 'Password is required.'
  }
  if (value.length < SERVER_AUTH_MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${SERVER_AUTH_MIN_PASSWORD_LENGTH} characters.`
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`
  }
  return null
}

export function isWithinPasswordMaxLength(password: string): boolean {
  return password.length > 0 && password.length <= MAX_PASSWORD_LENGTH
}

export function parseValidUsername(raw: string | undefined): string | null {
  if (!raw) {
    return null
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_USERNAME_LENGTH) {
    return null
  }
  for (const ch of trimmed) {
    const code = ch.charCodeAt(0)
    if (code <= 31 || code === 127) {
      return null
    }
  }
  return trimmed
}

export function maxUsernameLength(): number {
  return MAX_USERNAME_LENGTH
}

export function isHex(value: string): boolean {
  return value.length > 0 && value.length % 2 === 0 && /^[0-9a-f]+$/i.test(value)
}
