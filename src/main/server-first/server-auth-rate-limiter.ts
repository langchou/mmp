import type { IncomingMessage } from 'node:http'
import { BlockList, isIP } from 'node:net'

export type RateLimitDecision =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number }

export type SlidingWindowRateLimiterOptions = {
  windowMs: number
  maxRequests: number
  maxConsecutiveFailures?: number
  baseLockoutMs?: number
  maxLockoutMs?: number
  maxEntries?: number
  now?: () => number
}

type RateLimitBucket = { timestamps: number[]; consecutiveFailures: number; lockedUntil: number }
type TrustProxyMatcher = { mode: 'none' | 'all' | 'list'; blockList?: BlockList }

const DEFAULT_MAX_ENTRIES = 2048
const DEFAULT_BASE_LOCKOUT_MS = 30_000
const DEFAULT_MAX_LOCKOUT_MS = 15 * 60_000

let cachedTrustProxySpec: { raw: string; matcher: TrustProxyMatcher } | null = null

export class SlidingWindowRateLimiter {
  private readonly windowMs: number
  private readonly maxRequests: number
  private readonly maxConsecutiveFailures: number
  private readonly baseLockoutMs: number
  private readonly maxLockoutMs: number
  private readonly maxEntries: number
  private readonly now: () => number
  private readonly buckets = new Map<string, RateLimitBucket>()

  constructor(options: SlidingWindowRateLimiterOptions) {
    this.windowMs = Math.max(1000, options.windowMs)
    this.maxRequests = Math.max(1, options.maxRequests)
    this.maxConsecutiveFailures = Math.max(0, options.maxConsecutiveFailures ?? 0)
    this.baseLockoutMs = Math.max(1000, options.baseLockoutMs ?? DEFAULT_BASE_LOCKOUT_MS)
    this.maxLockoutMs = Math.max(this.baseLockoutMs, options.maxLockoutMs ?? DEFAULT_MAX_LOCKOUT_MS)
    this.maxEntries = Math.max(16, options.maxEntries ?? DEFAULT_MAX_ENTRIES)
    this.now = options.now ?? (() => Date.now())
  }

  consume(key: string): RateLimitDecision {
    const now = this.now()
    const bucket = this.getOrCreateBucket(key, now)
    this.pruneBucket(bucket, now)
    if (bucket.lockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.lockedUntil - now) / 1000))
      }
    }
    if (bucket.timestamps.length >= this.maxRequests) {
      const oldest = bucket.timestamps[0] ?? now
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000))
      }
    }
    bucket.timestamps.push(now)
    return { allowed: true, remaining: Math.max(0, this.maxRequests - bucket.timestamps.length) }
  }

  recordFailure(key: string): void {
    const now = this.now()
    const bucket = this.getOrCreateBucket(key, now)
    this.pruneBucket(bucket, now)
    bucket.consecutiveFailures += 1
    if (
      this.maxConsecutiveFailures > 0 &&
      bucket.consecutiveFailures >= this.maxConsecutiveFailures
    ) {
      const exp = Math.min(bucket.consecutiveFailures - this.maxConsecutiveFailures, 10)
      const lockoutMs = Math.min(this.maxLockoutMs, this.baseLockoutMs * 2 ** exp)
      bucket.lockedUntil = Math.max(bucket.lockedUntil, now + lockoutMs)
    }
  }

  recordSuccess(key: string): void {
    const bucket = this.buckets.get(key)
    if (bucket) {
      bucket.consecutiveFailures = 0
      bucket.lockedUntil = 0
    }
  }

  getTrackedKeyCount(): number {
    return this.buckets.size
  }

  private getOrCreateBucket(key: string, now: number): RateLimitBucket {
    const existing = this.buckets.get(key)
    if (existing) {
      this.buckets.delete(key)
      this.buckets.set(key, existing)
      return existing
    }
    if (this.buckets.size >= this.maxEntries) {
      this.evictStaleOrOldest(now)
    }
    const created: RateLimitBucket = { timestamps: [], consecutiveFailures: 0, lockedUntil: 0 }
    this.buckets.set(key, created)
    return created
  }

  private pruneBucket(bucket: RateLimitBucket, now: number): void {
    const cutoff = now - this.windowMs
    let drop = 0
    while (drop < bucket.timestamps.length && (bucket.timestamps[drop] ?? 0) <= cutoff) {
      drop += 1
    }
    if (drop > 0) {
      bucket.timestamps.splice(0, drop)
    }
    if (bucket.lockedUntil > 0 && bucket.lockedUntil <= now) {
      bucket.lockedUntil = 0
    }
  }

  private evictStaleOrOldest(now: number): void {
    for (const [key, bucket] of this.buckets) {
      this.pruneBucket(bucket, now)
      if (bucket.timestamps.length === 0 && bucket.lockedUntil <= now) {
        this.buckets.delete(key)
      }
      if (this.buckets.size < this.maxEntries) {
        return
      }
    }
    while (this.buckets.size >= this.maxEntries) {
      const oldest = this.buckets.keys().next().value
      if (oldest === undefined) {
        break
      }
      this.buckets.delete(oldest)
    }
  }
}

