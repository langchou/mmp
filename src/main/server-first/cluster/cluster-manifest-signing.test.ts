import { generateKeyPairSync, sign } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener, type Server } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { signWorkerBundleFiles } from '../../../../deploy/server-first/sign-worker-bundle.mjs'
import {
  enrollWorker,
  executeWorkerJob,
  verifyManifestEd25519Signature
} from '../../../../deploy/server-first/worker/mmp-worker-jobs.mjs'
import { SlidingWindowRateLimiter } from '../server-auth-rate-limiter'
import { ServerAuthStore } from '../server-auth-store'
import { ClusterControlPlane } from './cluster-control-plane'
import {
  buildCanonicalWorkerManifestPayload,
  signWorkerManifest,
  verifyWorkerManifestSignature,
  WORKER_SIGNING_KEY_FILENAME
} from './cluster-manifest-signing'
import { handlePublicClusterRoute } from './cluster-public-http'

const tempDirs: string[] = []
const cleanups: (() => Promise<void> | void)[] = []

function makeTempDir(prefix = 'mmp-signing-test-'): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

async function startServer(handler: RequestListener): Promise<{ server: Server; port: number }> {
  const server = createServer(handler)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  return { server, port }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {}
}

describe('Ed25519 worker manifest signing & verification', () => {
  it('generates and persists a 0600 master Ed25519 key, verifies canonical payloads, and rejects tampering', async () => {
    const userDataPath = makeTempDir('mmp-master-sign-')
    const workerDir = makeTempDir('mmp-worker-src-')
    const agentFilePath = path.join(workerDir, 'mmp-worker.mjs')
    writeFileSync(agentFilePath, "const WORKER_AGENT_VERSION = '0.4.0'\n")
    const sha256 = 'a'.repeat(64)
    const jobsSha256 = 'b'.repeat(64)

    const [first, second] = await Promise.all([
      signWorkerManifest({ version: '0.4.0', sha256, jobsSha256, agentFilePath, userDataPath }),
      signWorkerManifest({ version: '0.4.0', sha256, jobsSha256, agentFilePath, userDataPath })
    ])

    expect(first.algorithm).toBe('ed25519')
    expect(first.mode).toBe('master')
    expect(first.keyId).toMatch(/^[0-9a-f]{16}$/u)
    expect(first.publicKey).toBe(second.publicKey)
    expect(first.signature).toBe(second.signature)

    const keyFile = path.join(userDataPath, WORKER_SIGNING_KEY_FILENAME)
    if (process.platform !== 'win32') {
      expect(statSync(keyFile).mode & 0o777).toBe(0o600)
    }

    expect(
      verifyWorkerManifestSignature({
        version: '0.4.0',
        sha256,
        jobsSha256,
        publicKey: first.publicKey,
        signature: first.signature
      })
    ).toBe(true)

    // Any tampered payload field or signature must fail verification.
    expect(
      verifyWorkerManifestSignature({
        version: '0.4.1',
        sha256,
        jobsSha256,
        publicKey: first.publicKey,
        signature: first.signature
      })
    ).toBe(false)
    expect(
      verifyWorkerManifestSignature({
        version: '0.4.0',
        sha256: 'c'.repeat(64),
        jobsSha256,
        publicKey: first.publicKey,
        signature: first.signature
      })
    ).toBe(false)
    const tamperedSig = Buffer.from(first.signature, 'base64')
    tamperedSig[0] = (tamperedSig[0] ?? 0) ^ 0xff
    expect(
      verifyWorkerManifestSignature({
        version: '0.4.0',
        sha256,
        jobsSha256,
        publicKey: first.publicKey,
        signature: tamperedSig.toString('base64')
      })
    ).toBe(false)
  })

  it('prefers valid offline mmp-worker.sig.json from sign-worker-bundle.mjs and rejects stale digests', async () => {
    const userDataPath = makeTempDir('mmp-offline-master-')
    const workerDir = makeTempDir('mmp-offline-bundle-')
    const repoWorkerDir = path.resolve(process.cwd(), 'deploy/server-first/worker')
    const agentPath = path.join(workerDir, 'mmp-worker.mjs')
    const jobsPath = path.join(workerDir, 'mmp-worker-jobs.mjs')
    copyFileSync(path.join(repoWorkerDir, 'mmp-worker.mjs'), agentPath)
    copyFileSync(path.join(repoWorkerDir, 'mmp-worker-jobs.mjs'), jobsPath)

    const offlineKeyOut = path.join(makeTempDir('mmp-offline-key-'), 'release-key.json')
    const { record } = await signWorkerBundleFiles({ workerDir, keyOutPath: offlineKeyOut })
    if (process.platform !== 'win32') {
      expect(statSync(offlineKeyOut).mode & 0o777).toBe(0o600)
    }

    const signed = await signWorkerManifest({
      version: record.version,
      sha256: record.sha256,
      jobsSha256: record.jobsSha256,
      agentFilePath: agentPath,
      userDataPath
    })
    expect(signed.mode).toBe('offline')
    expect(signed.keyId).toBe(record.keyId)
    expect(signed.publicKey).toBe(record.publicKey)
    expect(signed.signature).toBe(record.signature)

    // Digest mismatch between served bundle and mmp-worker.sig.json must not be served as offline.
    const stale = await signWorkerManifest({
      version: record.version,
      sha256: 'f'.repeat(64),
      jobsSha256: record.jobsSha256,
      agentFilePath: agentPath,
      userDataPath
    })
    expect(stale.mode).toBe('master')
    expect(stale.publicKey).not.toBe(record.publicKey)
  })

  it('pins Ed25519 keys on join, enforces join rate limiting, and aborts self-update cleanly on tampered signature or key mismatch', async () => {
    const masterDir = makeTempDir('mmp-sign-e2e-master-')
    const authStore = new ServerAuthStore({ userDataPath: masterDir, env: {} })
    const controlPlane = new ClusterControlPlane({ userDataPath: masterDir, authStore })
    await Promise.all([authStore.ready(), controlPlane.store.ready()])
    cleanups.push(async () => {
      controlPlane.stop()
      await controlPlane.flush()
    })

    const joinLimiter = new SlidingWindowRateLimiter({
      windowMs: 60_000,
      maxRequests: 20,
      maxConsecutiveFailures: 3
    })
    const { port } = await startServer((req, res) => {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
      void handlePublicClusterRoute(
        pathname,
        (req.method ?? 'GET').toUpperCase(),
        req,
        res,
        controlPlane,
        `http://127.0.0.1:${port}`,
        { joinRateLimiter: joinLimiter }
      ).then((handled) => {
        if (!handled && !res.writableEnded) {
          res.statusCode = 404
          res.end()
        }
      })
    })
    const masterUrl = `http://127.0.0.1:${port}`

    // 1. Master /api/cluster/worker-manifest returns verified Ed25519 signature metadata
    const manifestRes = await fetch(`${masterUrl}/api/cluster/worker-manifest`)
    expect(manifestRes.status).toBe(200)
    const manifest = asRecord(await manifestRes.json())
    const signing = asRecord(manifest.signing)
    expect(signing.algorithm).toBe('ed25519')
    expect(signing.mode).toBe('master')
    expect(manifest.publicKey).toBe(signing.publicKey)
    expect(manifest.signature).toBe(signing.signature)
    expect(verifyManifestEd25519Signature(manifest, String(manifest.publicKey)).verified).toBe(true)

    // 2. enrollWorker TOFU-pins Master's publicKey into 0600 worker-config.json
    const { token } = controlPlane.store.createJoinToken({ label: 'Signing E2E' })
    const tofuWorkerDir = makeTempDir('mmp-tofu-worker-')
    const tofuConfig = asRecord(
      await enrollWorker({
        masterUrl,
        joinToken: token,
        dataDir: tofuWorkerDir,
        name: 'tofu-worker',
        mode: 'probe-only'
      })
    )
    expect(tofuConfig.trustedSigningPublicKey).toBe(manifest.publicKey)
    const tofuConfigPath = path.join(tofuWorkerDir, 'worker-config.json')
    if (process.platform !== 'win32') {
      expect(statSync(tofuConfigPath).mode & 0o777).toBe(0o600)
    }

    // 3. Valid signed self-update succeeds when pinned key matches
    const updateDir = makeTempDir('mmp-update-valid-')
    const validEntry = path.join(updateDir, 'mmp-worker.mjs')
    writeFileSync(validEntry, '// old worker\n')
    const validOutcome = asRecord(
      await executeWorkerJob(
        {
          masterUrl,
          dataDir: tofuWorkerDir,
          entryFile: validEntry,
          currentVersion: '0.1.0'
        },
        { kind: 'worker-self-update' },
        () => {}
      )
    )
    expect(validOutcome.ok).toBe(true)
    expect(readFileSync(validEntry, 'utf8')).toContain('WORKER_AGENT_VERSION')

    // 4. Tampered signature, tampered payload, and key mismatch abort BEFORE touching disk
    const rogueKeys = generateKeyPairSync('ed25519')
    const roguePubBase64 = rogueKeys.publicKey
      .export({ format: 'der', type: 'spki' })
      .toString('base64')
    const explicitPinDir = makeTempDir('mmp-explicit-pin-')
    await enrollWorker({
      masterUrl,
      joinToken: token,
      dataDir: explicitPinDir,
      name: 'pinned-worker',
      mode: 'probe-only',
      signingPubkey: roguePubBase64
    })

    const untouchedEntry = path.join(explicitPinDir, 'mmp-worker.mjs')
    const untouchedJobs = path.join(explicitPinDir, 'mmp-worker-jobs.mjs')
    writeFileSync(untouchedEntry, '// pinned-original-agent\n')
    writeFileSync(untouchedJobs, '// pinned-original-jobs\n')

    // Key mismatch against pinned rogue key (Master is signed with Master key)
    const mismatchOutcome = asRecord(
      await executeWorkerJob(
        {
          masterUrl,
          dataDir: explicitPinDir,
          entryFile: untouchedEntry,
          currentVersion: '0.1.0'
        },
        { kind: 'worker-self-update' },
        () => {}
      )
    )
    expect(mismatchOutcome.ok).toBe(false)
    expect(String(mismatchOutcome.error)).toMatch(/mismatch/i)
    expect(readFileSync(untouchedEntry, 'utf8')).toBe('// pinned-original-agent\n')
    expect(readFileSync(untouchedJobs, 'utf8')).toBe('// pinned-original-jobs\n')

    // Tampered manifest signature & tampered payload served from a fake Master
    let tamperedManifest: Record<string, unknown> = {}
    const evilServer = await startServer((req, res) => {
      if (req.url === '/api/cluster/worker-manifest') {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(tamperedManifest))
        return
      }
      res.end('// malicious payload\n')
    })
    const evilUrl = `http://127.0.0.1:${evilServer.port}`

    const badSigBytes = Buffer.from(String(manifest.signature), 'base64')
    badSigBytes[0] = (badSigBytes[0] ?? 0) ^ 0xaa
    tamperedManifest = {
      ...manifest,
      signature: badSigBytes.toString('base64'),
      signing: { ...signing, signature: badSigBytes.toString('base64') }
    }
    const badSigOutcome = asRecord(
      await executeWorkerJob(
        {
          masterUrl: evilUrl,
          dataDir: tofuWorkerDir,
          entryFile: untouchedEntry,
          currentVersion: '0.1.0'
        },
        { kind: 'worker-self-update' },
        () => {}
      )
    )
    expect(badSigOutcome.ok).toBe(false)
    expect(String(badSigOutcome.error)).toMatch(/signature verification failed/i)
    expect(readFileSync(untouchedEntry, 'utf8')).toBe('// pinned-original-agent\n')

    // Tampered payload version with valid signature for original version
    const validRogueSig = sign(
      null,
      Buffer.from(
        buildCanonicalWorkerManifestPayload({
          version: '0.4.0',
          sha256: String(manifest.sha256),
          jobsSha256: String(manifest.jobsSha256)
        }),
        'utf8'
      ),
      rogueKeys.privateKey
    ).toString('base64')
    tamperedManifest = {
      version: '0.9.9-tampered',
      sha256: manifest.sha256,
      jobsSha256: manifest.jobsSha256,
      publicKey: roguePubBase64,
      signature: validRogueSig,
      signing: {
        algorithm: 'ed25519',
        mode: 'offline',
        keyId: 'deadbeefcafebabe',
        publicKey: roguePubBase64,
        signature: validRogueSig
      }
    }
    const badPayloadOutcome = asRecord(
      await executeWorkerJob(
        {
          masterUrl: evilUrl,
          dataDir: explicitPinDir,
          entryFile: untouchedEntry,
          currentVersion: '0.1.0'
        },
        { kind: 'worker-self-update' },
        () => {}
      )
    )
    expect(badPayloadOutcome.ok).toBe(false)
    expect(String(badPayloadOutcome.error)).toMatch(/signature verification failed/i)
    expect(readFileSync(untouchedEntry, 'utf8')).toBe('// pinned-original-agent\n')

    // 5. Burst failed POST /api/cluster/join triggers 429 + Retry-After
    for (let i = 0; i < 3; i += 1) {
      const failRes = await fetch(`${masterUrl}/api/cluster/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'mmp_join_wrong_token' })
      })
      expect(failRes.status).toBe(401)
    }
    const throttled = await fetch(`${masterUrl}/api/cluster/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    })
    expect(throttled.status).toBe(429)
    expect(Number(throttled.headers.get('retry-after'))).toBeGreaterThanOrEqual(1)
  })
})
