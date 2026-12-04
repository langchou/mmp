import { createHash } from 'node:crypto'
import { access, readFile, stat } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import path from 'node:path'
import { deriveServerFirstWsEndpoint } from '../server-auth-request'
import {
  renderPosixNodeRuntimeHelperLines,
  renderPosixRunnerScriptLines
} from './cluster-worker-service-script'

export const WORKER_AGENT_FILENAME = 'mmp-worker.mjs'
export const WORKER_JOBS_FILENAME = 'mmp-worker-jobs.mjs'
const DEFAULT_WORKER_DOCKER_IMAGE = 'mmp-worker:latest'

export type WorkerBundleArtifact = {
  version: string
  sha256: string
  sizeBytes: number
  source: string
  filePath: string
  jobsSha256: string | null
  jobsSource: string | null
}

type CachedWorkerBundle = {
  cacheKey: string
  artifact: WorkerBundleArtifact
}

let cachedWorkerBundle: CachedWorkerBundle | null = null

export function deriveServerFirstHttpOrigin(
  request: IncomingMessage,
  publicUrl: string | null
): string {
  const wsEndpoint = deriveServerFirstWsEndpoint(request, publicUrl)
  if (wsEndpoint) {
    return wsEndpoint.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:').replace(/\/+$/, '')
  }
  const hostHeader = Array.isArray(request.headers.host)
    ? request.headers.host[0]
    : request.headers.host
  return `http://${hostHeader?.trim() || '127.0.0.1:7620'}`
}

export async function resolveWorkerAgentScriptPath(
  env: NodeJS.ProcessEnv = process.env
): Promise<string | null> {
  const candidates = [
    env.MMP_WORKER_AGENT_PATH,
    path.resolve(process.cwd(), 'deploy/server-first/worker/mmp-worker.mjs'),
    path.resolve(__dirname, '../../../deploy/server-first/worker/mmp-worker.mjs'),
    path.resolve(__dirname, '../../../../deploy/server-first/worker/mmp-worker.mjs'),
    '/app/deploy/server-first/worker/mmp-worker.mjs'
  ].filter((value): value is string => Boolean(value))

  for (const candidate of candidates) {
    const exists = await access(candidate).then(
      () => true,
      () => false
    )
    if (exists) {
      return candidate
    }
  }
  return null
}

export async function loadWorkerBundleArtifact(
  env: NodeJS.ProcessEnv = process.env
): Promise<WorkerBundleArtifact | null> {
  const filePath = await resolveWorkerAgentScriptPath(env)
  if (!filePath) {
    return null
  }
  const jobsPath = path.join(path.dirname(filePath), WORKER_JOBS_FILENAME)
  const [agentStat, jobsStat] = await Promise.all([
    stat(filePath).catch(() => null),
    stat(jobsPath).catch(() => null)
  ])
  if (!agentStat) {
    return null
  }
  const cacheKey = `${filePath}:${agentStat.mtimeMs}:${agentStat.size}|${jobsStat ? `${jobsStat.mtimeMs}:${jobsStat.size}` : 'none'}`
  if (cachedWorkerBundle && cachedWorkerBundle.cacheKey === cacheKey) {
    return cachedWorkerBundle.artifact
  }

  const [source, jobsSource] = await Promise.all([
    readFile(filePath, 'utf8'),
    jobsStat ? readFile(jobsPath, 'utf8').catch(() => null) : Promise.resolve(null)
  ])
  const sha256 = createHash('sha256').update(source, 'utf8').digest('hex')
  const versionMatch = source.match(/const WORKER_AGENT_VERSION = ['"]([^'"]+)['"]/)
  const jobsSha256 = jobsSource
    ? createHash('sha256').update(jobsSource, 'utf8').digest('hex')
    : null
  const artifact: WorkerBundleArtifact = {
    version: versionMatch?.[1] ?? '0.1.0',
    sha256,
    sizeBytes: Buffer.byteLength(source, 'utf8'),
    source,
    filePath,
    jobsSha256,
    jobsSource
  }
  cachedWorkerBundle = { cacheKey, artifact }
  return artifact
}

