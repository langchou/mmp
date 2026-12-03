import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import path from 'node:path'
import { deriveServerFirstWsEndpoint } from '../server-auth-request'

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

export function resolveWorkerAgentScriptPath(env: NodeJS.ProcessEnv = process.env): string | null {
  const candidates = [
    env.MMP_WORKER_AGENT_PATH,
    path.resolve(process.cwd(), 'deploy/server-first/worker/mmp-worker.mjs'),
    path.resolve(__dirname, '../../../deploy/server-first/worker/mmp-worker.mjs'),
    path.resolve(__dirname, '../../../../deploy/server-first/worker/mmp-worker.mjs'),
    '/app/deploy/server-first/worker/mmp-worker.mjs'
  ].filter((value): value is string => Boolean(value))

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate
    }
  }
  return null
}

export function loadWorkerBundleArtifact(
  env: NodeJS.ProcessEnv = process.env
): WorkerBundleArtifact | null {
  const filePath = resolveWorkerAgentScriptPath(env)
  if (!filePath) {
    return null
  }
  const source = readFileSync(filePath, 'utf8')
  const sha256 = createHash('sha256').update(source, 'utf8').digest('hex')
  const versionMatch = source.match(/const WORKER_AGENT_VERSION = ['"]([^'"]+)['"]/)
  const jobsPath = path.join(path.dirname(filePath), WORKER_JOBS_FILENAME)
  const jobsSource = existsSync(jobsPath) ? readFileSync(jobsPath, 'utf8') : null
  const jobsSha256 = jobsSource
    ? createHash('sha256').update(jobsSource, 'utf8').digest('hex')
    : null
  return {
    version: versionMatch?.[1] ?? '0.1.0',
    sha256,
    sizeBytes: Buffer.byteLength(source, 'utf8'),
    source,
    filePath,
    jobsSha256,
    jobsSource
  }
}

export function buildWorkerJoinCommands(options: {
  masterOrigin: string
  joinToken: string
  labels?: readonly string[]
  dockerImage?: string
}): {
  curlCommand: string
  dockerCommand: string
  masterOrigin: string
} {
  const origin = options.masterOrigin.replace(/\/+$/, '')
  const labelsFlag =
    options.labels && options.labels.length > 0 ? ` --labels ${options.labels.join(',')}` : ''
  const labelsEnv =
    options.labels && options.labels.length > 0
      ? ` \\\n  -e MMP_WORKER_LABELS="${options.labels.join(',')}"`
      : ''
  const dockerImage =
    options.dockerImage?.trim() || process.env.MMP_WORKER_IMAGE || DEFAULT_WORKER_DOCKER_IMAGE

  const curlCommand = `curl -fsSL ${shellQuote(`${origin}/join.sh`)} | sh -s -- --master ${shellQuote(origin)} --token ${shellQuote(options.joinToken)}${labelsFlag}`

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
    '    --foreground) FOREGROUND=1; shift 1 ;;',
    '    *) shift 1 ;;',
    '  esac',
    'done',
    '',
    'if [ -z "$MASTER_URL" ] || [ -z "$JOIN_TOKEN" ]; then',
    `  echo "Usage: curl -fsSL ${safeDefaultOrigin}/join.sh | sh -s -- --master <URL> --token <TOKEN> [--labels gpu,mac] [--name my-node]" >&2`,
    '  exit 1',
    'fi',
    '',
    'if ! command -v node >/dev/null 2>&1; then',
    '  echo "[mmp-worker] Node.js 22+ is required. Please install Node.js and retry." >&2',
    '  exit 1',
    'fi',
    '',
    'NODE_MAJOR="$(node -p \'process.versions.node.split(".")[0]\' 2>/dev/null || echo 0)"',
    'if [ "$NODE_MAJOR" -lt 22 ]; then',
    '  echo "[mmp-worker] Node.js 22+ is required (found $(node -v))." >&2',
    '  exit 1',
    'fi',
    '',
    'mkdir -p "$DATA_DIR"',
    `AGENT_PATH="$DATA_DIR/${WORKER_AGENT_FILENAME}"`,
    `JOBS_PATH="$DATA_DIR/${WORKER_JOBS_FILENAME}"`,
    'LOG_PATH="$DATA_DIR/worker.log"',
    'PID_PATH="$DATA_DIR/worker.pid"',
    'RUNNER_PATH="$DATA_DIR/run-worker.sh"',
    '',
    'echo "[mmp-worker] Downloading probe agent from $MASTER_URL..."',
    'curl -fsSL "$MASTER_URL/api/cluster/worker-agent.mjs" -o "$AGENT_PATH.tmp"',
    'curl -fsSL "$MASTER_URL/api/cluster/worker-jobs.mjs" -o "$JOBS_PATH.tmp"',
    'mv "$JOBS_PATH.tmp" "$JOBS_PATH"',
    'mv "$AGENT_PATH.tmp" "$AGENT_PATH"',
    'chmod +x "$AGENT_PATH"',
    '',
    'cat > "$RUNNER_PATH" <<\'EOF\'',
    '#!/usr/bin/env sh',
    'set -eu',
    'AGENT_PATH="$1"',
    'DATA_DIR="$2"',
    'shift 2',
    'while true; do',
    '  node "$AGENT_PATH" --data-dir "$DATA_DIR" "$@"',
    '  CODE=$?',
    '  if [ "$CODE" -eq 75 ]; then',
    '    echo "[mmp-worker] Self-update complete; restarting probe..."',
    '    sleep 1',
    '    continue',
    '  fi',
    '  exit "$CODE"',
    'done',
    'EOF',
    'chmod +x "$RUNNER_PATH"',
    '',
    'set -- "$AGENT_PATH" "$DATA_DIR" --master "$MASTER_URL" --token "$JOIN_TOKEN"',
    'if [ -n "$NODE_NAME" ]; then set -- "$@" --name "$NODE_NAME"; fi',
    'if [ -n "$LABELS" ]; then set -- "$@" --labels "$LABELS"; fi',
    '',
    'if [ "$FOREGROUND" -eq 1 ]; then',
    '  exec "$RUNNER_PATH" "$@"',
    'fi',
    '',
    'if [ -f "$PID_PATH" ]; then',
    '  OLD_PID="$(cat "$PID_PATH" 2>/dev/null || true)"',
    '  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then',
    '    kill "$OLD_PID" 2>/dev/null || true',
    '    sleep 1',
    '  fi',
    'fi',
    '',
    'nohup "$RUNNER_PATH" "$@" >"$LOG_PATH" 2>&1 </dev/null &',
    'NEW_PID=$!',
    'echo "$NEW_PID" > "$PID_PATH"',
    'echo "[mmp-worker] Started in background (pid=$NEW_PID). Logs: $LOG_PATH"'
  ]
  return `${lines.join('\n')}\n`
}

function shellQuote(value: string): string {
  if (/^[a-zA-Z0-9._/:@=-]+$/.test(value)) {
    return value
  }
  return `'${value.replace(/'/g, `'\\''`)}'`
}
