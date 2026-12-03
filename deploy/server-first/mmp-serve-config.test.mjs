import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import {
  DEFAULT_MMP_ADMIN_USER,
  DEFAULT_MMP_BIND,
  DEFAULT_MMP_PORT,
  DEFAULT_MMP_SERVER_NAME,
  formatStartupBanner,
  resolveServeConfig,
  validateBuildArtifacts
} from './mmp-serve-config.mjs'

const REPO_ROOT = '/repo/mmp'
const WORK_DIR = '/work/run'

test('resolveServeConfig applies Server-First defaults for network launch', () => {
  const config = resolveServeConfig({
    argv: [],
    env: { PATH: '/usr/bin' },
    cwd: WORK_DIR,
    repoRoot: REPO_ROOT
  })

  assert.equal(config.help, false)
  assert.equal(config.port, DEFAULT_MMP_PORT)
  assert.equal(config.bind, DEFAULT_MMP_BIND)
  assert.equal(config.dataDir, resolve(WORK_DIR, './.mmp-server-data'))
  assert.equal(config.adminUser, DEFAULT_MMP_ADMIN_USER)
  assert.equal(config.serverName, DEFAULT_MMP_SERVER_NAME)
  assert.equal(config.allowPublic, true)
  assert.equal(config.devAutoAuth, false)
  assert.equal(config.directUrl, 'http://127.0.0.1:7620/')

  assert.deepEqual(config.orcadArgs, [
    join(REPO_ROOT, 'out', 'orcad', 'orcad.js'),
    '--bind',
    '0.0.0.0',
    '--port',
    '7620',
    '--web-client-root',
    join(REPO_ROOT, 'out', 'web'),
    '--no-pairing',
    '--allow-public'
  ])

  assert.equal(config.childEnv.ORCA_USER_DATA, config.dataDir)
  assert.equal(config.childEnv.ORCA_BACKGROUND_LAUNCH, '1')
  assert.equal(config.childEnv.MMP_SERVER_FIRST, '1')
  assert.equal(config.childEnv.MMP_SERVER_NAME, 'MMP Server')
  assert.equal(config.childEnv.MMP_ADMIN_USER, 'admin')
  assert.equal(config.childEnv.MMP_ALLOW_PUBLIC, '1')
  assert.equal(config.childEnv.MMP_PUBLIC_URL, undefined)
  assert.equal(config.childEnv.MMP_ADMIN_PASSWORD, undefined)
  assert.equal(config.childEnv.MMP_DEV_AUTO_AUTH, undefined)
})

test('--local binds loopback and disables --allow-public unless public URL or explicit override is set', () => {
  const localOnly = resolveServeConfig({
    argv: ['--local', '--port', '7625'],
    env: {},
    cwd: WORK_DIR,
    repoRoot: REPO_ROOT
  })

  assert.equal(localOnly.bind, '127.0.0.1')
  assert.equal(localOnly.port, 7625)
  assert.equal(localOnly.allowPublic, false)
  assert.equal(localOnly.directUrl, 'http://127.0.0.1:7625/')
  assert.ok(!localOnly.orcadArgs.includes('--allow-public'))
  assert.equal(localOnly.childEnv.MMP_ALLOW_PUBLIC, '0')

  const localBehindProxy = resolveServeConfig({
    argv: ['--local'],
    env: { MMP_PUBLIC_URL: 'https://mmp.example.com/' },
    cwd: WORK_DIR,
    repoRoot: REPO_ROOT
  })

  assert.equal(localBehindProxy.bind, '127.0.0.1')
  assert.equal(localBehindProxy.publicUrl, 'https://mmp.example.com')
  assert.equal(localBehindProxy.allowPublic, true)
  assert.ok(localBehindProxy.orcadArgs.includes('--allow-public'))
  assert.equal(localBehindProxy.childEnv.MMP_PUBLIC_URL, 'https://mmp.example.com')
  assert.equal(localBehindProxy.childEnv.MMP_ALLOW_PUBLIC, '1')
})

test('CLI flags override environment variables and support inline = syntax', () => {
  const config = resolveServeConfig({
    argv: [
      '--bind=10.0.0.8',
      '--port=8443',
      '--data-dir=/srv/mmp-data',
      '--public-url=https://workbench.example.org/app/',
      '--server-name=Prod MMP',
      '--no-allow-public',
      '--dev-auto-auth'
    ],
    env: {
      MMP_PORT: '7620',
      MMP_BIND: '127.0.0.1',
      MMP_DATA_DIR: '/ignored',
      MMP_PUBLIC_URL: 'https://old.example.org',
      MMP_SERVER_NAME: 'Old Name',
      MMP_ALLOW_PUBLIC: '1',
      MMP_ADMIN_USER: 'ops',
      MMP_ADMIN_PASSWORD: 'secret-password'
    },
    cwd: WORK_DIR,
    repoRoot: REPO_ROOT
  })

  assert.equal(config.bind, '10.0.0.8')
  assert.equal(config.port, 8443)
  assert.equal(config.dataDir, resolve('/srv/mmp-data'))
  assert.equal(config.publicUrl, 'https://workbench.example.org/app')
  assert.equal(config.serverName, 'Prod MMP')
  assert.equal(config.allowPublic, false)
  assert.equal(config.devAutoAuth, true)
  assert.equal(config.directUrl, 'http://10.0.0.8:8443/')
  assert.ok(!config.orcadArgs.includes('--allow-public'))
  assert.equal(config.childEnv.MMP_ADMIN_USER, 'ops')
  assert.equal(config.childEnv.MMP_ADMIN_PASSWORD, 'secret-password')
  assert.equal(config.childEnv.MMP_DEV_AUTO_AUTH, '1')
  assert.equal(config.childEnv.MMP_PUBLIC_URL, 'https://workbench.example.org/app')
})

