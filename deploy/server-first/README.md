# MMP Server — Server-First Deployment & Operations Guide

Run **MMP Server** as a self-hosted, **unconditionally zero-telemetry** browser-accessible **MMP Workbench** on a local machine, LAN workstation, or Linux server. Browser clients (desktop and `<768px` mobile drawer layouts) sign in once over HTTP(S), receive an `HttpOnly` session cookie, subscribe to real-time cluster SSE updates (`GET /api/cluster/events`), and automatically bootstrap E2EE WebSocket connections to Master and any online full-bridge remote Workers.

> **Unconditional Zero Telemetry**: `TELEMETRY_ENABLED = false` is hardcoded in `src/main/telemetry/client.ts`. MMP never initializes PostHog and never sends external analytics or crash reports.

## 0. One-Line Deployment (Master & Worker)

### One-Line Master Deploy from Your Workstation (SSH + Docker, Zero Registry Required)

Builds the matching Linux image (`amd64` / `arm64`) locally, streams it over SSH, starts `mmp-master`, opens the firewall port, and prints the login credentials + a ready-to-paste Worker join command (pass `--cordon` to isolate Master as control-plane only):

```bash
bash deploy/server-first/deploy-master-ssh.sh root@<MASTER_IP> --server-name "HK Master"
```

### One-Line Master Install Directly on a Linux Server

Build directly from GitHub on the server (or replace `--repo ...` with `--image ghcr.io/langchou/mmp-server:latest`). Credentials are sent safely over `--data-binary @-` with a `0600` temporary cookie jar (zero argv password exposure):

```bash
curl -fsSL https://raw.githubusercontent.com/langchou/mmp/main/deploy/server-first/install-master.sh \
  | bash -s -- --repo https://github.com/langchou/mmp.git --public-url http://<MASTER_IP>:7620
```

### One-Line Worker Join (NAT / No Public IP Supported, Daemonized)

Run on any macOS or Linux host using the command printed by Master (or copied from **MMP Workbench → Cluster Nodes → Join Node**):

```bash
curl -fsSL http://<MASTER_IP>:7620/join.sh | sh -s -- \
  --token <MMP_JOIN_TOKEN> \
  --mode auto \
  --service auto \
  --labels mac,gpu
```

Key `/join.sh` options:

- `--mode auto|full|probe-only`: `auto` (default) prefers `full` bridge mode (spawns loopback `orcad` with pinned Node `v24.22.3` for interactive remote PTY & Agent Chat sessions over `/api/cluster/workers/:id/rpc`); `probe-only` runs only telemetry, 20-CLI provisioning, and Git worktree hydration (Node 22+).
- `--service auto|system|user|none`: `auto` (default) installs and enables a native Linux `systemd` unit (`Restart=always`, `SuccessExitStatus=0 75`, best-effort `loginctl enable-linger`) or macOS `launchd` plist (`KeepAlive`, `RunAtLoad`); `none` uses the `nohup` `run-worker.sh` watchdog. Custom `--data-dir` paths get isolated `mmp-worker-<8hex>` unit names.
- `--bootstrap-node auto|always|never`: controls automatic SHA-256-verified download of pinned Node `v24.22.3` into `$DATA_DIR/node` when the host lacks a suitable runtime.
- `--signing-pubkey <base64>`: pins an explicit Ed25519 release signing public key in `0600` `worker-config.json` (otherwise TOFU-pinned from Master on enrollment).

## 1. Local Host Launch & Smoke Verification (Node 24)

### Build artifacts

From the repository root, build all three Server-First bundles (`mobile-web`, `orcad`, and `web`) with a single convenience script:

```bash
pnpm run build:mmp
```

(Equivalent to `pnpm run build:mobile-web && pnpm run build:orcad && pnpm run build:web`.)

### Start MMP Server

Loopback-only local mode (`127.0.0.1:7620`):

```bash
pnpm run serve:mmp -- --local
# or directly: node deploy/server-first/mmp-serve.mjs --local
```

Network / LAN / server mode (`0.0.0.0:7620` with public client access enabled):

```bash
pnpm run serve:mmp
```

Open `http://127.0.0.1:7620/` in your browser to create the initial admin account and enter **MMP Workbench**.

### Standalone Server-First Smoke Test

