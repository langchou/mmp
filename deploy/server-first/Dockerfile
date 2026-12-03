# Multi-stage Linux build for MMP Server (Server-First MMP Workbench).
# Build from the repository root:
#   docker build -f deploy/server-first/Dockerfile -t mmp-server .

FROM node:24-bookworm AS builder

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    CI=true

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    build-essential \
    ca-certificates \
    curl \
    git \
    python3 \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable

WORKDIR /build

# Install root workspace dependencies first for build layer caching.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY config/pnpmfile.cjs ./config/pnpmfile.cjs
COPY config/patches ./config/patches
COPY src/packages/process-host/package.json ./src/packages/process-host/package.json
COPY native/windows-notifications/package.json ./native/windows-notifications/package.json
COPY native/windows-registry/package.json ./native/windows-registry/package.json
COPY native/windows-security/package.json ./native/windows-security/package.json

# Skip desktop Electron postinstall rebuilds; build:orcad compiles native server addons for Linux Node 24.
RUN pnpm install --frozen-lockfile --ignore-scripts \
  && pnpm rebuild esbuild @parcel/watcher

COPY . .

RUN pnpm run build:packages \
  && ([ -f out/mobile-web/index.html ] || (pnpm -C mobile install --frozen-lockfile && pnpm run build:mobile-web)) \
  && pnpm run build:orcad \
  && ([ -f out/web/web-index.html ] || pnpm run build:web)

FROM node:24-bookworm-slim AS runtime

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    git \
    openssh-client \
    python3 \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /app/deploy/server-first/worker /data /workspaces \
  && chown -R node:node /app /data /workspaces

WORKDIR /app

COPY --from=builder --chown=node:node /build/out/orcad /app/out/orcad
COPY --from=builder --chown=node:node /build/out/web /app/out/web
COPY --from=builder --chown=node:node /build/out/runtimes /app/out/runtimes
COPY --from=builder --chown=node:node /build/deploy/server-first/mmp-serve.mjs /app/deploy/server-first/mmp-serve.mjs
COPY --from=builder --chown=node:node /build/deploy/server-first/mmp-serve-config.mjs /app/deploy/server-first/mmp-serve-config.mjs
COPY --from=builder --chown=node:node /build/deploy/server-first/worker /app/deploy/server-first/worker
COPY --from=builder --chown=node:node /build/LICENSE /app/LICENSE

ENV NODE_ENV=production \
    ORCA_BACKGROUND_LAUNCH=1 \
    MMP_SERVER_FIRST=1 \
    MMP_BIND=0.0.0.0 \
    MMP_PORT=7620 \
    MMP_DATA_DIR=/data \
    MMP_SERVER_NAME="MMP Server"

VOLUME ["/data"]

USER node

EXPOSE 7620

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:7620/api/health >/dev/null || exit 1

CMD ["node", "deploy/server-first/mmp-serve.mjs"]
