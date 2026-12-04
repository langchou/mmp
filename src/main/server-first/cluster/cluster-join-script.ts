import { createHash } from 'node:crypto'
import { access, readFile, stat } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import path from 'node:path'
import { deriveServerFirstWsEndpoint } from '../server-auth-request'
import {
  DEFAULT_WORKER_UNIT_NAME,
  renderPosixServiceRegistrationLines,
  type WorkerServiceMode
} from './cluster-worker-daemon-units'
import {
  renderPosixNodeRuntimeHelperLines,
  renderPosixRunnerScriptLines,
  renderPosixWorkerCtlInstallerLines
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
  serviceMode?: WorkerServiceMode
  bootstrapNode?: 'auto' | 'always' | 'never'
  signingPubkey?: string
}): {
  curlCommand: string
  dockerCommand: string
  masterOrigin: string
} {
  const origin = options.masterOrigin.replace(/\/+$/, '')
  const labelsFlag =
    options.labels && options.labels.length > 0 ? ` --labels ${options.labels.join(',')}` : ''
  const modeFlag = options.mode && options.mode !== 'auto' ? ` --mode ${options.mode}` : ''
  const serviceFlag =
    options.serviceMode && options.serviceMode !== 'auto' ? ` --service ${options.serviceMode}` : ''
  const bootstrapFlag =
    options.bootstrapNode && options.bootstrapNode !== 'auto'
      ? ` --bootstrap-node ${options.bootstrapNode}`
      : ''
  const signingFlag = options.signingPubkey?.trim()
    ? ` --signing-pubkey ${shellQuote(options.signingPubkey.trim())}`
    : ''
  const labelsEnv =
    options.labels && options.labels.length > 0
      ? ` \\\n  -e MMP_WORKER_LABELS="${options.labels.join(',')}"`
      : ''
  const signingEnv = options.signingPubkey?.trim()
    ? ` \\\n  -e MMP_WORKER_SIGNING_PUBKEY=${shellQuote(options.signingPubkey.trim())}`
    : ''
  const dockerImage =
    options.dockerImage?.trim() || process.env.MMP_WORKER_IMAGE || DEFAULT_WORKER_DOCKER_IMAGE

  const curlCommand = `curl -fsSL ${shellQuote(`${origin}/join.sh`)} | sh -s -- --master ${shellQuote(origin)} --token ${shellQuote(options.joinToken)}${labelsFlag}${modeFlag}${serviceFlag}${bootstrapFlag}${signingFlag}`

  const dockerCommand = [
    'docker run -d --name mmp-worker --restart always \\',
    `  -e MMP_MASTER_URL=${shellQuote(origin)} \\`,
    `  -e MMP_JOIN_TOKEN=${shellQuote(options.joinToken)}${labelsEnv}${signingEnv} \\`,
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
    `MASTER_URL="${safeDefaultOrigin}"; JOIN_TOKEN=""; NODE_NAME=""; LABELS=""`,
    'WORKER_MODE="auto"; BOOTSTRAP_NODE="auto"; SERVICE_MODE="auto"',
    'SIGNING_PUBKEY="${MMP_WORKER_SIGNING_PUBKEY:-}"; NODE_MIRROR="${MMP_NODE_DIST_MIRROR:-}"',
    'ORCAD_ENTRY="${MMP_WORKER_ORCAD_ENTRY:-}"; DATA_DIR_EXPLICIT="${MMP_WORKER_DATA_DIR:-}"',
    'FOREGROUND=0; ACTION="install"; PURGE=0; LOG_LINES="80"',
    'while [ "$#" -gt 0 ]; do',
    '  case "$1" in',
    '    --master) MASTER_URL="$2"; shift 2 ;;',
    '    --token) JOIN_TOKEN="$2"; shift 2 ;;',
    '    --name) NODE_NAME="$2"; shift 2 ;;',
    '    --labels) LABELS="$2"; shift 2 ;;',
    '    --data-dir) DATA_DIR_EXPLICIT="$2"; shift 2 ;;',
    '    --mode) WORKER_MODE="$2"; shift 2 ;;',
    '    --bootstrap-node) BOOTSTRAP_NODE="$2"; shift 2 ;;',
    '    --node-mirror) NODE_MIRROR="$2"; shift 2 ;;',
    '    --orcad-entry) ORCAD_ENTRY="$2"; shift 2 ;;',
    '    --service) SERVICE_MODE="$2"; shift 2 ;;',
    '    --signing-pubkey) SIGNING_PUBKEY="$2"; shift 2 ;;',
    '    --foreground) FOREGROUND=1; shift 1 ;;',
    '    --status) ACTION="status"; shift 1 ;;',
    '    --restart) ACTION="restart"; shift 1 ;;',
    '    --stop) ACTION="stop"; shift 1 ;;',
    '    --logs) ACTION="logs"; shift 1 ;;',
    '    --lines) LOG_LINES="$2"; shift 2 ;;',
    '    --uninstall) ACTION="uninstall"; shift 1 ;;',
    '    --purge) PURGE=1; shift 1 ;;',
    '    *) shift 1 ;;',
    '  esac',
    'done',
    '',
    'if [ "$ACTION" = "install" ] && [ "$PURGE" -eq 1 ] && [ -z "$JOIN_TOKEN" ]; then ACTION="uninstall"; fi',
    'case "$WORKER_MODE" in auto|full|probe-only) ;; *) echo "[mmp-worker] Invalid --mode $WORKER_MODE (expected auto|full|probe-only)." >&2; exit 1 ;; esac',
    'case "$SERVICE_MODE" in auto|system|user|none) ;; *) echo "[mmp-worker] Invalid --service $SERVICE_MODE (expected auto|system|user|none)." >&2; exit 1 ;; esac',
    'case "$BOOTSTRAP_NODE" in auto|always|never) ;; *) echo "[mmp-worker] Invalid --bootstrap-node $BOOTSTRAP_NODE (expected auto|always|never)." >&2; exit 1 ;; esac',
    '',
    ...renderPosixNodeRuntimeHelperLines(),
    '',
    ...renderPosixServiceRegistrationLines(),
    '',
    'IS_ROOT=0; if [ "$(id -u)" -eq 0 ]; then IS_ROOT=1; fi',
    'if [ "$IS_ROOT" -eq 1 ] && [ ! -f "$HOME/.mmp-worker/worker-config.json" ]; then DEFAULT_DATA_DIR="/var/lib/mmp-worker"; else DEFAULT_DATA_DIR="$HOME/.mmp-worker"; fi',
    'DEFAULT_DATA_DIR="$(normalize_dir_path "$DEFAULT_DATA_DIR")"',
    'DATA_DIR="$(normalize_dir_path "${DATA_DIR_EXPLICIT:-$DEFAULT_DATA_DIR}")"',
    'CTL_PATH="$DATA_DIR/mmp-workerctl"',
    '',
    'if [ "$ACTION" != "install" ]; then',
    '  if [ -x "$CTL_PATH" ]; then',
    '    if [ "$ACTION" = "uninstall" ] && [ "$PURGE" -eq 1 ]; then exec "$CTL_PATH" uninstall --purge; fi',
    '    if [ "$ACTION" = "logs" ]; then exec "$CTL_PATH" logs -n "$LOG_LINES"; fi',
    '    exec "$CTL_PATH" "$ACTION"',
    '  fi',
    '  if [ "$ACTION" = "status" ]; then echo "[mmp-worker] Worker is not installed in $DATA_DIR."; exit 0; fi',
    '  if [ "$ACTION" = "uninstall" ]; then',
    '    if [ "$PURGE" -eq 1 ] && [ -d "$DATA_DIR" ]; then',
    '      case "$DATA_DIR" in ""|"/"|"$HOME"|"/var"|"/var/lib"|"/tmp"|"/etc"|"/usr"|"/opt") echo "[mmp-worker] Refusing to purge unsafe directory: $DATA_DIR" >&2; exit 1 ;; esac',
    '      rm -rf "$DATA_DIR"',
    '    fi',
    '    echo "[mmp-worker] Nothing installed in $DATA_DIR."; exit 0',
    '  fi',
    '  echo "[mmp-worker] Worker is not installed in $DATA_DIR ($CTL_PATH not found)." >&2; exit 1',
    'fi',
    '',
    'MASTER_URL="${MASTER_URL%/}"',
    'if [ -z "$MASTER_URL" ] || [ -z "$JOIN_TOKEN" ]; then',
    `  echo "Usage: curl -fsSL ${safeDefaultOrigin}/join.sh | sh -s -- --master <URL> --token <TOKEN> [--service auto|system|user|none] [--mode auto|full|probe-only] [--signing-pubkey <base64>] [--labels gpu,mac] [--name my-node]" >&2`,
    '  echo "Management: --status | --restart | --stop | --logs | --uninstall [--purge]" >&2',
    '  exit 1',
    'fi',
    '',
    'mkdir -p "$DATA_DIR"',
    'NODE_BIN="$(resolve_worker_node)"',
    'UNIT_NAME="$(compute_worker_unit_name "$DATA_DIR" "$DEFAULT_DATA_DIR")"',
    'echo "[mmp-worker] Using Node.js $("$NODE_BIN" -v) at $NODE_BIN (mode=$WORKER_MODE, unit=$UNIT_NAME)"',
    '',
    `AGENT_PATH="$DATA_DIR/${WORKER_AGENT_FILENAME}"`,
    `JOBS_PATH="$DATA_DIR/${WORKER_JOBS_FILENAME}"`,
    'MANIFEST_TMP="$DATA_DIR/worker-manifest.json.tmp.$$"',
    'LOG_PATH="$DATA_DIR/worker.log"',
    'RUNNER_PATH="$DATA_DIR/run-worker.sh"',
    '',
    'echo "[mmp-worker] Downloading and verifying probe agent from $MASTER_URL..."',
    'curl -fsSL "$MASTER_URL/api/cluster/worker-manifest" -o "$MANIFEST_TMP"',
    'EXPECTED_AGENT_SHA="$("$NODE_BIN" -e \'const m=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"));if(!/^[0-9a-f]{64}$/i.test(m.sha256||""))process.exit(1);process.stdout.write(m.sha256.toLowerCase())\' "$MANIFEST_TMP")"',
    'EXPECTED_JOBS_SHA="$("$NODE_BIN" -e \'const m=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"));if(!/^[0-9a-f]{64}$/i.test(m.jobsSha256||""))process.exit(1);process.stdout.write(m.jobsSha256.toLowerCase())\' "$MANIFEST_TMP")"',
    'rm -f "$MANIFEST_TMP"',
    'umask 077',
    'curl -fsSL "$MASTER_URL/api/cluster/worker-agent.mjs" -o "$AGENT_PATH.tmp"',
    'curl -fsSL "$MASTER_URL/api/cluster/worker-jobs.mjs" -o "$JOBS_PATH.tmp"',
    'umask 022',
    'if ! verify_sha256 "$AGENT_PATH.tmp" "$EXPECTED_AGENT_SHA" || ! verify_sha256 "$JOBS_PATH.tmp" "$EXPECTED_JOBS_SHA"; then',
    '  rm -f "$AGENT_PATH.tmp" "$JOBS_PATH.tmp"; exit 1',
    'fi',
    'chmod 644 "$JOBS_PATH.tmp"; chmod 755 "$AGENT_PATH.tmp"',
    'mv "$JOBS_PATH.tmp" "$JOBS_PATH"; mv "$AGENT_PATH.tmp" "$AGENT_PATH"',
    '',
    'echo "[mmp-worker] Enrolling worker with $MASTER_URL..."',
    'set -- --enroll --data-dir "$DATA_DIR" --master "$MASTER_URL" --mode "$WORKER_MODE"',
    'if [ -n "$NODE_NAME" ]; then set -- "$@" --name "$NODE_NAME"; fi',
    'if [ -n "$LABELS" ]; then set -- "$@" --labels "$LABELS"; fi',
    'if [ -n "$SIGNING_PUBKEY" ]; then set -- "$@" --signing-pubkey "$SIGNING_PUBKEY"; fi',
    'MMP_JOIN_TOKEN="$JOIN_TOKEN" "$NODE_BIN" "$JOBS_PATH" "$@"',
    '',
    ...renderPosixRunnerScriptLines(),
    ...renderPosixWorkerCtlInstallerLines(),
    'write_workerctl',
    'CTL_LINK=""',
    `if [ "$UNIT_NAME" = "${DEFAULT_WORKER_UNIT_NAME}" ]; then`,
    '  if [ "$IS_ROOT" -eq 1 ] && [ -w /usr/local/bin ]; then ln -sf "$CTL_PATH" /usr/local/bin/mmp-workerctl && CTL_LINK="/usr/local/bin/mmp-workerctl"',
    '  elif [ "$IS_ROOT" -eq 0 ] && mkdir -p "$HOME/.local/bin" 2>/dev/null && [ -w "$HOME/.local/bin" ]; then ln -sf "$CTL_PATH" "$HOME/.local/bin/mmp-workerctl" && CTL_LINK="$HOME/.local/bin/mmp-workerctl"; fi',
    'fi',
    'if [ "$FOREGROUND" -eq 1 ]; then SERVICE_MODE="none"; fi',
    'resolve_service_backend',
    'write_service_env',
    '',
    'set -- "$NODE_BIN" "$AGENT_PATH" "$DATA_DIR" --mode "$WORKER_MODE"',
    'if [ -n "$ORCAD_ENTRY" ]; then set -- "$@" --orcad-entry "$ORCAD_ENTRY"; fi',
    'if [ "$FOREGROUND" -eq 1 ]; then exec "$RUNNER_PATH" "$@"; fi',
    'install_worker_service',
    'echo "[mmp-worker] Management CLI: $CTL_PATH (status|restart|stop|logs|uninstall [--purge])"'
  ]
  return `${lines.join('\n')}\n`
}

function shellQuote(value: string): string {
  if (/^[a-zA-Z0-9._/:@=-]+$/.test(value)) {
    return value
  }
  return `'${value.replace(/'/g, `'\\''`)}'`
}