export function buildWorkerJoinCommands(options: {
  masterOrigin: string
  joinToken: string
  labels?: readonly string[]
  dockerImage?: string
  mode?: 'auto' | 'full' | 'probe-only'
}): {
  curlCommand: string
  dockerCommand: string
  masterOrigin: string
} {
  const origin = options.masterOrigin.replace(/\/+$/, '')
  const labelsFlag =
    options.labels && options.labels.length > 0 ? ` --labels ${options.labels.join(',')}` : ''
  const modeFlag = options.mode && options.mode !== 'auto' ? ` --mode ${options.mode}` : ''
  const labelsEnv =
    options.labels && options.labels.length > 0
      ? ` \\\n  -e MMP_WORKER_LABELS="${options.labels.join(',')}"`
      : ''
  const dockerImage =
    options.dockerImage?.trim() || process.env.MMP_WORKER_IMAGE || DEFAULT_WORKER_DOCKER_IMAGE

  const curlCommand = `curl -fsSL ${shellQuote(`${origin}/join.sh`)} | sh -s -- --master ${shellQuote(origin)} --token ${shellQuote(options.joinToken)}${labelsFlag}${modeFlag}`

  const dockerCommand = [
    'docker run -d --name mmp-worker --restart always \\',
    `  -e MMP_MASTER_URL=${shellQuote(origin)} \\`,
    `  -e MMP_JOIN_TOKEN=${shellQuote(options.joinToken)}${labelsEnv} \\`,
    '  -v mmp-worker-data:/data \\',
    `  ${dockerImage}`
  ].join('\n')

  return {
    curlCommand,
    dockerCommand,
    masterOrigin: origin
  }
}