Verify an entire local Server-First lifecycle (ephemeral loopback port + temp data dir, `/api/health`, admin login `HttpOnly` cookie, `/api/server-auth/bootstrap`, `/api/cluster/overview`, `/api/cluster/worker-manifest` Ed25519 signature verification, `/api/cluster/events` SSE `snapshot` frame, and clean teardown):

```bash
ORCA_BACKGROUND_LAUNCH=1 pnpm run smoke:mmp-serve
```

### Headless & Development Auth Options

- **Headless admin seeding** (recommended for automated server deploys):
  ```bash
  MMP_ADMIN_USER=admin MMP_ADMIN_PASSWORD="strong-password" \
    pnpm run serve:mmp
  ```
- **Local dev auto-auth** (loopback development only; refused on non-loopback binds):
  ```bash
  pnpm run serve:mmp -- --local --dev-auto-auth
  ```

Run `node deploy/server-first/mmp-serve.mjs --help` to see all CLI options.

## 2. Docker & Docker Compose Deployment

### Configure environment

```bash
cp deploy/server-first/.env.example deploy/server-first/.env
```

Edit `deploy/server-first/.env` to set `MMP_ADMIN_PASSWORD`, `MMP_SERVER_NAME`, `MMP_TRUST_PROXY` (if behind a reverse proxy on a non-loopback address), and `MMP_PUBLIC_URL`.

### Start the server container

```bash
docker compose -f deploy/server-first/docker-compose.yml up -d --build
```

Persistent state (`server-auth.json`, `cluster-state.json`, `cluster-jobs/index.json`, `cluster-jobs/logs/`, `worker-signing-key.json`, and local git caches) is stored in the `mmp_data` volume mounted at `/data`.

To expose existing host repositories inside **MMP Workbench**, uncomment the bind mount in `deploy/server-first/docker-compose.yml`:

```yaml
volumes:
  - mmp_data:/data
  - /path/to/your/repos:/workspaces
```

### Automatic HTTPS with Caddy (`proxy` profile)

Point a DNS `A`/`AAAA` record to your server, set `MMP_DOMAIN=mmp.example.com`, `MMP_PUBLIC_URL=https://mmp.example.com`, `MMP_HOST_BIND=127.0.0.1`, and `MMP_TRUST_PROXY=private` (so Master trusts the Docker Compose bridge IP of Caddy) in `deploy/server-first/.env`, then start with the `proxy` profile:

```bash
docker compose -f deploy/server-first/docker-compose.yml --profile proxy up -d --build
```

Caddy provisions TLS certificates automatically using `deploy/server-first/Caddyfile.example` and proxies HTTP APIs, SSE streams (`GET /api/cluster/events`), and long-lived WebSocket connections to `mmp-server:7620`.

### Optional Mobile NAT-Traversal Relay (`relay` profile)

If you need self-hosted NAT traversal for mobile clients, configure `ORCA_RELAY_ASSIGNMENT_SIGNING_KEY` (at least 32 random characters, e.g. `openssl rand -hex 32`) and the `ORCA_RELAY_*` URLs in `deploy/server-first/.env`, then enable the `relay` profile:

```bash
docker compose -f deploy/server-first/docker-compose.yml --profile relay up -d --build
```

## 3. Reverse Proxy, Security Hardening & Online Password Rotation

### Reverse Proxy & `MMP_TRUST_PROXY`

When placing **MMP Server** behind Caddy, Nginx, Traefik, or a tunnel:

1. **Enable WebSocket upgrades and disable SSE buffering**: forward `Upgrade` / `Connection` headers, disable proxy response buffering for `GET /api/cluster/events` (Master sends `X-Accel-Buffering: no` and 25s `: keepalive` comments), and use generous read/write timeouts.
2. **Configure `MMP_TRUST_PROXY` accurately**:
   - Defaults to `loopback` (`127.0.0.1`, `::1`). Accepts `none`/`0`, `loopback`, `private` (RFC 1918 + loopback + ULA), `all`/`1`, or a comma-separated list of literal IPs/CIDRs (e.g. `127.0.0.1,10.0.0.0/8`).
   - Master **only** honors `X-Forwarded-For`, `X-Forwarded-Proto`, and `X-Forwarded-Host` when the TCP peer matches `MMP_TRUST_PROXY`. Keep `MMP_TRUST_PROXY=none` when exposed directly without a reverse proxy so attackers cannot spoof client IPs or scheme headers.
