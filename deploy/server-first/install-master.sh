#!/usr/bin/env bash
# One-line MMP Master installer / updater for Linux servers (Docker-based).
# Example (build from GitHub):
#   curl -fsSL https://raw.githubusercontent.com/langchou/mmp/main/deploy/server-first/install-master.sh \
#     | bash -s -- --repo https://github.com/langchou/mmp.git --public-url http://1.2.3.4:7620
# Example (pre-built image):
#   curl -fsSL https://raw.githubusercontent.com/langchou/mmp/main/deploy/server-first/install-master.sh \
#     | bash -s -- --image ghcr.io/langchou/mmp-server:latest --public-url http://1.2.3.4:7620
set -euo pipefail

IMAGE="mmp-server:latest"
REPO_URL=""
REPO_REF="main"
PORT="7620"
HOST_BIND="0.0.0.0"
PUBLIC_URL=""
SERVER_NAME="MMP Master"
ADMIN_USER="admin"
ADMIN_PASSWORD=""
CONTAINER_NAME="mmp-master"
VOLUME_NAME="mmp_master_data"
CONFIG_DIR="/opt/mmp-master"
CORDON_MASTER="0"

reject_newlines() {
  local label="$1"
  local value="$2"
  if [[ "$value" == *$'\n'* || "$value" == *$'\r'* ]]; then
    echo "[mmp-master] Invalid ${label}: newline characters are not allowed." >&2
    exit 1
  fi
}

json_escape_fallback() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//$'\t'/\\t}"
  s="${s//$'\r'/\\r}"
  s="${s//$'\n'/\\n}"
  printf '"%s"' "$s"
}

build_auth_json_payload() {
  local user="$1"
  local pass="$2"
  if command -v jq >/dev/null 2>&1; then
    _JSON_USER="$user" _JSON_PASS="$pass" jq -nc '{username: env._JSON_USER, password: env._JSON_PASS}'
  elif command -v node >/dev/null 2>&1; then
    _JSON_USER="$user" _JSON_PASS="$pass" node -e \
      'process.stdout.write(JSON.stringify({username:process.env._JSON_USER,password:process.env._JSON_PASS}))'
  elif command -v python3 >/dev/null 2>&1; then
    _JSON_USER="$user" _JSON_PASS="$pass" python3 -c \
      'import json,os,sys; sys.stdout.write(json.dumps({"username":os.environ["_JSON_USER"],"password":os.environ["_JSON_PASS"]}))'
  else
    printf '{"username":%s,"password":%s}' \
      "$(json_escape_fallback "$user")" \
      "$(json_escape_fallback "$pass")"
  fi
}

build_join_token_json_payload() {
  local label="$1"
  local ttl_seconds="$2"
  if command -v jq >/dev/null 2>&1; then
    _JSON_LABEL="$label" _JSON_TTL="$ttl_seconds" jq -nc \
      '{label: env._JSON_LABEL, ttlSeconds: (env._JSON_TTL | tonumber), singleUse: false}'
  elif command -v node >/dev/null 2>&1; then
    _JSON_LABEL="$label" _JSON_TTL="$ttl_seconds" node -e \
      'process.stdout.write(JSON.stringify({label:process.env._JSON_LABEL,ttlSeconds:Number(process.env._JSON_TTL),singleUse:false}))'
  elif command -v python3 >/dev/null 2>&1; then
    _JSON_LABEL="$label" _JSON_TTL="$ttl_seconds" python3 -c \
      'import json,os,sys; sys.stdout.write(json.dumps({"label":os.environ["_JSON_LABEL"],"ttlSeconds":int(os.environ["_JSON_TTL"]),"singleUse":False}))'
  else
    printf '{"label":%s,"ttlSeconds":%s,"singleUse":false}' \
      "$(json_escape_fallback "$label")" \
      "$ttl_seconds"
  fi
}

json_extract_field() {
  local field="$1"
  if command -v jq >/dev/null 2>&1; then
    case "$field" in
      initialized) jq -r 'if .initialized == true then "true" else "false" end' 2>/dev/null || true ;;
      curlCommand) jq -r '.commands.curlCommand // .curlCommand // empty' 2>/dev/null || true ;;
    esac
  elif command -v node >/dev/null 2>&1; then
    _JSON_FIELD="$field" node -e '
      const fs = require("node:fs");
      try {
        const d = JSON.parse(fs.readFileSync(0, "utf8"));
        const f = process.env._JSON_FIELD;
        if (f === "initialized") process.stdout.write(d.initialized === true ? "true" : "false");
        else if (f === "curlCommand") process.stdout.write(String(d?.commands?.curlCommand ?? d?.curlCommand ?? ""));
      } catch {}
    '
  elif command -v python3 >/dev/null 2>&1; then
    _JSON_FIELD="$field" python3 -c '
