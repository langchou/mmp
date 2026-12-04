import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildWorkerJoinCommands, renderPosixJoinInstallerScript } from './cluster-join-script'
import {
  computeWorkerUnitName,
  DEFAULT_WORKER_UNIT_NAME,
  formatWorkerLaunchdLabel,
  renderLaunchdPlistFile,
  renderPosixServiceRegistrationLines,
  renderSystemdUnitFile
} from './cluster-worker-daemon-units'

const execFileAsync = promisify(execFile)
const tempDirs: string[] = []

function makeTempDir(prefix = 'mmp-join-svc-'): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function sha256Hex(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('worker daemon unit rendering & naming invariants', () => {
  it('uses plain mmp-worker for default data dir and 8-hex sha256 suffix for custom --data-dir', () => {
    expect(computeWorkerUnitName('/home/alice/.mmp-worker', '/home/alice/.mmp-worker')).toBe(
      DEFAULT_WORKER_UNIT_NAME
    )
    expect(computeWorkerUnitName('/home/alice/.mmp-worker/', '/home/alice/.mmp-worker')).toBe(
      DEFAULT_WORKER_UNIT_NAME
    )

    const customDir = '/srv/mmp/worker-gpu-02'
    const expectedSuffix = sha256Hex(customDir).slice(0, 8)
    const unitName = computeWorkerUnitName(`${customDir}/`, '/var/lib/mmp-worker')
    expect(unitName).toBe(`mmp-worker-${expectedSuffix}`)
    expect(formatWorkerLaunchdLabel(unitName)).toBe(`dev.mmp.worker.mmp-worker-${expectedSuffix}`)
  })

  it('renders systemd unit and launchd plist with restart/self-update invariants and zero token secrets', () => {
    const unitName = computeWorkerUnitName('/srv/worker a', '/var/lib/mmp-worker')
    const spec = {
      unitName,
      nodeBin: '/srv/worker a/node/bin/node',
      agentPath: '/srv/worker a/mmp-worker.mjs',
      dataDir: '/srv/worker a',
      workerMode: 'auto' as const,
      pathEnv: '/srv/worker a/node/bin:/usr/local/bin:/usr/bin:/bin',
      scope: 'system' as const
    }

    const systemdUnit = renderSystemdUnitFile(spec)
    expect(systemdUnit).toContain('Restart=always')
    expect(systemdUnit).toContain('RestartSec=2')
    expect(systemdUnit).toContain('SuccessExitStatus=0 75')
    expect(systemdUnit).toContain('WantedBy=multi-user.target')
    expect(systemdUnit).toContain('ExecStart="/srv/worker a/node/bin/node"')
    expect(systemdUnit).toContain('"--data-dir" "/srv/worker a"')
    expect(systemdUnit).not.toContain('--token')

    const userUnit = renderSystemdUnitFile({ ...spec, scope: 'user' })
    expect(userUnit).toContain('WantedBy=default.target')

    const plist = renderLaunchdPlistFile({
      ...spec,
      dataDir: '/Users/alice/work & test',
      agentPath: '/Users/alice/work & test/mmp-worker.mjs',
      nodeBin: '/opt/homebrew/bin/node',
      scope: 'user'
    })
    expect(plist).toContain(`<string>dev.mmp.worker.${unitName}</string>`)
    expect(plist).toContain('<key>KeepAlive</key><true/>')
    expect(plist).toContain('<key>RunAtLoad</key><true/>')
    expect(plist).toContain('<string>/Users/alice/work &amp; test/worker.log</string>')
    expect(plist).not.toContain('--token')
  })

  it('includes signing-pubkey and service flags in buildWorkerJoinCommands', () => {
    const cmds = buildWorkerJoinCommands({
      masterOrigin: 'https://master.example.com/',
      joinToken: 'mmp_join_xyz',
      labels: ['linux', 'gpu'],
      mode: 'full',
      serviceMode: 'system',
      bootstrapNode: 'never',
      signingPubkey: 'MCowBQYDK2VwAyEAabc123=='
    })
    expect(cmds.curlCommand).toContain('--service system')
    expect(cmds.curlCommand).toContain('--mode full')
    expect(cmds.curlCommand).toContain('--bootstrap-node never')
    expect(cmds.curlCommand).toContain('--signing-pubkey MCowBQYDK2VwAyEAabc123==')
    expect(cmds.dockerCommand).toContain('MMP_WORKER_SIGNING_PUBKEY=MCowBQYDK2VwAyEAabc123==')
  })
})

describe.skipIf(process.platform === 'win32')(
  'POSIX /join.sh & mmp-workerctl smoke invariants',
  () => {
    it('passes sh -n on rendered /join.sh and matches TS unit naming & unit/plist rendering in real sh', async () => {
      const sandbox = makeTempDir()
      const script = renderPosixJoinInstallerScript('https://master.example.com')
      const joinScriptPath = path.join(sandbox, 'join.sh')
      writeFileSync(joinScriptPath, script, { mode: 0o755 })
      await execFileAsync('/bin/sh', ['-n', joinScriptPath], { timeout: 5_000 })

      expect(script).toContain('SERVICE_MODE="auto"')
      expect(script).toContain('--signing-pubkey')
      expect(script).toContain('SuccessExitStatus=0 75')
      expect(script).toContain('dev.mmp.worker.')
      expect(script).toContain('loginctl enable-linger')

      // Execute embedded POSIX helper functions directly to verify shell-generated unit & plist.
      const customDir = path.join(sandbox, 'custom worker & dir')
      mkdirSync(customDir, { recursive: true })
      const expectedUnit = computeWorkerUnitName(customDir, path.join(sandbox, 'default-home'))
      const systemdOut = path.join(sandbox, 'rendered.service')
      const plistOut = path.join(sandbox, 'rendered.plist')
      const harnessPath = path.join(sandbox, 'render-harness.sh')
      writeFileSync(
        harnessPath,
        [
          '#!/usr/bin/env sh',
          'set -eu',
          ...renderPosixServiceRegistrationLines(),
          `NODE_BIN=${JSON.stringify(process.execPath)}`,
          `DATA_DIR=${JSON.stringify(customDir)}`,
          `AGENT_PATH="$DATA_DIR/mmp-worker.mjs"`,
          `LOG_PATH="$DATA_DIR/worker.log"`,
          'WORKER_MODE="auto"',
          'ORCAD_ENTRY=""',
          `DEFAULT_DATA_DIR=${JSON.stringify(path.join(sandbox, 'default-home'))}`,
          'UNIT_NAME="$(compute_worker_unit_name "$DATA_DIR" "$DEFAULT_DATA_DIR")"',
          'LAUNCHD_LABEL="dev.mmp.worker.$UNIT_NAME"',
          `write_systemd_unit ${JSON.stringify(systemdOut)} user`,
          `write_launchd_plist ${JSON.stringify(plistOut)}`,
          'printf "%s" "$UNIT_NAME"'
        ].join('\n'),
        { mode: 0o755 }
      )

      const { stdout } = await execFileAsync('/bin/sh', [harnessPath], { timeout: 10_000 })
      expect(stdout.trim()).toBe(expectedUnit)

      const unitText = readFileSync(systemdOut, 'utf8')
      expect(unitText).toContain(`Description=MMP Cluster Worker (${expectedUnit})`)
      expect(unitText).toContain('Restart=always')
      expect(unitText).toContain('RestartSec=2')
      expect(unitText).toContain('SuccessExitStatus=0 75')
      expect(unitText).toContain('WantedBy=default.target')
      expect(unitText).not.toContain('--token')

      const plistText = readFileSync(plistOut, 'utf8')
      expect(plistText).toContain(`<string>dev.mmp.worker.${expectedUnit}</string>`)
      expect(plistText).toContain('<key>KeepAlive</key><true/>')
      expect(plistText).toContain('<key>RunAtLoad</key><true/>')
      expect(plistText).toContain('custom worker &amp; dir/worker.log')
      expect(plistText).not.toContain('--token')
      if (process.platform === 'darwin') {
        await execFileAsync('plutil', ['-lint', plistOut], { timeout: 5_000 })
      }
    })

    it('smoke-runs /join.sh --service none with --signing-pubkey and exercises mmp-workerctl lifecycle', async () => {
      const sandbox = makeTempDir()
      const workerDataDir = path.join(sandbox, 'worker-instance-a')
      const enrollRecordPath = path.join(sandbox, 'enroll-record.json')
      const fakePubkey = 'MCowBQYDK2VwAyEAsmokePubKey1234567890=='
      const secretJoinToken = 'mmp_join_super_secret_token'
      const secretWorkerToken = 'mmp_worker_secret_never_print'

      const fakeJobsSource = [
        "import fs from 'node:fs'",
        "import path from 'node:path'",
        'const argv = process.argv.slice(2)',
        'const getFlag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : "" }',
        'const dataDir = path.resolve(getFlag("--data-dir"))',
        `fs.writeFileSync(${JSON.stringify(enrollRecordPath)}, JSON.stringify({ argv, envToken: process.env.MMP_JOIN_TOKEN || "" }))`,
        'fs.mkdirSync(dataDir, { recursive: true })',
        `fs.writeFileSync(path.join(dataDir, "worker-config.json"), JSON.stringify({ masterUrl: getFlag("--master"), workerId: "wk-smoke-01", workerToken: ${JSON.stringify(secretWorkerToken)}, name: "smoke-node", trustedSigningPublicKey: getFlag("--signing-pubkey") || null }), { mode: 0o600 })`,
        'console.log("[fake-jobs] enrolled")'
      ].join('\n')

      const fakeAgentSource = [
        'console.log("[fake-agent] started pid=" + process.pid + " argv=" + JSON.stringify(process.argv.slice(2)))',
        'process.on("SIGTERM", () => { console.log("[fake-agent] sigterm"); process.exit(0) })',
        'setInterval(() => {}, 10_000)'
      ].join('\n')

      const agentSha = sha256Hex(fakeAgentSource)
      const jobsSha = sha256Hex(fakeJobsSource)
      let tamperAgent = false

      const server = createServer((req, res) => {
        const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
        if (pathname === '/api/cluster/worker-manifest') {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ version: '0.4.0', sha256: agentSha, jobsSha256: jobsSha }))
          return
        }
        if (pathname === '/api/cluster/worker-agent.mjs') {
          res.end(tamperAgent ? '// tampered!\n' : fakeAgentSource)
          return
        }
        if (pathname === '/api/cluster/worker-jobs.mjs') {
          res.end(fakeJobsSource)
          return
        }
        res.statusCode = 404
        res.end()
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))

      try {
        const addr = server.address()
        const port = typeof addr === 'object' && addr ? addr.port : 0
        const masterUrl = `http://127.0.0.1:${port}`
        const joinScriptPath = path.join(sandbox, 'join.sh')
        writeFileSync(joinScriptPath, renderPosixJoinInstallerScript(masterUrl), { mode: 0o755 })
        const env = {
          ...process.env,
          PATH: `${path.dirname(process.execPath)}:${process.env.PATH ?? ''}`
        }

        // Tampered download must fail SHA-256 verification before installing.
        tamperAgent = true
        const tamperedDir = path.join(sandbox, 'tampered-worker')
        await expect(
          execFileAsync(
            '/bin/sh',
            [
              joinScriptPath,
              '--master',
              masterUrl,
              '--token',
              secretJoinToken,
              '--service',
              'none',
              '--bootstrap-node',
              'never',
              '--data-dir',
              tamperedDir
            ],
            { env, timeout: 15_000 }
          )
        ).rejects.toThrow()
        expect(existsSync(path.join(tamperedDir, 'mmp-worker.mjs'))).toBe(false)
        tamperAgent = false

        // Valid install with --service none and --signing-pubkey.
        await execFileAsync(
          '/bin/sh',
          [
            joinScriptPath,
            '--master',
            masterUrl,
            '--token',
            secretJoinToken,
            '--signing-pubkey',
            fakePubkey,
            '--service',
            'none',
            '--bootstrap-node',
            'never',
            '--data-dir',
            workerDataDir
          ],
          { env, timeout: 15_000 }
        )

        // Verify --enroll received --signing-pubkey and env token with zero --token in argv.
        const enrollRecord: unknown = JSON.parse(readFileSync(enrollRecordPath, 'utf8'))
        if (
          typeof enrollRecord !== 'object' ||
          enrollRecord === null ||
          !('argv' in enrollRecord) ||
          !Array.isArray(enrollRecord.argv) ||
          !('envToken' in enrollRecord) ||
          typeof enrollRecord.envToken !== 'string'
        ) {
          throw new Error('Unexpected enroll record payload')
        }
        expect(enrollRecord.envToken).toBe(secretJoinToken)
        expect(enrollRecord.argv).toContain('--enroll')
        expect(enrollRecord.argv).toContain('--signing-pubkey')
        expect(enrollRecord.argv).toContain(fakePubkey)
        expect(enrollRecord.argv).not.toContain('--token')
        expect(enrollRecord.argv).not.toContain(secretJoinToken)

        // Generated mmp-workerctl must be 0755, pass sh -n, and service.env must have 8-hex suffix & zero secrets.
        const ctlPath = path.join(workerDataDir, 'mmp-workerctl')
        expect(statSync(ctlPath).mode & 0o777).toBe(0o755)
        await execFileAsync('/bin/sh', ['-n', ctlPath], { timeout: 5_000 })
        const serviceEnv = readFileSync(path.join(workerDataDir, 'service.env'), 'utf8')
        const expectedUnit = computeWorkerUnitName(
          workerDataDir,
          path.join(os.homedir(), '.mmp-worker')
        )
        expect(serviceEnv).toContain(`UNIT_NAME='${expectedUnit}'`)
        expect(serviceEnv).toContain("SERVICE_BACKEND='nohup'")
        expect(serviceEnv).not.toContain(secretJoinToken)
        expect(serviceEnv).not.toContain(secretWorkerToken)

        // Wait for worker log to appear, then test status / logs / stop / restart / uninstall.
        const logPath = path.join(workerDataDir, 'worker.log')
        await vi.waitFor(
          () => {
            expect(readFileSync(logPath, 'utf8')).toContain('[fake-agent] started')
          },
          { timeout: 5_000, interval: 50 }
        )
        expect(readFileSync(logPath, 'utf8')).not.toContain(secretJoinToken)

        const statusRunning = await execFileAsync(ctlPath, ['status'], { env, timeout: 10_000 })
        expect(statusRunning.stdout).toContain('Backend:  nohup')
        expect(statusRunning.stdout).toContain(`Unit:     ${expectedUnit}`)
        expect(statusRunning.stdout).toContain('Worker:   wk-smoke-01')
        expect(statusRunning.stdout).toContain('State:    running')
        expect(statusRunning.stdout).not.toContain(secretWorkerToken)

        const logsOut = await execFileAsync(ctlPath, ['logs', '-n', '20'], { env, timeout: 10_000 })
        expect(logsOut.stdout).toContain('[fake-agent] started')

        await execFileAsync(ctlPath, ['stop'], { env, timeout: 10_000 })
        const statusStopped = await execFileAsync(ctlPath, ['status'], { env, timeout: 10_000 })
        expect(statusStopped.stdout).toContain('State:    stopped')

        // Management flags via /join.sh work without --token.
        await execFileAsync('/bin/sh', [joinScriptPath, '--restart', '--data-dir', workerDataDir], {
          env,
          timeout: 10_000
        })
        const statusViaJoin = await execFileAsync(
          '/bin/sh',
          [joinScriptPath, '--status', '--data-dir', workerDataDir],
          { env, timeout: 10_000 }
        )
        expect(statusViaJoin.stdout).toContain('State:    running')

        // Preserve cluster-repos & cluster-worktrees on standard uninstall; delete on --purge.
        const repoMarker = path.join(workerDataDir, 'cluster-repos', 'demo', 'keep.txt')
        mkdirSync(path.dirname(repoMarker), { recursive: true })
        writeFileSync(repoMarker, 'keep')

        await execFileAsync(ctlPath, ['uninstall'], { env, timeout: 10_000 })
        expect(existsSync(path.join(workerDataDir, 'mmp-worker.mjs'))).toBe(false)
        expect(existsSync(path.join(workerDataDir, 'worker-config.json'))).toBe(false)
        expect(existsSync(ctlPath)).toBe(false)
        expect(existsSync(repoMarker)).toBe(true)

        await execFileAsync(
          '/bin/sh',
          [joinScriptPath, '--uninstall', '--purge', '--data-dir', workerDataDir],
          { env, timeout: 10_000 }
        )
        expect(existsSync(workerDataDir)).toBe(false)
      } finally {
        const pidPath = path.join(workerDataDir, 'worker.pid')
        if (existsSync(pidPath)) {
          const pid = Number(readFileSync(pidPath, 'utf8').trim())
          if (pid > 0) {
            try {
              process.kill(pid, 'SIGTERM')
            } catch {}
          }
        }
        await new Promise<void>((resolve) => server.close(() => resolve()))
      }
    })

    it('hardens install-master.sh JSON escaping and Dockerfile.worker /data/agent persistence', async () => {
      const installScriptPath = path.resolve(process.cwd(), 'deploy/server-first/install-master.sh')
      await execFileAsync('bash', ['-n', installScriptPath], { timeout: 5_000 })

      const installSource = readFileSync(installScriptPath, 'utf8')
      expect(installSource).not.toContain('-d "{\\"username\\":\\"${ADMIN_USER}\\"')
      expect(installSource).toContain('EXISTING_ADMIN_MISMATCH')
      expect(installSource).toContain('build_auth_json_payload')

      // Extract & test build_auth_json_payload with quotes, backslashes, and shell metachars.
      const trickyUser = 'adm"in\\test'
      const trickyPass = 'p$"\\a`s;s'
      const helperExtract = installSource.slice(
        installSource.indexOf('json_escape_fallback()'),
        installSource.indexOf('while [ "$#" -gt 0 ]; do')
      )
      const { stdout: encodedJson } = await execFileAsync(
        'bash',
        ['-c', `${helperExtract}\nbuild_auth_json_payload "$1" "$2"`, '_', trickyUser, trickyPass],
        { timeout: 5_000 }
      )
      expect(JSON.parse(encodedJson)).toEqual({ username: trickyUser, password: trickyPass })

      // Verify Dockerfile.worker seeds /app/worker-seed -> /data/agent and preserves newer self-updates.
      const dockerfilePath = path.resolve(process.cwd(), 'deploy/server-first/Dockerfile.worker')
      const dockerfile = readFileSync(dockerfilePath, 'utf8')
      expect(dockerfile).toContain('/app/worker-seed/mmp-worker.mjs')
      expect(dockerfile).toContain('/app/worker-seed/mmp-worker-jobs.mjs')
      expect(dockerfile).toContain('CMD ["/app/entrypoint.sh"]')

      // Materialize seed-agent.mjs and entrypoint.sh from Dockerfile.worker and exercise version gating.
      const sandbox = makeTempDir('mmp-docker-seed-')
      const seedScriptMatch = dockerfile.match(
        /RUN printf '%s\\n' \\\n([\s\S]*?)  > \/app\/seed-agent\.mjs/
      )
      const entryScriptMatch = dockerfile.match(
        /&& printf '%s\\n' \\\n([\s\S]*?)  > \/app\/entrypoint\.sh/
      )
      expect(seedScriptMatch?.[1]).toBeTruthy()
      expect(entryScriptMatch?.[1]).toBeTruthy()

      const unquotePrintfLines = (block: string): string =>
        block
          .trim()
          .split('\n')
          .map((line) => line.trim().replace(/\\$/, '').trim().replace(/^'|'$/g, ''))
          .join('\n')

      const seedMjs = path.join(sandbox, 'seed-agent.mjs')
      const entrypointSh = path.join(sandbox, 'entrypoint.sh')
      writeFileSync(seedMjs, `${unquotePrintfLines(seedScriptMatch![1])}\n`)
      writeFileSync(entrypointSh, `${unquotePrintfLines(entryScriptMatch![1])}\n`, { mode: 0o755 })
      await execFileAsync('/bin/sh', ['-n', entrypointSh], { timeout: 5_000 })

      const seedDir = path.join(sandbox, 'worker-seed')
      const dataDir = path.join(sandbox, 'data')
      mkdirSync(seedDir, { recursive: true })
      writeFileSync(path.join(seedDir, 'mmp-worker.mjs'), "const WORKER_AGENT_VERSION = '0.4.0'\n")
      writeFileSync(path.join(seedDir, 'mmp-worker-jobs.mjs'), '// jobs 0.4.0\n')

      // 1) First boot copies seed -> /data/agent.
      await execFileAsync(process.execPath, [seedMjs], {
        env: { ...process.env, MMP_WORKER_SEED_DIR: seedDir, MMP_WORKER_DATA_DIR: dataDir },
        timeout: 5_000
      })
      expect(readFileSync(path.join(dataDir, 'agent/mmp-worker.mjs'), 'utf8')).toContain('0.4.0')

      // 2) Self-updated v0.9.0 in /data/agent survives container recreate with v0.4.0 image.
      writeFileSync(
        path.join(dataDir, 'agent/mmp-worker.mjs'),
        "const WORKER_AGENT_VERSION = '0.9.0'\n"
      )
      await execFileAsync(process.execPath, [seedMjs], {
        env: { ...process.env, MMP_WORKER_SEED_DIR: seedDir, MMP_WORKER_DATA_DIR: dataDir },
        timeout: 5_000
      })
      expect(readFileSync(path.join(dataDir, 'agent/mmp-worker.mjs'), 'utf8')).toContain('0.9.0')

      // 3) Newer image v1.0.0 upgrades persisted v0.9.0 cleanly.
      writeFileSync(path.join(seedDir, 'mmp-worker.mjs'), "const WORKER_AGENT_VERSION = '1.0.0'\n")
      await execFileAsync(process.execPath, [seedMjs], {
        env: { ...process.env, MMP_WORKER_SEED_DIR: seedDir, MMP_WORKER_DATA_DIR: dataDir },
        timeout: 5_000
      })
      expect(readFileSync(path.join(dataDir, 'agent/mmp-worker.mjs'), 'utf8')).toContain('1.0.0')
    })
  }
)