3. **Set `MMP_PUBLIC_URL=https://mmp.example.com`** and keep `MMP_ALLOW_PUBLIC=1` so `/api/server-auth/bootstrap`, `/join.sh`, and Cookie CSRF origin validation match your external origin.

### Built-In Auth Rate Limiting & Cookie CSRF Protection

- **Per-IP Sliding-Window Rate Limiting**: `/api/server-auth/setup`, `/login`, `/password` (default 10 req/60s, exponential lockout after 5 failures) and `/api/cluster/join` (default 20 req/60s, lockout after 10 failures) return `429 Too Many Requests` + `Retry-After` before running `scrypt`.
- **Cookie CSRF & JSON Content-Type Enforcement**: Cookie-authenticated mutating requests (`POST`/`PUT`/`PATCH`/`DELETE`) reject mismatched `Origin` or `Sec-Fetch-Site: cross-site` with `403 csrf_origin_mismatch`, and JSON endpoints require `Content-Type: application/json` (`415 unsupported_media_type`, `64 KiB` max body).

### Online Admin Password Rotation (`POST /api/server-auth/password`)

Rotate the administrator password online either from **MMP Workbench** (AppRail Account Menu or **Settings → Runtime → Change Admin Password**) or via API:

```bash
curl -fsS -X POST https://mmp.example.com/api/server-auth/password \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <SESSION_TOKEN>' \
  -d '{"currentPassword":"old-password","newPassword":"new-strong-password"}'
```

Master verifies `currentPassword` with async `scrypt`, atomically writes the new hash (`0600`), revokes all other active sessions (`revokedSessions`), and issues a refreshed session token/cookie for the caller.

### Offline Ed25519 Worker Bundle Signing (`sign-worker-bundle.mjs`)

By default, Master auto-generates an Ed25519 signing key at `<MMP_DATA_DIR>/worker-signing-key.json` (`0600`) and signs `/api/cluster/worker-manifest`. For high-security deployments where the release signing private key must stay offline off the Master host, pre-sign the worker bundle before building/deploying Master:

```bash
# Generate an offline Ed25519 keypair (0600) and emit deploy/server-first/worker/mmp-worker.sig.json
node deploy/server-first/sign-worker-bundle.mjs --key-out ./mmp-release-signing.key.json

# Subsequent releases reusing the offline key:
node deploy/server-first/sign-worker-bundle.mjs --key ./mmp-release-signing.key.json
```

Keep `mmp-release-signing.key.json` offline, ship `deploy/server-first/worker/mmp-worker.sig.json` with Master, and pass the printed Base64 public key to Workers via `--signing-pubkey <base64>` (or `MMP_WORKER_SIGNING_PUBKEY`). During `worker-self-update`, Workers verify both the Ed25519 signature against their pinned key and the SHA-256 digests of `mmp-worker.mjs` and `mmp-worker-jobs.mjs`, aborting cleanly without touching disk on any mismatch.

## 4. Configuration Reference

