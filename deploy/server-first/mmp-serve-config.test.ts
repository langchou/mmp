import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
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

describe('mmp-serve-config', () => {
  it('applies Server-First defaults for network launch', () => {
    const config = resolveServeConfig({
      argv: [],
      env: { PATH: '/usr/bin' },
      cwd: WORK_DIR,
      repoRoot: REPO_ROOT
    })

    expect(config.help).toBe(false)
    expect(config.port).toBe(DEFAULT_MMP_PORT)
    expect(config.bind).toBe(DEFAULT_MMP_BIND)
    expect(config.dataDir).toBe(resolve(WORK_DIR, './.mmp-server-data'))
    expect(config.adminUser).toBe(DEFAULT_MMP_ADMIN_USER)
    expect(config.serverName).toBe(DEFAULT_MMP_SERVER_NAME)
    expect(config.allowPublic).toBe(true)
    expect(config.devAutoAuth).toBe(false)
    expect(config.directUrl).toBe('http://127.0.0.1:7620/')

    expect(config.orcadArgs).toEqual([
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

    expect(config.childEnv.ORCA_USER_DATA).toBe(config.dataDir)
    expect(config.childEnv.ORCA_BACKGROUND_LAUNCH).toBe('1')
    expect(config.childEnv.MMP_SERVER_FIRST).toBe('1')
    expect(config.childEnv.MMP_SERVER_NAME).toBe('MMP Server')
    expect(config.childEnv.MMP_ADMIN_USER).toBe('admin')
    expect(config.childEnv.MMP_ALLOW_PUBLIC).toBe('1')
    expect(config.childEnv.MMP_PUBLIC_URL).toBeUndefined()
    expect(config.childEnv.MMP_ADMIN_PASSWORD).toBeUndefined()
    expect(config.childEnv.MMP_DEV_AUTO_AUTH).toBeUndefined()
  })

  it('binds loopback on --local and disables --allow-public unless public URL or explicit override is set', () => {
    const localOnly = resolveServeConfig({
      argv: ['--local', '--port', '7625'],
      env: {},
      cwd: WORK_DIR,
      repoRoot: REPO_ROOT
    })

    expect(localOnly.bind).toBe('127.0.0.1')
    expect(localOnly.port).toBe(7625)
    expect(localOnly.allowPublic).toBe(false)
    expect(localOnly.directUrl).toBe('http://127.0.0.1:7625/')
    expect(localOnly.orcadArgs).not.toContain('--allow-public')
    expect(localOnly.childEnv.MMP_ALLOW_PUBLIC).toBe('0')

    const localBehindProxy = resolveServeConfig({
      argv: ['--local'],
      env: { MMP_PUBLIC_URL: 'https://mmp.example.com/' },
      cwd: WORK_DIR,
      repoRoot: REPO_ROOT
    })

    expect(localBehindProxy.bind).toBe('127.0.0.1')
    expect(localBehindProxy.publicUrl).toBe('https://mmp.example.com')
    expect(localBehindProxy.allowPublic).toBe(true)
    expect(localBehindProxy.orcadArgs).toContain('--allow-public')
    expect(localBehindProxy.childEnv.MMP_PUBLIC_URL).toBe('https://mmp.example.com')
    expect(localBehindProxy.childEnv.MMP_ALLOW_PUBLIC).toBe('1')
  })

  it('lets CLI flags override environment variables and supports inline = syntax', () => {
    const config = resolveServeConfig({
      argv: [
        '--bind=10.0.0.8',
        '--port=8443',
        '--data-dir=/srv/mmp-data',
        '--public-url=https://workbench.example.org/app/',
        '--server-name=Prod MMP',
        '--no-allow-public'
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

    expect(config.bind).toBe('10.0.0.8')
    expect(config.port).toBe(8443)
    expect(config.dataDir).toBe(resolve('/srv/mmp-data'))
    expect(config.publicUrl).toBe('https://workbench.example.org/app')
    expect(config.serverName).toBe('Prod MMP')
    expect(config.allowPublic).toBe(false)
    expect(config.devAutoAuth).toBe(false)
    expect(config.directUrl).toBe('http://10.0.0.8:8443/')
    expect(config.orcadArgs).not.toContain('--allow-public')
    expect(config.childEnv.MMP_ADMIN_USER).toBe('ops')
    expect(config.childEnv.MMP_ADMIN_PASSWORD).toBe('secret-password')
    expect(config.childEnv.MMP_DEV_AUTO_AUTH).toBeUndefined()
    expect(config.childEnv.MMP_PUBLIC_URL).toBe('https://workbench.example.org/app')
  })

  it('enables devAutoAuth on loopback --local launches', () => {
    const localDev = resolveServeConfig({
      argv: ['--local', '--dev-auto-auth'],
      env: {},
      cwd: WORK_DIR,
      repoRoot: REPO_ROOT
    })

    expect(localDev.bind).toBe('127.0.0.1')
    expect(localDev.devAutoAuth).toBe(true)
    expect(localDev.childEnv.MMP_DEV_AUTO_AUTH).toBe('1')
  })

  it('lets MMP_ALLOW_PUBLIC env override default allowPublic derivation in both directions', () => {
    const forcedOff = resolveServeConfig({
      argv: [],
      env: { MMP_BIND: '0.0.0.0', MMP_ALLOW_PUBLIC: '0' },
      cwd: WORK_DIR,
      repoRoot: REPO_ROOT
    })
    expect(forcedOff.allowPublic).toBe(false)
    expect(forcedOff.orcadArgs).not.toContain('--allow-public')

    const forcedOn = resolveServeConfig({
      argv: ['--local'],
      env: { MMP_ALLOW_PUBLIC: '1' },
      cwd: WORK_DIR,
      repoRoot: REPO_ROOT
    })
    expect(forcedOn.allowPublic).toBe(true)
    expect(forcedOn.orcadArgs).toContain('--allow-public')
  })

  it('falls back cleanly on empty optional env strings without leaking stale values', () => {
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

    expect(config.port).toBe(DEFAULT_MMP_PORT)
    expect(config.bind).toBe(DEFAULT_MMP_BIND)
    expect(config.publicUrl).toBeUndefined()
    expect(config.hasAdminPassword).toBe(false)
    expect(config.devAutoAuth).toBe(false)
    expect(config.allowPublic).toBe(true)
    expect(config.childEnv.MMP_PUBLIC_URL).toBeUndefined()
    expect(config.childEnv.MMP_ADMIN_PASSWORD).toBeUndefined()
    expect(config.childEnv.MMP_DEV_AUTO_AUTH).toBeUndefined()
  })

  it('returns help flag on --help without requiring valid env', () => {
    expect(resolveServeConfig({ argv: ['--help'], env: { MMP_PORT: 'not-a-port' } })).toEqual({
      help: true
    })
    expect(resolveServeConfig({ argv: ['-h'], env: {} })).toEqual({ help: true })
  })

  it('rejects invalid ports, hostnames, URLs, and unknown CLI flags', () => {
    expect(() => resolveServeConfig({ argv: ['--port', '70000'], env: {} })).toThrow(/0-65535/)
    expect(() => resolveServeConfig({ argv: ['--port', 'abc'], env: {} })).toThrow(/0-65535/)
    expect(() => resolveServeConfig({ argv: ['--bind', 'example.com'], env: {} })).toThrow(
      /literal IP/
    )
    expect(() =>
      resolveServeConfig({ argv: [], env: { MMP_PUBLIC_URL: 'ftp://mmp.example.com' } })
    ).toThrow(/http:\/\/ or https:\/\//)
    expect(() => resolveServeConfig({ argv: ['--unknown-flag'], env: {} })).toThrow(
      /Unknown argument/
    )
    expect(() => resolveServeConfig({ argv: ['--bind='], env: {} })).toThrow(/expects a value/)
  })

  it('omits admin password in startup banner while showing URLs and server metadata', () => {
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
    expect(banner).toMatch(/Team MMP/)
    expect(banner).toMatch(/http:\/\/127\.0\.0\.1:7630\//)
    expect(banner).toMatch(/https:\/\/mmp\.example\.com\//)
    expect(banner).not.toContain('super-secret-password')
  })

  it('detects missing and present build outputs in validateBuildArtifacts', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'mmp-serve-artifacts-'))
    try {
      const orcadEntry = join(sandbox, 'out', 'orcad', 'orcad.js')
      const webClientIndex = join(sandbox, 'out', 'web', 'web-index.html')

      const nonePresent = validateBuildArtifacts({ orcadEntry, webClientIndex })
      expect(nonePresent.ok).toBe(false)
      expect(nonePresent.missing).toHaveLength(2)
      expect(nonePresent.buildCommand).toMatch(/build:orcad/)
      expect(nonePresent.buildCommand).toMatch(/build:web/)

      mkdirSync(join(sandbox, 'out', 'orcad'), { recursive: true })
      writeFileSync(orcadEntry, '// stub\n')
      const onlyOrcad = validateBuildArtifacts({ orcadEntry, webClientIndex })
      expect(onlyOrcad.ok).toBe(false)
      expect(onlyOrcad.missing).toEqual([webClientIndex])
      expect(onlyOrcad.buildCommand).toBe('pnpm run build:web')

      mkdirSync(join(sandbox, 'out', 'web'), { recursive: true })
      writeFileSync(webClientIndex, '<!doctype html>\n')
      const allPresent = validateBuildArtifacts({ orcadEntry, webClientIndex })
      expect(allPresent.ok).toBe(true)
      expect(allPresent.missing).toEqual([])
    } finally {
      rmSync(sandbox, { recursive: true, force: true })
    }
  })
})
