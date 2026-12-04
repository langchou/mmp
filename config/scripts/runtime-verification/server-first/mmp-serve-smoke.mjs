#!/usr/bin/env node
/** Standalone Server-First smoke verifier for mmp-serve.mjs (zero external dependencies). */
import { spawn } from 'node:child_process'
import { createPublicKey, randomBytes, verify } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
const SERVE_ENTRY = path.join(REPO_ROOT, 'deploy/server-first/mmp-serve.mjs')
const SHA256_RE = /^[0-9a-f]{64}$/i
const log = (msg) => process.stdout.write(`[mmp-serve-smoke] ${msg}\n`)
const assert = (ok, msg) => {
  if (!ok) {
    throw new Error(msg)
  }
}

const reservePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer().unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close((err) => (err ? reject(err) : resolve(port)))
    })
  })

async function jsonRequest(url, options) {
  const res = await fetch(url, options)
  assert(res.status === 200, `${url} -> HTTP ${res.status}`)
  return { res, body: await res.json() }
}

const postJson = (url, data, cookie) =>
  jsonRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(data)
  })

async function waitForHealth(baseUrl, child, getLogs) {
  const deadline = Date.now() + 30_000
  let lastErr = 'no response'
  while (Date.now() < deadline) {
    assert(child.exitCode === null, `mmp-serve exited (${child.exitCode}):\n${getLogs()}`)
    try {
      const res = await fetch(`${baseUrl}/api/health`)
      if (res.ok) {
        const b = await res.json()
        assert(b.ok === true && b.mode === 'server-first' && b.runtimeId, 'Bad /api/health')
        return b
      }
      lastErr = `HTTP ${res.status}`
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err)
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Timed out waiting for /api/health (${lastErr}):\n${getLogs()}`)
}

function verifyManifestEd25519(m) {
  const validShas = SHA256_RE.test(m.sha256 || '') && SHA256_RE.test(m.jobsSha256 || '')
  assert(m.version && validShas && m.signing?.algorithm === 'ed25519', 'Bad manifest metadata')
  const pubB64 = m.signing.publicKey || m.publicKey
  const sigB64 = m.signing.signature || m.signature
  assert(typeof pubB64 === 'string' && typeof sigB64 === 'string', 'Missing Ed25519 fields')
  const canonical = `mmp-worker-manifest-v1\n${m.version}\n${m.sha256.toLowerCase()}\n${m.jobsSha256.toLowerCase()}`
  const key = createPublicKey({ key: Buffer.from(pubB64, 'base64'), format: 'der', type: 'spki' })
  assert(
    verify(null, Buffer.from(canonical), key, Buffer.from(sigB64, 'base64')),
    'Bad Ed25519 sig'
  )
}

async function verifySseSnapshot(baseUrl, cookie) {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(new Error('SSE timeout')), 10_000)
  try {
    const res = await fetch(`${baseUrl}/api/cluster/events`, {
      headers: { Cookie: cookie, Accept: 'text/event-stream' },
      signal: ac.signal
    })
    assert(res.status === 200, `/api/cluster/events -> HTTP ${res.status}`)
    const ctype = res.headers.get('content-type') || ''
    assert(ctype.includes('text/event-stream') && res.body, 'Invalid SSE response')
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      for (let i = buf.indexOf('\n\n'); i !== -1; i = buf.indexOf('\n\n')) {
        const lines = buf.slice(0, i).split('\n')
        buf = buf.slice(i + 2)
        const evt =
          lines
            .find((l) => l.startsWith('event:'))
            ?.slice(6)
            .trim() || 'message'
        const data = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart())
        if (evt === 'snapshot' && data.length > 0) {
          const parsed = JSON.parse(data.join('\n'))
          const nodes = Array.isArray(parsed.nodes) ? parsed.nodes : parsed.overview?.nodes
          assert(Array.isArray(nodes), 'SSE snapshot missing nodes array')
          return { nodes }
        }
      }
    }
    throw new Error('SSE stream closed before event: snapshot')
  } finally {
    clearTimeout(timer)
    ac.abort()
  }
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return
  }
  const exited = new Promise((r) => child.once('exit', r))
  child.kill('SIGTERM')
  const timeout = new Promise((r) => setTimeout(() => r(true), 5_000))
  if ((await Promise.race([exited.then(() => false), timeout])) && child.exitCode === null) {
    child.kill('SIGKILL')
    await exited
  }
}

async function main() {
  const port = await reservePort()
  const dataDir = await mkdtemp(path.join(tmpdir(), 'mmp-serve-smoke-'))
  const password = `Smoke-${randomBytes(12).toString('hex')}`
  const baseUrl = `http://127.0.0.1:${port}`
  const logs = []
  const onLog = (c) => {
    for (const line of c.toString('utf8').split(/\r?\n/)) {
      if (line && logs.push(line) > 80) {
        logs.shift()
      }
    }
  }
  let child = null
  try {
    log(`Spawning mmp-serve.mjs on ${baseUrl}`)
    const args = [SERVE_ENTRY, '--local', '--port', String(port), '--data-dir', dataDir]
    const env = {
      ...process.env,
      ORCA_BACKGROUND_LAUNCH: '1',
      MMP_ADMIN_USER: 'admin',
      MMP_ADMIN_PASSWORD: password,
      MMP_SERVER_NAME: 'MMP Smoke'
    }
    child = spawn(process.execPath, args, {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env
    })
    child.stdout?.on('data', onLog)
    child.stderr?.on('data', onLog)

    const health = await waitForHealth(baseUrl, child, () => logs.join('\n'))
    log(`/api/health OK (${health.runtimeId})`)

    const login = await postJson(`${baseUrl}/api/server-auth/login`, {
      username: 'admin',
      password
    })
    const setCookie = login.res.headers.get('set-cookie') || ''
    const cookie = setCookie.split(';')[0]?.trim() || ''
    const cookieOk = cookie.startsWith('mmp_server_session=') && /httponly/i.test(setCookie)
    assert(cookieOk && login.body.authenticated === true, 'Bad login cookie')
    log('/api/server-auth/login OK')

    const boot = await postJson(`${baseUrl}/api/server-auth/bootstrap`, {}, cookie)
    const wsOk = boot.body.endpoint?.startsWith(`ws://127.0.0.1:${port}`)
    assert(boot.body.ok === true && typeof boot.body.offerUrl === 'string' && wsOk, 'Bad bootstrap')
    log(`/api/server-auth/bootstrap OK (${boot.body.endpoint})`)

    const { body: ov } = await jsonRequest(`${baseUrl}/api/cluster/overview`, {
      headers: { Cookie: cookie }
    })
    assert(
      ov.nodes?.some((n) => n.id === 'master-local'),
      'Overview missing master-local'
    )
    assert(ov.agentCatalog?.length >= 20, 'Overview CLI catalog incomplete')
    log(`/api/cluster/overview OK (nodes=${ov.nodes.length}, clis=${ov.agentCatalog.length})`)

    const { body: mf } = await jsonRequest(`${baseUrl}/api/cluster/worker-manifest`)
    verifyManifestEd25519(mf)
    log(`/api/cluster/worker-manifest OK (v${mf.version}, keyId=${mf.signing.keyId})`)

    const snap = await verifySseSnapshot(baseUrl, cookie)
    log(`/api/cluster/events OK (SSE snapshot nodes=${snap.nodes.length})`)
    log('ALL CHECKS PASSED')
  } finally {
    await stopChild(child)
    await rm(dataDir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err)
  process.stderr.write(`[mmp-serve-smoke] FAIL: ${msg}\n`)
  process.exit(1)
})
