#!/usr/bin/env bash
# One-line local-to-remote SSH deployer for MMP Master.
# Builds the matching Linux Docker image locally, streams it over SSH, and starts mmp-master.
# Example:
#   bash deploy/server-first/deploy-master-ssh.sh root@<MASTER_IP>
set -euo pipefail

if [ "$#" -lt 1 ] || [ "$1" = "-h" ] || [ "$1" = "--help" ]; then
  echo "Usage: bash deploy/server-first/deploy-master-ssh.sh <user@host> [--port 7620] [--public-url <url>] [--server-name <name>] [--user admin] [--password <pw>] [--cordon] [--ssh-port 22]"
  exit 0
fi

TARGET="$1"
shift

PORT="7620"
SSH_PORT="22"
PUBLIC_URL=""
SERVER_NAME="MMP Master"
ADMIN_USER="admin"
ADMIN_PASSWORD=""
CORDON_FLAG=""
IMAGE_TAG="mmp-server:latest"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --ssh-port) SSH_PORT="$2"; shift 2 ;;
    --public-url) PUBLIC_URL="$2"; shift 2 ;;
    --server-name) SERVER_NAME="$2"; shift 2 ;;
    --user) ADMIN_USER="$2"; shift 2 ;;
    --password) ADMIN_PASSWORD="$2"; shift 2 ;;
    --cordon) CORDON_FLAG="--cordon"; shift 1 ;;
    *) echo "[deploy-master] Unknown option: $1" >&2; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
REMOTE_HOST="${TARGET#*@}"
if [ -z "$PUBLIC_URL" ]; then
  PUBLIC_URL="http://${REMOTE_HOST}:${PORT}"
fi

echo "[deploy-master] 1/4 Probing remote arch on ${TARGET}..."
REMOTE_ARCH="$(ssh -p "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 "$TARGET" 'uname -m')"
case "$REMOTE_ARCH" in
  x86_64|amd64) DOCKER_PLATFORM="linux/amd64" ;;
  aarch64|arm64) DOCKER_PLATFORM="linux/arm64" ;;
  *) echo "[deploy-master] Unsupported remote arch: $REMOTE_ARCH" >&2; exit 1 ;;
esac
echo "[deploy-master] Remote arch: ${REMOTE_ARCH} -> building ${IMAGE_TAG} (${DOCKER_PLATFORM})..."

echo "[deploy-master] 2/4 Building Linux Docker image locally..."
docker buildx build \
  --platform "$DOCKER_PLATFORM" \
  --load \
  -f "$REPO_ROOT/deploy/server-first/Dockerfile" \
  -t "$IMAGE_TAG" \
  "$REPO_ROOT"

echo "[deploy-master] 3/4 Streaming compressed image to ${TARGET}..."
docker save "$IMAGE_TAG" | gzip -1 | ssh -p "$SSH_PORT" -o BatchMode=yes "$TARGET" 'gunzip | docker load'

echo "[deploy-master] 4/4 Launching MMP Master on ${TARGET}..."
INSTALL_ARGS=(
  --image "$IMAGE_TAG"
  --port "$PORT"
  --public-url "$PUBLIC_URL"
  --server-name "$SERVER_NAME"
  --user "$ADMIN_USER"
)
if [ -n "$ADMIN_PASSWORD" ]; then
  INSTALL_ARGS+=(--password "$ADMIN_PASSWORD")
fi
if [ -n "$CORDON_FLAG" ]; then
  INSTALL_ARGS+=(--cordon)
fi

ssh -p "$SSH_PORT" -o BatchMode=yes "$TARGET" \
  "bash -s -- $(printf '%q ' "${INSTALL_ARGS[@]}")" < "$SCRIPT_DIR/install-master.sh"
