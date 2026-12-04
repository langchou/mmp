import { createHash } from 'node:crypto'

export const DEFAULT_WORKER_UNIT_NAME = 'mmp-worker'
export const WORKER_LAUNCHD_LABEL_PREFIX = 'dev.mmp.worker'

export type WorkerServiceMode = 'auto' | 'system' | 'user' | 'none'
export type WorkerServiceScope = 'system' | 'user'

export type WorkerServiceUnitSpec = {
  unitName: string
  nodeBin: string
  agentPath: string
  dataDir: string
  workerMode: 'auto' | 'full' | 'probe-only'
  orcadEntry?: string
  pathEnv: string
  scope: WorkerServiceScope
}

export function normalizePosixDirPath(dirPath: string): string {
  const trimmed = dirPath.trim()
  return trimmed === '' || trimmed === '/' ? trimmed : trimmed.replace(/\/+$/, '')
}

export function computeWorkerUnitName(dataDir: string, defaultDataDir: string): string {
  const normalizedDir = normalizePosixDirPath(dataDir)
  const normalizedDefault = normalizePosixDirPath(defaultDataDir)
  if (!normalizedDir || normalizedDir === normalizedDefault) {
    return DEFAULT_WORKER_UNIT_NAME
  }
  const suffix = createHash('sha256').update(normalizedDir, 'utf8').digest('hex').slice(0, 8)
  return `${DEFAULT_WORKER_UNIT_NAME}-${suffix}`
}

export function formatWorkerLaunchdLabel(unitName: string): string {
  return `${WORKER_LAUNCHD_LABEL_PREFIX}.${unitName}`
}

export function quoteSystemdArg(value: string): string {
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')
  return `"${escaped}"`
}

export function escapePlistXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildWorkerProgramArgs(spec: WorkerServiceUnitSpec): string[] {
  const args = [spec.nodeBin, spec.agentPath, '--data-dir', spec.dataDir, '--mode', spec.workerMode]
  if (spec.orcadEntry) {
    args.push('--orcad-entry', spec.orcadEntry)
  }
  return args
}

export function renderSystemdUnitFile(spec: WorkerServiceUnitSpec): string {
  const execStart = buildWorkerProgramArgs(spec).map(quoteSystemdArg).join(' ')
  const wantedBy = spec.scope === 'system' ? 'multi-user.target' : 'default.target'
  const safeWorkDir = spec.dataDir.replace(/%/g, '%%')
  return [
    '[Unit]',
    `Description=MMP Cluster Worker (${spec.unitName})`,
    'After=network-online.target',
    'Wants=network-online.target',
    'StartLimitIntervalSec=60',
    'StartLimitBurst=10',
    '',
    '[Service]',
    'Type=simple',
    `WorkingDirectory=${safeWorkDir}`,
    `ExecStart=${execStart}`,
    `Environment=${quoteSystemdArg(`PATH=${spec.pathEnv}`)}`,
    `Environment=${quoteSystemdArg(`MMP_WORKER_DATA_DIR=${spec.dataDir}`)}`,
    'Restart=always',
    'RestartSec=2',
    'SuccessExitStatus=0 75',
    'KillMode=process',
    'TimeoutStopSec=30',
    '',
    '[Install]',
    `WantedBy=${wantedBy}`,
    ''
  ].join('\n')
}

export function renderLaunchdPlistFile(spec: WorkerServiceUnitSpec): string {
  const label = escapePlistXml(formatWorkerLaunchdLabel(spec.unitName))
  const logPath = escapePlistXml(`${normalizePosixDirPath(spec.dataDir)}/worker.log`)
  const dataDir = escapePlistXml(spec.dataDir)
  const pathEnv = escapePlistXml(spec.pathEnv)
  const argsXml = buildWorkerProgramArgs(spec)
    .map((arg) => `    <string>${escapePlistXml(arg)}</string>`)
    .join('\n')
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key><string>${label}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    argsXml,
    '  </array>',
    `  <key>WorkingDirectory</key><string>${dataDir}</string>`,
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    `    <key>PATH</key><string>${pathEnv}</string>`,
    `    <key>MMP_WORKER_DATA_DIR</key><string>${dataDir}</string>`,
    '  </dict>',
    '  <key>RunAtLoad</key><true/>',
    '  <key>KeepAlive</key><true/>',
    '  <key>ThrottleInterval</key><integer>2</integer>',
    '  <key>ExitTimeOut</key><integer>30</integer>',
    `  <key>StandardOutPath</key><string>${logPath}</string>`,
    `  <key>StandardErrorPath</key><string>${logPath}</string>`,
    '</dict>',
    '</plist>',
    ''
  ].join('\n')
}