import json, os, sys
try:
    d = json.load(sys.stdin)
    f = os.environ["_JSON_FIELD"]
    if f == "initialized":
        sys.stdout.write("true" if d.get("initialized") is True else "false")
    elif f == "curlCommand":
        val = (d.get("commands") or {}).get("curlCommand") or d.get("curlCommand") or ""
        sys.stdout.write(str(val))
except Exception:
    pass
'
  else
    local raw
    raw="$(cat)"
    case "$field" in
      initialized)
        if printf '%s' "$raw" | grep -q '"initialized"[[:space:]]*:[[:space:]]*true'; then
          printf 'true'
        else
          printf 'false'
        fi
        ;;
      curlCommand)
        printf '%s' "$raw" | sed -n 's/.*"curlCommand":"\([^"]*\)".*/\1/p'
        ;;
    esac
  fi
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --image) IMAGE="$2"; shift 2 ;;
    --repo) REPO_URL="$2"; shift 2 ;;
    --ref) REPO_REF="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --bind) HOST_BIND="$2"; shift 2 ;;
    --public-url) PUBLIC_URL="$2"; shift 2 ;;
    --server-name) SERVER_NAME="$2"; shift 2 ;;
    --user) ADMIN_USER="$2"; shift 2 ;;
    --password) ADMIN_PASSWORD="$2"; shift 2 ;;
    --name) CONTAINER_NAME="$2"; shift 2 ;;
    --cordon) CORDON_MASTER="1"; shift 1 ;;
    -h|--help)
      echo "Usage: install-master.sh [--image <ref> | --repo <git-url>] [--port 7620] [--public-url <url>] [--server-name <name>] [--user admin] [--password <pw>] [--cordon]"
      exit 0
      ;;
    *) echo "[mmp-master] Unknown option: $1" >&2; exit 1 ;;
  esac
done

reject_newlines "--server-name" "$SERVER_NAME"
reject_newlines "--user" "$ADMIN_USER"
reject_newlines "--password" "$ADMIN_PASSWORD"
reject_newlines "--public-url" "$PUBLIC_URL"

if ! command -v docker >/dev/null 2>&1; then
  echo "[mmp-master] Docker is required. Install Docker first: curl -fsSL https://get.docker.com | sh" >&2
  exit 1
fi

mkdir -p "$CONFIG_DIR"
ENV_FILE="$CONFIG_DIR/master.env"

PASSWORD_SOURCE="generated"
if [ -n "$ADMIN_PASSWORD" ]; then
  PASSWORD_SOURCE="cli"
elif [ -f "$ENV_FILE" ]; then
  ADMIN_PASSWORD="$(grep -E '^MMP_ADMIN_PASSWORD=' "$ENV_FILE" | head -n 1 | cut -d= -f2- || true)"
  if [ -n "$ADMIN_PASSWORD" ]; then
    PASSWORD_SOURCE="env-file"
  fi
fi
if [ -z "$ADMIN_PASSWORD" ]; then
  ADMIN_PASSWORD="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' | cut -c1-20)"
  PASSWORD_SOURCE="generated"
fi

if [ -z "$PUBLIC_URL" ]; then
  DETECTED_IP="$(curl -fsS --max-time 4 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || echo '127.0.0.1')"
  PUBLIC_URL="http://${DETECTED_IP}:${PORT}"
fi

if [ -n "$REPO_URL" ]; then
  SRC_DIR="$CONFIG_DIR/src"
  if [ -d "$SRC_DIR/.git" ]; then
    git -C "$SRC_DIR" fetch --depth=1 origin "$REPO_REF"
    git -C "$SRC_DIR" checkout -f FETCH_HEAD
  else
    rm -rf "$SRC_DIR"
    git clone --depth=1 --branch "$REPO_REF" "$REPO_URL" "$SRC_DIR"
  fi
  echo "[mmp-master] Building Docker image $IMAGE from $REPO_URL ($REPO_REF)..."
  docker build -f "$SRC_DIR/deploy/server-first/Dockerfile" -t "$IMAGE" "$SRC_DIR"
elif ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "[mmp-master] Pulling Docker image $IMAGE..."
  docker pull "$IMAGE"
fi

umask 077
cat > "$ENV_FILE" <<EOF
MMP_PORT=7620
MMP_BIND=0.0.0.0
MMP_DATA_DIR=/data
MMP_SERVER_NAME=${SERVER_NAME}
MMP_ADMIN_USER=${ADMIN_USER}
MMP_ADMIN_PASSWORD=${ADMIN_PASSWORD}
MMP_PUBLIC_URL=${PUBLIC_URL}
MMP_ALLOW_PUBLIC=1
EOF
chmod 600 "$ENV_FILE"

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow "${PORT}/tcp" >/dev/null 2>&1 || true
fi