export function renderPosixJoinInstallerScript(defaultMasterOrigin: string): string {
  const safeDefaultOrigin = defaultMasterOrigin.replace(/['"\n\r]/g, '')
  const lines = [
    '#!/usr/bin/env sh',
    'set -eu',
    '',
    `MASTER_URL="${safeDefaultOrigin}"`,
    'JOIN_TOKEN=""',
    'NODE_NAME=""',
    'LABELS=""',
    'WORKER_MODE="auto"',
    'BOOTSTRAP_NODE="auto"',
    'SERVICE_MODE="none"',
    'NODE_MIRROR="${MMP_NODE_DIST_MIRROR:-}"',
    'ORCAD_ENTRY="${MMP_WORKER_ORCAD_ENTRY:-}"',
    'DATA_DIR="${MMP_WORKER_DATA_DIR:-$HOME/.mmp-worker}"',
    'FOREGROUND=0',
    '',
    'while [ "$#" -gt 0 ]; do',
    '  case "$1" in',
    '    --master) MASTER_URL="$2"; shift 2 ;;',
    '    --token) JOIN_TOKEN="$2"; shift 2 ;;',
    '    --name) NODE_NAME="$2"; shift 2 ;;',
    '    --labels) LABELS="$2"; shift 2 ;;',
    '    --data-dir) DATA_DIR="$2"; shift 2 ;;',
    '    --mode) WORKER_MODE="$2"; shift 2 ;;',
    '    --bootstrap-node) BOOTSTRAP_NODE="$2"; shift 2 ;;',
    '    --node-mirror) NODE_MIRROR="$2"; shift 2 ;;',
    '    --orcad-entry) ORCAD_ENTRY="$2"; shift 2 ;;',
    '    --service) SERVICE_MODE="$2"; shift 2 ;;',
    '    --foreground) FOREGROUND=1; shift 1 ;;',
    '    *) shift 1 ;;',
    '  esac',
    'done',
    '',
    'case "$WORKER_MODE" in',
    '  auto|full|probe-only) ;;',
    '  *) echo "[mmp-worker] Invalid --mode $WORKER_MODE (expected auto|full|probe-only)." >&2; exit 1 ;;',
    'esac',
    '',
    'MASTER_URL="${MASTER_URL%/}"',
    'if [ -z "$MASTER_URL" ] || [ -z "$JOIN_TOKEN" ]; then',
    `  echo "Usage: curl -fsSL ${safeDefaultOrigin}/join.sh | sh -s -- --master <URL> --token <TOKEN> [--mode auto|full|probe-only] [--labels gpu,mac] [--name my-node]" >&2`,
    '  exit 1',
    'fi',
    '',
    ...renderPosixNodeRuntimeHelperLines(),
    '',
    'mkdir -p "$DATA_DIR"',
    'NODE_BIN="$(resolve_worker_node)"',
    'echo "[mmp-worker] Using Node.js $("$NODE_BIN" -v) at $NODE_BIN (mode=$WORKER_MODE)"',
    '',
    `AGENT_PATH="$DATA_DIR/${WORKER_AGENT_FILENAME}"`,
    `JOBS_PATH="$DATA_DIR/${WORKER_JOBS_FILENAME}"`,
    'MANIFEST_TMP="$DATA_DIR/worker-manifest.json.tmp.$$"',
    'LOG_PATH="$DATA_DIR/worker.log"',
    'PID_PATH="$DATA_DIR/worker.pid"',
    'RUNNER_PATH="$DATA_DIR/run-worker.sh"',
    '',
    'echo "[mmp-worker] Downloading and verifying probe agent from $MASTER_URL..."',
    'curl -fsSL "$MASTER_URL/api/cluster/worker-manifest" -o "$MANIFEST_TMP"',
    'EXPECTED_AGENT_SHA="$("$NODE_BIN" -e \'const m=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"));if(!/^[0-9a-f]{64}$/i.test(m.sha256||""))process.exit(1);process.stdout.write(m.sha256.toLowerCase())\' "$MANIFEST_TMP")"',
    'EXPECTED_JOBS_SHA="$("$NODE_BIN" -e \'const m=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"));if(!/^[0-9a-f]{64}$/i.test(m.jobsSha256||""))process.exit(1);process.stdout.write(m.jobsSha256.toLowerCase())\' "$MANIFEST_TMP")"',
    'rm -f "$MANIFEST_TMP"',
    'curl -fsSL "$MASTER_URL/api/cluster/worker-agent.mjs" -o "$AGENT_PATH.tmp"',
    'curl -fsSL "$MASTER_URL/api/cluster/worker-jobs.mjs" -o "$JOBS_PATH.tmp"',
    'if ! verify_sha256 "$AGENT_PATH.tmp" "$EXPECTED_AGENT_SHA" || ! verify_sha256 "$JOBS_PATH.tmp" "$EXPECTED_JOBS_SHA"; then',
    '  rm -f "$AGENT_PATH.tmp" "$JOBS_PATH.tmp"',
    '  exit 1',
    'fi',
    'chmod 644 "$JOBS_PATH.tmp"',
    'chmod 755 "$AGENT_PATH.tmp"',
    'mv "$JOBS_PATH.tmp" "$JOBS_PATH"',
    'mv "$AGENT_PATH.tmp" "$AGENT_PATH"',
    '',
    'echo "[mmp-worker] Enrolling worker with $MASTER_URL..."',
    'set -- --enroll --data-dir "$DATA_DIR" --master "$MASTER_URL" --mode "$WORKER_MODE"',
    'if [ -n "$NODE_NAME" ]; then set -- "$@" --name "$NODE_NAME"; fi',
    'if [ -n "$LABELS" ]; then set -- "$@" --labels "$LABELS"; fi',
    'MMP_JOIN_TOKEN="$JOIN_TOKEN" "$NODE_BIN" "$JOBS_PATH" "$@"',
    '',
    ...renderPosixRunnerScriptLines(),
    '',
    'set -- "$NODE_BIN" "$AGENT_PATH" "$DATA_DIR" --mode "$WORKER_MODE"',
    'if [ -n "$ORCAD_ENTRY" ]; then set -- "$@" --orcad-entry "$ORCAD_ENTRY"; fi',
    '',
    'if [ "$FOREGROUND" -eq 1 ]; then',
    '  exec "$RUNNER_PATH" "$@"',
    'fi',
    '',
    'if [ -f "$PID_PATH" ]; then',
    '  OLD_PID="$(cat "$PID_PATH" 2>/dev/null || true)"',
    '  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then',
    '    kill -TERM "$OLD_PID" 2>/dev/null || true',
    '    _wait=0',
    '    while kill -0 "$OLD_PID" 2>/dev/null && [ "$_wait" -lt 5 ]; do',
    '      sleep 1',
    '      _wait=$((_wait + 1))',
    '    done',
    '  fi',
    'fi',
    '',
    'nohup "$RUNNER_PATH" "$@" >"$LOG_PATH" 2>&1 </dev/null &',
    'NEW_PID=$!',
    'echo "$NEW_PID" > "$PID_PATH"',
    'echo "[mmp-worker] Started in background (pid=$NEW_PID, service=$SERVICE_MODE). Logs: $LOG_PATH"'
  ]
  return `${lines.join('\n')}\n`
}

function shellQuote(value: string): string {
  if (/^[a-zA-Z0-9._/:@=-]+$/.test(value)) {
    return value
  }
  return `'${value.replace(/'/g, `'\\''`)}'`
}
