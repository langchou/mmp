#!/usr/bin/env node
/** Standalone Ed25519 release signer for mmp-worker.mjs + mmp-worker-jobs.mjs -> mmp-worker.sig.json. */
import { createHash, createPrivateKey, createPublicKey, generateKeyPair, sign } from 'node:crypto'
import { chmod, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const generateKeyPairAsync = promisify(generateKeyPair)
const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex')

function parsePrivateKey(raw) {
  const s = String(raw || '').trim()
  if (s.includes('BEGIN PRIVATE KEY')) {
    return createPrivateKey(s)
  }
  const b64 = String(s.startsWith('{') ? JSON.parse(s).privateKeyPkcs8 : s)
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  return createPrivateKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'pkcs8' })
}

async function resolveSigningPrivateKey(options) {
  const envKey = (options.privateKeyRaw || process.env.MMP_OFFLINE_SIGNING_PRIVATE_KEY || '').trim()
  if (options.keyPath) {
    return parsePrivateKey(await readFile(path.resolve(options.keyPath), 'utf8'))
  }
  if (envKey) {
    return parsePrivateKey(envKey)
  }
  const { privateKey } = await generateKeyPairAsync('ed25519')
  if (options.keyOutPath) {
    const keyOut = path.resolve(options.keyOutPath)
    const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' })
    const keyPayload = {
      version: 1,
      algorithm: 'ed25519',
      keyId: sha256Hex(spki).slice(0, 16),
      publicKey: spki.toString('base64'),
      privateKeyPkcs8: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
      createdAt: Date.now()
    }
    await mkdir(path.dirname(keyOut), { recursive: true })
    await writeFile(keyOut, `${JSON.stringify(keyPayload, null, 2)}\n`, { mode: 0o600 })
    if (process.platform !== 'win32') {
      await chmod(keyOut, 0o600)
    }
  }
  return privateKey
}

export async function signWorkerBundleFiles(options = {}) {
  const workerDir = path.resolve(options.workerDir || path.join(import.meta.dirname, 'worker'))
  const outPath = path.resolve(options.outPath || path.join(workerDir, 'mmp-worker.sig.json'))
  const [agentSrc, jobsSrc] = await Promise.all([
    readFile(path.join(workerDir, 'mmp-worker.mjs'), 'utf8'),
    readFile(path.join(workerDir, 'mmp-worker-jobs.mjs'), 'utf8')
  ])
  const version = agentSrc.match(/const WORKER_AGENT_VERSION = ['"]([^'"]+)['"]/)?.[1] || '0.1.0'
  const [sha256, jobsSha256] = [sha256Hex(agentSrc), sha256Hex(jobsSrc)]
  const privateKey = await resolveSigningPrivateKey(options)
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('Signing key must be an Ed25519 private key.')
  }
  const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' })
  const canonical = `mmp-worker-manifest-v1\n${version}\n${sha256}\n${jobsSha256}`
  const record = {
    algorithm: 'ed25519',
    version,
    sha256,
    jobsSha256,
    keyId: sha256Hex(spki).slice(0, 16),
    publicKey: spki.toString('base64'),
    signature: sign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('base64'),
    signedAt: Date.now()
  }
  await mkdir(path.dirname(outPath), { recursive: true })
  await writeFile(outPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  return { outPath, record }
}

const real = (p) => realpath(p).catch(() => path.resolve(p))
if (process.argv[1] && (await real(process.argv[1])) === (await real(import.meta.filename))) {
  const opts = {}
  const flags = {
    '--worker-dir': 'workerDir',
    '--key': 'keyPath',
    '--key-out': 'keyOutPath',
    '--out': 'outPath'
  }
  for (let i = 2; i < process.argv.length - 1; i += 1) {
    if (flags[process.argv[i]]) {
      opts[flags[process.argv[i]]] = process.argv[++i]
    }
  }
  signWorkerBundleFiles(opts).then(
    ({ outPath, record }) =>
      console.log(
        `[sign-worker-bundle] Signed v${record.version} (${record.keyId}) -> ${outPath}\nPublic key: ${record.publicKey}`
      ),
    (err) => {
      console.error(
        '[sign-worker-bundle] Failed:',
        err instanceof Error ? err.message : String(err)
      )
      process.exit(1)
    }
  )
}