docker volume create "$VOLUME_NAME" >/dev/null
docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
docker run -d \
  --name "$CONTAINER_NAME" \
  --restart unless-stopped \
  --env-file "$ENV_FILE" \
  -p "${HOST_BIND}:${PORT}:7620" \
  -v "${VOLUME_NAME}:/data" \
  "$IMAGE" >/dev/null

echo "[mmp-master] Waiting for MMP Master health check on http://127.0.0.1:${PORT}/api/health ..."
HEALTHY="0"
for _ in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    HEALTHY="1"
    break
  fi
  sleep 1
done
if [ "$HEALTHY" != "1" ]; then
  echo "[mmp-master] Master failed to become healthy. Container logs:" >&2
  docker logs --tail 60 "$CONTAINER_NAME" >&2 || true
  exit 1
fi

COOKIE_JAR="$(mktemp "$CONFIG_DIR/.cookie.XXXXXX")"
RESP_TMP="$(mktemp "$CONFIG_DIR/.resp.XXXXXX")"
chmod 600 "$COOKIE_JAR" "$RESP_TMP"
trap 'rm -f "$COOKIE_JAR" "$RESP_TMP"' EXIT

STATUS_JSON="$(curl -fsS "http://127.0.0.1:${PORT}/api/server-auth/status" 2>/dev/null || true)"
AUTH_INITIALIZED="$(printf '%s' "$STATUS_JSON" | json_extract_field initialized)"
AUTH_ENDPOINT="http://127.0.0.1:${PORT}/api/server-auth/login"
if [ "$AUTH_INITIALIZED" != "true" ]; then
  AUTH_ENDPOINT="http://127.0.0.1:${PORT}/api/server-auth/setup"
fi

AUTH_HTTP_CODE="$(
  build_auth_json_payload "$ADMIN_USER" "$ADMIN_PASSWORD" | \
    curl -sS -o "$RESP_TMP" -w '%{http_code}' -c "$COOKIE_JAR" \
      -H 'Content-Type: application/json' \
      --data-binary @- \
      "$AUTH_ENDPOINT" || echo "000"
)"

AUTH_OK="0"
EXISTING_ADMIN_MISMATCH="0"
if [ "$AUTH_HTTP_CODE" = "200" ] || [ "$AUTH_HTTP_CODE" = "201" ]; then
  AUTH_OK="1"
elif [ "$AUTH_HTTP_CODE" = "401" ] && [ "$AUTH_INITIALIZED" = "true" ]; then
  EXISTING_ADMIN_MISMATCH="1"
fi

if [ "$CORDON_MASTER" = "1" ] && [ "$AUTH_OK" = "1" ]; then
  curl -fsS -b "$COOKIE_JAR" -X PATCH -H 'Content-Type: application/json' \
    -d '{"cordoned":true}' "http://127.0.0.1:${PORT}/api/cluster/nodes/master-local" >/dev/null 2>&1 || true
fi

JOIN_CMD=""
if [ "$AUTH_OK" = "1" ]; then
  TOKEN_RESP="$(
    build_join_token_json_payload "initial-worker" "86400" | \
      curl -fsS -b "$COOKIE_JAR" -X POST -H 'Content-Type: application/json' \
        --data-binary @- \
        "http://127.0.0.1:${PORT}/api/cluster/join-tokens" 2>/dev/null || true
  )"
  if [ -n "$TOKEN_RESP" ]; then
    JOIN_CMD="$(printf '%s' "$TOKEN_RESP" | json_extract_field curlCommand)"
  fi
fi

echo ""
echo "============================================================"
echo " MMP Master is live!"
echo "   Web UI:      ${PUBLIC_URL}"
if [ "$EXISTING_ADMIN_MISMATCH" = "1" ]; then
  echo "   Auth state:  Existing admin account already initialized in volume ${VOLUME_NAME} (/data/server-auth.json)"
  echo "   Notice:      MMP_ADMIN_PASSWORD in ${ENV_FILE} (${PASSWORD_SOURCE}) does NOT overwrite an existing admin."
  echo "                Sign in with your previously configured admin credentials, or re-run with"
  echo "                --user <existing-user> --password <existing-password> to mint a worker join command."
  if [ "$CORDON_MASTER" = "1" ]; then
    echo "   Warning:     --cordon was skipped because existing /data admin credentials did not match ${ENV_FILE}."
  fi
elif [ "$AUTH_OK" = "1" ]; then
  echo "   Username:    ${ADMIN_USER}"
  echo "   Password:    ${ADMIN_PASSWORD}"
  echo "   Config file: ${ENV_FILE} (chmod 600)"
else
  echo "   Config file: ${ENV_FILE} (chmod 600)"
  echo "   Warning:     Automatic admin sign-in returned HTTP ${AUTH_HTTP_CODE}; check container logs or sign in via Web UI."
fi
if [ -n "$JOIN_CMD" ]; then
  echo ""
  echo " One-line Worker Join Command (valid 24h):"
  echo "   ${JOIN_CMD}"
fi
echo "============================================================"