| Environment Variable             | CLI Flag                               | Default                                                  | Description                                                                           |
| -------------------------------- | -------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `MMP_PORT`                       | `--port <n>`                           | `7620`                                                   | HTTP, SSE, and WebSocket listen port (`0`-`65535`).                                   |
| `MMP_BIND`                       | `--bind <ip>` / `--local`              | `0.0.0.0`                                                | Literal IP to bind (`--local` sets `127.0.0.1`).                                      |
| `MMP_DATA_DIR`                   | `--data-dir <dir>`                     | `./.mmp-server-data`                                     | Persistent runtime data directory (`ORCA_USER_DATA`).                                 |
| `MMP_PUBLIC_URL`                 | `--public-url <url>`                   | _(unset)_                                                | External `http(s)://` origin for reverse-proxy WSS bootstrap & CSRF allowlist.        |
| `MMP_TRUST_PROXY`                | —                                      | `loopback`                                               | Trusted proxy peers (`none`, `loopback`, `private`, `all`, or CSV IPs/CIDRs).         |
| `MMP_SERVER_NAME`                | `--server-name <name>`                 | `MMP Server`                                             | Display name shown in **MMP Workbench** and `/api/health`.                            |
| `MMP_ADMIN_USER`                 | —                                      | `admin`                                                  | Initial administrator username.                                                       |
| `MMP_ADMIN_PASSWORD`             | —                                      | _(unset)_                                                | Optional headless password to auto-initialize admin auth.                             |
| `MMP_DEV_AUTO_AUTH`              | `--dev-auto-auth`                      | `0`                                                      | Set to `1` for local loopback passwordless development auto-login.                    |
| `MMP_ALLOW_PUBLIC`               | `--allow-public` / `--no-allow-public` | `1` if non-loopback or `MMP_PUBLIC_URL` is set; else `0` | Controls whether `--allow-public` is passed to the runtime.                           |
| `MMP_WORKER_SIGNING_PRIVATE_KEY` | —                                      | _(unset)_                                                | Optional Ed25519 PKCS#8 private key override for Master manifest signing.             |
| `MMP_AUTH_RATE_LIMIT_MAX`        | —                                      | `10`                                                     | Max auth mutation requests per IP per window (`MMP_AUTH_RATE_LIMIT_WINDOW_MS=60s`).   |
| `MMP_JOIN_RATE_LIMIT_MAX`        | —                                      | `20`                                                     | Max `/api/cluster/join` requests per IP per window (`MMP_JOIN_RATE_LIMIT_WINDOW_MS`). |

## 5. Health Check

```bash
curl -fsS http://127.0.0.1:7620/api/health
```

Expected response (`200 OK`):

```json
{ "ok": true, "mode": "server-first", "runtimeId": "...", "serverName": "MMP Server" }
```

## 6. Multi-Node Cluster (Probe Workers, `mmp-workerctl` & Docker)

**MMP Server** acts as the cluster **Master** (with a built-in local worker enabled by default, which can be cordoned anytime from the **Cluster Nodes** page). Any macOS or Linux host can join the cluster behind NAT without SSH or inbound firewall ports.

### Manage Installed Host Workers (`mmp-workerctl`)

`/join.sh` installs `$DATA_DIR/mmp-workerctl` (and symlinks `mmp-workerctl` into `/usr/local/bin` for root or `~/.local/bin` for non-root default installs):

```bash
mmp-workerctl status               # Backend (systemd/launchd/nohup), unit, Node version, worker ID & state
mmp-workerctl logs -n 100 -f       # Tail journalctl (systemd) or worker.log (launchd/nohup)
mmp-workerctl restart              # Restart the daemon cleanly
mmp-workerctl stop                 # Stop the daemon
mmp-workerctl uninstall            # Unregister service & remove scripts (preserves cluster-repos & worktrees)
mmp-workerctl uninstall --purge    # Unregister service and remove the entire worker data directory
```

You can also invoke management actions directly via `/join.sh` without passing `--token`:

```bash
curl -fsSL https://mmp.example.com/join.sh | sh -s -- --status
curl -fsSL https://mmp.example.com/join.sh | sh -s -- --uninstall
```

### Join via Docker (`Dockerfile.worker`)

`Dockerfile.worker` stores immutable seed copies under `/app/worker-seed/` and copies them into `/data/agent/` on first boot or whenever the image version is newer, preserving `worker-self-update` upgrades across container recreates and supporting `--read-only` rootfs:

```bash
docker build -f deploy/server-first/Dockerfile.worker -t mmp-worker:latest .

docker run -d --name mmp-worker --restart always \
  -e MMP_MASTER_URL=https://mmp.example.com \
  -e MMP_JOIN_TOKEN=<MMP_JOIN_TOKEN> \
  -e MMP_WORKER_LABELS="docker,linux" \
  -e MMP_WORKER_SIGNING_PUBKEY="<OPTIONAL_BASE64_ED25519_PUBKEY>" \
  -v mmp-worker-data:/data \
  mmp-worker:latest
```

Once connected, each worker reports OS/CPU/RAM/disk metrics and 20 installed coding Agent CLIs (`claude`, `codex`, `agy`, etc.), accepts remote CLI install/upgrade jobs and Ed25519+SHA-256 verified self-updates (`exit 75`), persists job logs across Master restarts, participates in non-blocking `async: true` (`202`) workspace scheduling, and (in `full` mode) streams live interactive PTY & Agent sessions directly into **MMP Workbench**.