test('MMP_ALLOW_PUBLIC env overrides default allowPublic derivation in both directions', () => {
  const forcedOff = resolveServeConfig({
    argv: [],
    env: { MMP_BIND: '0.0.0.0', MMP_ALLOW_PUBLIC: '0' },
    cwd: WORK_DIR,
    repoRoot: REPO_ROOT
  })
  assert.equal(forcedOff.allowPublic, false)
  assert.ok(!forcedOff.orcadArgs.includes('--allow-public'))

  const forcedOn = resolveServeConfig({
    argv: ['--local'],
    env: { MMP_ALLOW_PUBLIC: '1' },
    cwd: WORK_DIR,
    repoRoot: REPO_ROOT
  })
  assert.equal(forcedOn.allowPublic, true)
  assert.ok(forcedOn.orcadArgs.includes('--allow-public'))
})

test('empty optional env strings fall back cleanly without leaking stale values', () => {
  const config = resolveServeConfig({
    argv: [],
    env: {
      MMP_PORT: '',
      MMP_BIND: '  ',
      MMP_PUBLIC_URL: '',
      MMP_ADMIN_PASSWORD: '   ',
      MMP_DEV_AUTO_AUTH: '0',
      MMP_ALLOW_PUBLIC: ''
    },
    cwd: WORK_DIR,
    repoRoot: REPO_ROOT
  })

  assert.equal(config.port, DEFAULT_MMP_PORT)
  assert.equal(config.bind, DEFAULT_MMP_BIND)
  assert.equal(config.publicUrl, undefined)
  assert.equal(config.hasAdminPassword, false)
  assert.equal(config.devAutoAuth, false)
  assert.equal(config.allowPublic, true)
  assert.equal(config.childEnv.MMP_PUBLIC_URL, undefined)
  assert.equal(config.childEnv.MMP_ADMIN_PASSWORD, undefined)
  assert.equal(config.childEnv.MMP_DEV_AUTO_AUTH, undefined)
})

test('--help returns help flag without requiring valid env', () => {
  assert.deepEqual(resolveServeConfig({ argv: ['--help'], env: { MMP_PORT: 'not-a-port' } }), {
    help: true
  })
  assert.deepEqual(resolveServeConfig({ argv: ['-h'], env: {} }), { help: true })
})

test('rejects invalid ports, hostnames, URLs, and unknown CLI flags', () => {
  assert.throws(() => resolveServeConfig({ argv: ['--port', '70000'], env: {} }), /0-65535/)
  assert.throws(() => resolveServeConfig({ argv: ['--port', 'abc'], env: {} }), /0-65535/)
  assert.throws(
    () => resolveServeConfig({ argv: ['--bind', 'example.com'], env: {} }),
    /literal IP/
  )
  assert.throws(
    () => resolveServeConfig({ argv: [], env: { MMP_PUBLIC_URL: 'ftp://mmp.example.com' } }),
    /http:\/\/ or https:\/\//
  )
  assert.throws(() => resolveServeConfig({ argv: ['--unknown-flag'], env: {} }), /Unknown argument/)
  assert.throws(() => resolveServeConfig({ argv: ['--bind='], env: {} }), /expects a value/)
})

test('startup banner omits admin password while showing URLs and server metadata', () => {
  const config = resolveServeConfig({
    argv: ['--local', '--port', '7630'],
    env: {
      MMP_ADMIN_USER: 'lead',
      MMP_ADMIN_PASSWORD: 'super-secret-password',
      MMP_PUBLIC_URL: 'https://mmp.example.com',
      MMP_SERVER_NAME: 'Team MMP'
    },
    cwd: WORK_DIR,
    repoRoot: REPO_ROOT
  })

  const banner = formatStartupBanner(config)
  assert.match(banner, /Team MMP/)
  assert.match(banner, /http:\/\/127\.0\.0\.1:7630\//)
  assert.match(banner, /https:\/\/mmp\.example\.com\//)
  assert.ok(!banner.includes('super-secret-password'))
})

test('validateBuildArtifacts detects missing and present build outputs', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'mmp-serve-artifacts-'))
  try {
    const orcadEntry = join(sandbox, 'out', 'orcad', 'orcad.js')
    const webClientIndex = join(sandbox, 'out', 'web', 'web-index.html')

    const nonePresent = validateBuildArtifacts({ orcadEntry, webClientIndex })
    assert.equal(nonePresent.ok, false)
    assert.equal(nonePresent.missing.length, 2)
    assert.match(nonePresent.buildCommand, /build:orcad/)
    assert.match(nonePresent.buildCommand, /build:web/)

    mkdirSync(join(sandbox, 'out', 'orcad'), { recursive: true })
    writeFileSync(orcadEntry, '// stub\n')
    const onlyOrcad = validateBuildArtifacts({ orcadEntry, webClientIndex })
    assert.equal(onlyOrcad.ok, false)
    assert.deepEqual(onlyOrcad.missing, [webClientIndex])
    assert.equal(onlyOrcad.buildCommand, 'pnpm run build:web')

    mkdirSync(join(sandbox, 'out', 'web'), { recursive: true })
    writeFileSync(webClientIndex, '<!doctype html>\n')
    const allPresent = validateBuildArtifacts({ orcadEntry, webClientIndex })
    assert.equal(allPresent.ok, true)
    assert.deepEqual(allPresent.missing, [])
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