export function createAuthRateLimiter(
  env: NodeJS.ProcessEnv = process.env
): SlidingWindowRateLimiter {
  return new SlidingWindowRateLimiter({
    windowMs: parseIntEnv(env.MMP_AUTH_RATE_LIMIT_WINDOW_MS, 1) ?? 60_000,
    maxRequests: parseIntEnv(env.MMP_AUTH_RATE_LIMIT_MAX, 1) ?? 10,
    maxConsecutiveFailures: parseIntEnv(env.MMP_AUTH_RATE_LIMIT_MAX_FAILURES, 0) ?? 5,
    maxEntries: DEFAULT_MAX_ENTRIES
  })
}

export function createJoinRateLimiter(
  env: NodeJS.ProcessEnv = process.env
): SlidingWindowRateLimiter {
  return new SlidingWindowRateLimiter({
    windowMs: parseIntEnv(env.MMP_JOIN_RATE_LIMIT_WINDOW_MS, 1) ?? 60_000,
    maxRequests: parseIntEnv(env.MMP_JOIN_RATE_LIMIT_MAX, 1) ?? 20,
    maxConsecutiveFailures: parseIntEnv(env.MMP_JOIN_RATE_LIMIT_MAX_FAILURES, 0) ?? 10,
    maxEntries: DEFAULT_MAX_ENTRIES
  })
}

export function isTrustedProxyPeer(
  remoteAddress: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const matcher = compileTrustProxyMatcher(env.MMP_TRUST_PROXY)
  if (matcher.mode !== 'list') {
    return matcher.mode === 'all'
  }
  const ip = normalizeIpAddress(remoteAddress)
  return Boolean(ip && matcher.blockList?.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4'))
}

export function resolveClientIp(
  request: IncomingMessage,
  env: NodeJS.ProcessEnv = process.env
): string {
  const peerIp = normalizeIpAddress(request.socket?.remoteAddress)
  if (!isTrustedProxyPeer(request.socket?.remoteAddress, env)) {
    return peerIp ?? 'unknown'
  }
  const xff = request.headers['x-forwarded-for']
  const rawList = Array.isArray(xff) ? xff.join(',') : (xff ?? '')
  const ips = rawList
    .split(',')
    .map((part) => normalizeIpAddress(part))
    .filter((ip): ip is string => ip !== null)
  for (let i = ips.length - 1; i >= 0; i -= 1) {
    const candidate = ips[i]
    if (candidate && !isTrustedProxyPeer(candidate, env)) {
      return candidate
    }
  }
  const realIpHeader = request.headers['x-real-ip']
  const realIp = normalizeIpAddress(Array.isArray(realIpHeader) ? realIpHeader[0] : realIpHeader)
  return ips[0] ?? realIp ?? peerIp ?? 'unknown'
}

function compileTrustProxyMatcher(rawEnv: string | undefined): TrustProxyMatcher {
  const raw = (rawEnv ?? 'loopback').trim().toLowerCase()
  if (cachedTrustProxySpec?.raw === raw) {
    return cachedTrustProxySpec.matcher
  }
  let matcher: TrustProxyMatcher
  if (raw === '0' || raw === 'false' || raw === 'none' || raw === 'off') {
    matcher = { mode: 'none' }
  } else if (raw === '1' || raw === 'true' || raw === 'all' || raw === '*') {
    matcher = { mode: 'all' }
  } else {
    const blockList = new BlockList()
    for (const entry of (raw || 'loopback')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)) {
      addTrustProxyEntry(blockList, entry)
    }
    matcher = { mode: 'list', blockList }
  }
  cachedTrustProxySpec = { raw, matcher }
  return matcher
}

function addTrustProxyEntry(blockList: BlockList, entry: string): void {
  if (entry === 'loopback' || entry === 'private') {
    blockList.addSubnet('127.0.0.0', 8, 'ipv4')
    blockList.addAddress('::1', 'ipv6')
    if (entry === 'private') {
      blockList.addSubnet('10.0.0.0', 8, 'ipv4')
      blockList.addSubnet('172.16.0.0', 12, 'ipv4')
      blockList.addSubnet('192.168.0.0', 16, 'ipv4')
      blockList.addSubnet('fc00::', 7, 'ipv6')
      blockList.addSubnet('fe80::', 10, 'ipv6')
    }
    return
  }
  const slash = entry.indexOf('/')
  const ip = normalizeIpAddress(slash === -1 ? entry : entry.slice(0, slash))
  const family = ip ? isIP(ip) : 0
  if (!ip || !family) {
    return
  }
  const ipType = family === 6 ? 'ipv6' : 'ipv4'
  if (slash === -1) {
    blockList.addAddress(ip, ipType)
    return
  }
  const prefix = Number.parseInt(entry.slice(slash + 1), 10)
  if (Number.isInteger(prefix) && prefix >= 0 && prefix <= (family === 6 ? 128 : 32)) {
    blockList.addSubnet(ip, prefix, ipType)
  }
}

function normalizeIpAddress(raw: string | undefined | null): string | null {
  if (!raw) {
    return null
  }
  const stripped = (
    raw
      .trim()
      .replace(/^\[|\]$/g, '')
      .split('%')[0] ?? ''
  ).trim()
  if (stripped.toLowerCase().startsWith('::ffff:')) {
    const mapped = stripped.slice(7)
    if (isIP(mapped) === 4) {
      return mapped
    }
  }
  return isIP(stripped) ? stripped : null
}

function parseIntEnv(raw: string | undefined, min: number): number | null {
  if (!raw) {
    return null
  }
  const parsed = Number.parseInt(raw.trim(), 10)
  return Number.isFinite(parsed) && parsed >= min ? parsed : null
}
