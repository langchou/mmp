# MMP Server — Server-First Deployment Guide

Run **MMP Server** as a self-hosted, browser-accessible **MMP Workbench** on a local machine, LAN workstation, or Linux server. Browser clients sign in once over HTTP(S), receive an authenticated session cookie, and automatically bootstrap a WebSocket connection through `/api/server-auth/bootstrap`.

## 0. One-Line Deployment (Master & Worker)

### One-Line Master Deploy from Your Workstation (SSH + Docker, Zero Registry Required)

Builds the matching Linux image (`amd64` / `arm64`) locally, streams it over SSH, starts `mmp-master`, opens the firewall port, and prints the login credentials + a ready-to-paste Worker join command:

```bash
bash deploy/server-first/deploy-master-ssh.sh root@<MASTER_IP> --server-name "HK Master"
```

### One-Line Master Install Directly on a Linux Server

Build directly from GitHub on the server (or replace `--repo ...` with `--image ghcr.io/langchou/mmp-server:latest`):

```bash
curl -fsSL https://raw.githubusercontent.com/langchou/mmp/main/deploy/server-first/install-master.sh \
  | bash -s -- --repo https://github.com/langchou/mmp.git --public-url http://<MASTER_IP>:7620
```

### One-Line Worker Join (NAT / No Public IP Supported)

Run on any macOS or Linux machine using the command printed by Master (or copied from **MMP Workbench → 集群节点 → 接入节点**):

```bash
curl -fsSL http://<MASTER_IP>:7620/join.sh | sh -s -- --token <MMP_JOIN_TOKEN>
```

## 1. Local Host Launch (Node 24)

### Build artifacts

From the repository root, build the mobile web bundle, server runtime, and web workbench:

```bash
pnpm run build:mobile-web
pnpm run build:orcad
pnpm run build:web
```

### Start MMP Server

Loopback-only local mode (`127.0.0.1:7620`):

```bash
node deploy/server-first/mmp-serve.mjs --local
```

Network / LAN / server mode (`0.0.0.0:7620` with public client access enabled):

```bash
node deploy/server-first/mmp-serve.mjs
```

Open `http://127.0.0.1:7620/` in your browser to create the initial admin account and enter **MMP Workbench**.

### Headless & Development Auth Options

- **Headless admin seeding** (recommended for automated server deploys):
  ```bash
  MMP_ADMIN_USER=admin MMP_ADMIN_PASSWORD="strong-password" \
    node deploy/server-first/mmp-serve.mjs
  ```
- **Local dev auto-auth** (skip login screen on loopback development only):
  ```bash
  node deploy/server-first/mmp-serve.mjs --local --dev-auto-auth
  ```

Run `node deploy/server-first/mmp-serve.mjs --help` to see all CLI options.

## 2. Docker & Docker Compose Deployment

### Configure environment

```bash
cp deploy/server-first/.env.example deploy/server-first/.env
```

Edit `deploy/server-first/.env` to set `MMP_ADMIN_PASSWORD`, `MMP_SERVER_NAME`, and (if behind HTTPS) `MMP_PUBLIC_URL`.

### Start the server container

```bash
docker compose -f deploy/server-first/docker-compose.yml up -d --build
```

Persistent state (admin credentials, sessions, runtime metadata) is stored in the `mmp_data` volume mounted at `/data`.

To expose existing host repositories inside **MMP Workbench**, uncomment the bind mount in `deploy/server-first/docker-compose.yml`:

```yaml
volumes:
  - mmp_data:/data
  - /path/to/your/repos:/workspaces
```

### Automatic HTTPS with Caddy (`proxy` profile)

Point a DNS `A`/`AAAA` record to your server, set `MMP_DOMAIN=mmp.example.com`, `MMP_PUBLIC_URL=https://mmp.example.com`, and `MMP_HOST_BIND=127.0.0.1` in `deploy/server-first/.env`, then start with the `proxy` profile:

```bash
docker compose -f deploy/server-first/docker-compose.yml --profile proxy up -d --build
```

Caddy provisions TLS certificates automatically using `deploy/server-first/Caddyfile.example` and proxies both HTTP APIs and long-lived WebSocket connections to `mmp-server:7620`.

### Optional Mobile NAT-Traversal Relay (`relay` profile)

If you need self-hosted NAT traversal for mobile clients, configure `ORCA_RELAY_ASSIGNMENT_SIGNING_KEY` (at least 32 random characters, e.g. `openssl rand -hex 32`) and the `ORCA_RELAY_*` URLs in `deploy/server-first/.env`, then enable the `relay` profile:

```bash
docker compose -f deploy/server-first/docker-compose.yml --profile relay up -d --build
```

## 3. Reverse Proxy Requirements

When placing **MMP Server** behind Caddy, Nginx, Traefik, or a tunnel:

1. **Enable WebSocket upgrades** (`Upgrade` and `Connection` headers) with disabled response buffering and generous read/write timeouts.
2. **Forward client scheme and host** (`X-Forwarded-Proto` and `X-Forwarded-Host`), and/or set `MMP_PUBLIC_URL=https://mmp.example.com`.
   - `/api/server-auth/bootstrap` uses `MMP_PUBLIC_URL` (or forwarded headers) to emit the correct `wss://` endpoint for browser clients.
   - Secure session cookies are automatically marked `Secure` when requests arrive over HTTPS or with `X-Forwarded-Proto: https`.
3. **Keep `MMP_ALLOW_PUBLIC=1`** (the default whenever `MMP_PUBLIC_URL` is set or binding non-loopback) so browser clients connecting through the proxy are accepted.

## 4. Configuration Reference

| Environment Variable | CLI Flag                               | Default                                                  | Description                                                   |
| -------------------- | -------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| `MMP_PORT`           | `--port <n>`                           | `7620`                                                   | HTTP and WebSocket listen port (`0`-`65535`).                 |
| `MMP_BIND`           | `--bind <ip>` / `--local`              | `0.0.0.0`                                                | Literal IP to bind (`--local` sets `127.0.0.1`).              |
| `MMP_DATA_DIR`       | `--data-dir <dir>`                     | `./.mmp-server-data`                                     | Persistent runtime data directory (`ORCA_USER_DATA`).         |
| `MMP_PUBLIC_URL`     | `--public-url <url>`                   | _(unset)_                                                | External `http(s)://` origin for reverse-proxy WSS bootstrap. |
| `MMP_SERVER_NAME`    | `--server-name <name>`                 | `MMP Server`                                             | Display name shown in **MMP Workbench** and `/api/health`.    |
| `MMP_ADMIN_USER`     | —                                      | `admin`                                                  | Initial administrator username.                               |
| `MMP_ADMIN_PASSWORD` | —                                      | _(unset)_                                                | Optional headless password to auto-initialize admin auth.     |
| `MMP_DEV_AUTO_AUTH`  | `--dev-auto-auth`                      | `0`                                                      | Set to `1` for local passwordless development auto-login.     |
| `MMP_ALLOW_PUBLIC`   | `--allow-public` / `--no-allow-public` | `1` if non-loopback or `MMP_PUBLIC_URL` is set; else `0` | Controls whether `--allow-public` is passed to the runtime.   |

## 5. Health Check

```bash
curl -fsS http://127.0.0.1:7620/api/health
```

Expected response (`200 OK`):

```json
{ "ok": true, "mode": "server-first", "runtimeId": "...", "serverName": "MMP Server" }
```

## 6. Multi-Node Cluster (Probe Workers & Auto-Scheduling)

**MMP Server** acts as the cluster **Master** (with a built-in local worker enabled by default, which can be cordoned anytime from the **Cluster Nodes** page). Any macOS or Linux host can join the cluster behind NAT without SSH or inbound firewall ports.

### Join a Host Machine (One-Line Probe)

Generate a join token in **MMP Workbench → 集群节点 → 接入节点** (or via `POST /api/cluster/join-tokens`), then run on the target machine:

```bash
curl -fsSL https://mmp.example.com/join.sh | sh -s -- \
  --master https://mmp.example.com \
  --token <MMP_JOIN_TOKEN> \
  --labels mac,gpu
```

### Join via Docker (`Dockerfile.worker`)

```bash
docker build -f deploy/server-first/Dockerfile.worker -t mmp-worker:latest .

docker run -d --name mmp-worker --restart always \
  -e MMP_MASTER_URL=https://mmp.example.com \
  -e MMP_JOIN_TOKEN=<MMP_JOIN_TOKEN> \
  -e MMP_WORKER_LABELS="docker,linux" \
  -v mmp-worker-data:/data \
  mmp-worker:latest
```

Once connected, each worker reports OS/CPU/RAM/disk metrics and installed agent CLIs (`claude`, `codex`, `agy`, etc.), accepts remote CLI install/upgrade jobs and SHA-256-verified probe self-updates from Master, and participates in automatic workspace scheduling.