export function renderPosixServiceRegistrationLines(): string[] {
  return [
    'sha256_str() {',
    '  if command -v sha256sum >/dev/null 2>&1; then printf "%s" "$1" | sha256sum | awk \'{print $1}\'',
    '  elif command -v shasum >/dev/null 2>&1; then printf "%s" "$1" | shasum -a 256 | awk \'{print $1}\'',
    '  elif command -v openssl >/dev/null 2>&1; then printf "%s" "$1" | openssl dgst -sha256 | awk \'{print $NF}\'',
    '  elif [ -n "${NODE_BIN:-}" ] && [ -x "$NODE_BIN" ]; then "$NODE_BIN" -e \'const c=require("node:crypto");process.stdout.write(c.createHash("sha256").update(process.argv[1]).digest("hex"))\' "$1"',
    '  else return 1; fi',
    '}',
    'normalize_dir_path() {',
    '  _p="$1"',
    '  case "$_p" in ""|/) printf "%s" "$_p"; return 0 ;; ./*) _p="$(pwd)/${_p#./}" ;; /*) ;; *) _p="$(pwd)/$_p" ;; esac',
    '  while [ "${_p%/}" != "$_p" ] && [ "$_p" != "/" ]; do _p="${_p%/}"; done',
    '  printf "%s" "$_p"',
    '}',
    'compute_worker_unit_name() {',
    '  _dir="$(normalize_dir_path "$1")"; _def="$(normalize_dir_path "$2")"',
    `  if [ -z "$_dir" ] || [ "$_dir" = "$_def" ]; then printf "%s" "${DEFAULT_WORKER_UNIT_NAME}"; return 0; fi`,
    `  printf "%s-%s" "${DEFAULT_WORKER_UNIT_NAME}" "$(sha256_str "$_dir" | tr "A-Z" "a-z" | cut -c1-8)"`,
    '}',
    'sh_quote() { printf "\'%s\'" "$(printf "%s" "$1" | sed "s/\'/\'\\\\\\\\\'\'/g")"; }',
    'systemd_quote() { printf \'"%s"\' "$(printf "%s" "$1" | sed \'s/\\\\/\\\\\\\\/g; s/"/\\\\"/g; s/%/%%/g\')"; }',
    'xml_escape() { printf "%s" "$1" | sed \'s/&/\\&amp;/g; s/</\\&lt;/g; s/>/\\&gt;/g; s/"/\\&quot;/g\'; }',
    'build_service_path() {',
    '  _out="$(dirname "$1")"',
    '  for _seg in "$HOME/.local/bin" "$HOME/.bun/bin" "$HOME/.cargo/bin" "$HOME/.npm-global/bin" /opt/homebrew/bin /usr/local/bin /usr/bin /bin /usr/sbin /sbin; do',
    '    case ":$_out:" in *":$_seg:"*) ;; *) _out="$_out:$_seg" ;; esac',
    '  done',
    '  printf "%s" "$_out"',
    '}',
    'write_systemd_unit() {',
    '  _unit_path="$1"; _scope="$2"; _svc_path="$(build_service_path "$NODE_BIN")"',
    '  _exec="$(systemd_quote "$NODE_BIN") $(systemd_quote "$AGENT_PATH") --data-dir $(systemd_quote "$DATA_DIR") --mode $(systemd_quote "$WORKER_MODE")"',
    '  if [ -n "$ORCAD_ENTRY" ]; then _exec="$_exec --orcad-entry $(systemd_quote "$ORCAD_ENTRY")"; fi',
    '  _wanted="default.target"; if [ "$_scope" = "system" ]; then _wanted="multi-user.target"; fi',
    '  _wd="$(printf "%s" "$DATA_DIR" | sed \'s/%/%%/g\')"',
    '  mkdir -p "$(dirname "$_unit_path")"',
    '  cat > "$_unit_path" <<EOF',
    '[Unit]',
    'Description=MMP Cluster Worker ($UNIT_NAME)',
    'After=network-online.target',
    'Wants=network-online.target',
    'StartLimitIntervalSec=60',
    'StartLimitBurst=10',
    '',
    '[Service]',
    'Type=simple',
    'WorkingDirectory=$_wd',
    'ExecStart=$_exec',
    'Environment=$(systemd_quote "PATH=$_svc_path")',
    'Environment=$(systemd_quote "MMP_WORKER_DATA_DIR=$DATA_DIR")',
    'Restart=always',
    'RestartSec=2',
    'SuccessExitStatus=0 75',
    'KillMode=process',
    'TimeoutStopSec=30',
    '',
    '[Install]',
    'WantedBy=$_wanted',
    'EOF',
    '  chmod 644 "$_unit_path"',
    '}',
    'write_launchd_plist() {',
    '  _plist_path="$1"; _svc_path="$(build_service_path "$NODE_BIN")"',
    '  mkdir -p "$(dirname "$_plist_path")"',
    '  cat > "$_plist_path" <<EOF',
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key><string>$(xml_escape "$LAUNCHD_LABEL")</string>',
    '  <key>ProgramArguments</key>',
    '  <array>',
    '    <string>$(xml_escape "$NODE_BIN")</string>',
    '    <string>$(xml_escape "$AGENT_PATH")</string>',
    '    <string>--data-dir</string>',
    '    <string>$(xml_escape "$DATA_DIR")</string>',
    '    <string>--mode</string>',
    '    <string>$(xml_escape "$WORKER_MODE")</string>',
    'EOF',
    '  if [ -n "$ORCAD_ENTRY" ]; then',
    '    printf "    <string>--orcad-entry</string>\\n    <string>%s</string>\\n" "$(xml_escape "$ORCAD_ENTRY")" >> "$_plist_path"',
    '  fi',
    '  cat >> "$_plist_path" <<EOF',
    '  </array>',
    '  <key>WorkingDirectory</key><string>$(xml_escape "$DATA_DIR")</string>',
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    '    <key>PATH</key><string>$(xml_escape "$_svc_path")</string>',
    '    <key>MMP_WORKER_DATA_DIR</key><string>$(xml_escape "$DATA_DIR")</string>',
    '  </dict>',
    '  <key>RunAtLoad</key><true/>',
    '  <key>KeepAlive</key><true/>',
    '  <key>ThrottleInterval</key><integer>2</integer>',
    '  <key>ExitTimeOut</key><integer>30</integer>',
    '  <key>StandardOutPath</key><string>$(xml_escape "$LOG_PATH")</string>',
    '  <key>StandardErrorPath</key><string>$(xml_escape "$LOG_PATH")</string>',
    '</dict>',
    '</plist>',
    'EOF',
    '  chmod 644 "$_plist_path"',
    '}',
    'resolve_service_backend() {',
    '  _os="$(uname -s 2>/dev/null || true)"; _uid="$(id -u)"; SERVICE_BACKEND="nohup"; UNIT_PATH=""; LAUNCHD_DOMAIN=""',
    `  LAUNCHD_LABEL="${WORKER_LAUNCHD_LABEL_PREFIX}.$UNIT_NAME"`,
    '  if [ "$SERVICE_MODE" = "none" ]; then return 0; fi',
    '  if [ "$_os" = "Linux" ]; then',
    '    if [ "$SERVICE_MODE" = "system" ]; then',
    '      [ "$_uid" -eq 0 ] || { echo "[mmp-worker] --service system requires root (re-run with sudo)." >&2; return 1; }',
    '      command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ] || { echo "[mmp-worker] systemd is not active on this host." >&2; return 1; }',
    '      SERVICE_BACKEND="systemd-system"; UNIT_PATH="/etc/systemd/system/$UNIT_NAME.service"; return 0',
    '    elif [ "$SERVICE_MODE" = "user" ]; then',
    '      command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1 || { echo "[mmp-worker] systemd --user is unavailable (use --service system or --service none)." >&2; return 1; }',
    '      SERVICE_BACKEND="systemd-user"; UNIT_PATH="$HOME/.config/systemd/user/$UNIT_NAME.service"; return 0',
    '    elif [ "$_uid" -eq 0 ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then',
    '      SERVICE_BACKEND="systemd-system"; UNIT_PATH="/etc/systemd/system/$UNIT_NAME.service"; return 0',
    '    elif [ "$_uid" -ne 0 ] && command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then',
    '      SERVICE_BACKEND="systemd-user"; UNIT_PATH="$HOME/.config/systemd/user/$UNIT_NAME.service"; return 0',
    '    fi',
    '    echo "[mmp-worker] systemd unavailable; falling back to nohup background runner." >&2; return 0',
    '  elif [ "$_os" = "Darwin" ]; then',
    '    if [ "$SERVICE_MODE" = "system" ]; then',
    '      [ "$_uid" -eq 0 ] || { echo "[mmp-worker] --service system requires root (re-run with sudo)." >&2; return 1; }',
    '      SERVICE_BACKEND="launchd-system"; LAUNCHD_DOMAIN="system"; UNIT_PATH="/Library/LaunchDaemons/$LAUNCHD_LABEL.plist"; return 0',
    '    elif [ "$_uid" -eq 0 ] && [ "$SERVICE_MODE" = "auto" ] && command -v launchctl >/dev/null 2>&1; then',
    '      SERVICE_BACKEND="launchd-system"; LAUNCHD_DOMAIN="system"; UNIT_PATH="/Library/LaunchDaemons/$LAUNCHD_LABEL.plist"; return 0',
    '    elif command -v launchctl >/dev/null 2>&1; then',
    '      if launchctl print "gui/$_uid" >/dev/null 2>&1; then LAUNCHD_DOMAIN="gui/$_uid"',
    '      elif launchctl print "user/$_uid" >/dev/null 2>&1; then LAUNCHD_DOMAIN="user/$_uid"; fi',
    '      if [ -n "$LAUNCHD_DOMAIN" ]; then SERVICE_BACKEND="launchd-user"; UNIT_PATH="$HOME/Library/LaunchAgents/$LAUNCHD_LABEL.plist"; return 0; fi',
    '    fi',
    '    if [ "$SERVICE_MODE" = "user" ]; then echo "[mmp-worker] launchd user domain unavailable (try sudo with --service system or --service none)." >&2; return 1; fi',
    '    echo "[mmp-worker] launchd domain unavailable; falling back to nohup background runner." >&2; return 0',
    '  fi',
    '  if [ "$SERVICE_MODE" != "auto" ]; then echo "[mmp-worker] Service registration unsupported on $_os." >&2; return 1; fi',
    '  echo "[mmp-worker] No native service manager on $_os; falling back to nohup background runner." >&2',
    '}',
    'write_service_env() {',
    '  for _k in DATA_DIR SERVICE_BACKEND UNIT_NAME UNIT_PATH LAUNCHD_LABEL LAUNCHD_DOMAIN NODE_BIN WORKER_MODE ORCAD_ENTRY CTL_LINK; do',
    '    eval "_v=\\"\\$$_k\\""',
    '    printf "%s=%s\\n" "$_k" "$(sh_quote "$_v")"',
    '  done > "$DATA_DIR/service.env"',
    '  chmod 644 "$DATA_DIR/service.env"',
    '}',
    'install_worker_service() {',
    '  case "$SERVICE_BACKEND" in',
    '    systemd-system) write_systemd_unit "$UNIT_PATH" system; systemctl daemon-reload; systemctl enable "$UNIT_NAME.service"; systemctl restart "$UNIT_NAME.service"; echo "[mmp-worker] Registered systemd system service $UNIT_NAME.service ($UNIT_PATH)." ;;',
    '    systemd-user)',
    '      write_systemd_unit "$UNIT_PATH" user; systemctl --user daemon-reload; systemctl --user enable "$UNIT_NAME.service"; systemctl --user restart "$UNIT_NAME.service"',
    '      if command -v loginctl >/dev/null 2>&1; then',
    '        loginctl enable-linger "$(id -un)" >/dev/null 2>&1 || true',
    '        _linger="$(loginctl show-user "$(id -u)" --property=Linger --value 2>/dev/null || true)"',
    '        if [ "$_linger" != "yes" ]; then echo "[mmp-worker] Warning: user linger is disabled; worker may stop on logout. Run: sudo loginctl enable-linger $(id -un)" >&2; fi',
    '      else echo "[mmp-worker] Warning: loginctl unavailable; enable user linger so worker survives logout." >&2; fi',
    '      echo "[mmp-worker] Registered systemd user service $UNIT_NAME.service ($UNIT_PATH)." ;;',
    '    launchd-system|launchd-user)',
    '      write_launchd_plist "$UNIT_PATH"; launchctl bootout "$LAUNCHD_DOMAIN/$LAUNCHD_LABEL" >/dev/null 2>&1 || true',
    '      launchctl bootstrap "$LAUNCHD_DOMAIN" "$UNIT_PATH"; launchctl kickstart -k "$LAUNCHD_DOMAIN/$LAUNCHD_LABEL"',
    '      echo "[mmp-worker] Registered launchd service $LAUNCHD_LABEL ($UNIT_PATH)." ;;',
    '    *) "$CTL_PATH" restart ;;',
    '  esac',
    '}'
  ]
}
