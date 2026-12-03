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

if ! command -v docker >/dev/null 2>&1; then
  echo "[mmp-master] Docker is required. Install Docker first: curl -fsSL https://get.docker.com | sh" >&2
  exit 1
fi

mkdir -p "$CONFIG_DIR"
ENV_FILE="$CONFIG_DIR/master.env"

if [ -z "$ADMIN_PASSWORD" ] && [ -f "$ENV_FILE" ]; then
  ADMIN_PASSWORD="$(grep -E '^MMP_ADMIN_PASSWORD=' "$ENV_FILE" | head -n 1 | cut -d= -f2- || true)"
fi
if [ -z "$ADMIN_PASSWORD" ]; then
  ADMIN_PASSWORD="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' | cut -c1-20)"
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

LOGIN_JSON="$(curl -fsS -c "$CONFIG_DIR/.cookie.tmp" -H 'Content-Type: application/json' \
  -d "{\"username\":\"${ADMIN_USER}\",\"password\":\"${ADMIN_PASSWORD}\"}" \
  "http://127.0.0.1:${PORT}/api/server-auth/login" || true)"

if [ "$CORDON_MASTER" = "1" ] && [ -f "$CONFIG_DIR/.cookie.tmp" ]; then
  curl -fsS -b "$CONFIG_DIR/.cookie.tmp" -X PATCH -H 'Content-Type: application/json' \
    -d '{"cordoned":true}' "http://127.0.0.1:${PORT}/api/cluster/nodes/master-local" >/dev/null 2>&1 || true
fi

JOIN_CMD=""
if [ -f "$CONFIG_DIR/.cookie.tmp" ]; then
  TOKEN_RESP="$(curl -fsS -b "$CONFIG_DIR/.cookie.tmp" -X POST -H 'Content-Type: application/json' \
    -d '{"label":"initial-worker","ttlSeconds":86400,"singleUse":false}' \
    "http://127.0.0.1:${PORT}/api/cluster/join-tokens" 2>/dev/null || true)"
  rm -f "$CONFIG_DIR/.cookie.tmp"
  if [ -n "$TOKEN_RESP" ]; then
    JOIN_CMD="$(printf '%s' "$TOKEN_RESP" | sed -n 's/.*"curlCommand":"\([^"]*\)".*/\1/p')"
  fi
fi

echo ""
echo "============================================================"
echo " MMP Master is live!"
echo "   Web UI:      ${PUBLIC_URL}"
echo "   Username:    ${ADMIN_USER}"
echo "   Password:    ${ADMIN_PASSWORD}"
echo "   Config file: ${ENV_FILE} (chmod 600)"
if [ -n "$JOIN_CMD" ]; then
  echo ""
  echo " One-line Worker Join Command (valid 24h):"
  echo "   ${JOIN_CMD}"
fi
echo "============================================================"
