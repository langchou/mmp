# MMP

[![License: MIT](https://img.shields.io/badge/license-MIT-08C?style=flat)](./LICENSE)
[![Master: Node 24+](https://img.shields.io/badge/Master-Node%2024%2B-339933?style=flat)](./deploy/server-first/Dockerfile)
[![Worker: Node 22+](https://img.shields.io/badge/Worker-Node%2022%2B%20Zero--Deps-339933?style=flat)](./deploy/server-first/worker/mmp-worker.mjs)
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Linux%20%7C%20Docker-4493F8?style=flat)](./deploy/server-first/README.md)
[![Telemetry: Zero](https://img.shields.io/badge/Telemetry-Zero-10B981?style=flat)](./src/main/telemetry/client.ts)

**自托管、Server-First、无条件零遥测的多主机编码 Agent 协同工作台（Obsidian Glass 多端直连 + K8s 风格非阻塞调度 + 反向隧道远端交互式 PTY/Agent 穿透 + `systemd`/`launchd` 守护与 Ed25519 签名自更新）。**

[架构文档](./docs/ARCHITECTURE.md) · [部署指南](./deploy/server-first/README.md) · [Docker Compose](./deploy/server-first/docker-compose.yml) · [License](./LICENSE)

---

## 系统架构图

```mermaid
flowchart LR
  subgraph clients["多端客户端 (Obsidian Glass Web & Mobile <768px)"]
    browser["桌面浏览器 (MMP Workbench · 多主机运行时池)"]
    mobile["移动端 Web (<768px 响应式抽屉 / 全宽内容)"]
  end

  subgraph master["云端 / 内网 Master 控制面 (Port 7620)"]
    auth["Server-First 认证与边界防护 (异步 scrypt / 429 限流 / CSRF / 在线改密)"]
    cp["集群控制面、实时 SSE (/api/cluster/events) 与异步调度 (202)"]
    gw["反向隧道与全桥接 RPC 网关 (/worker-tunnel & /workers/:id/rpc)"]
    dist["Ed25519 签名分发 (/join.sh + worker-manifest + orcad-bundle)"]
    localNode["内置本地节点 (master-local / 可 Cordon 隔离) + 异步作业持久化"]
    auth --> cp
    cp --> gw
    cp --> dist
    cp --> localNode
  end

  subgraph workers["NAT 内网算力集群 (无需公网 IP / SSH)"]
    wMac["macOS Worker (launchd + mmp-workerctl + full 桥接 PTY/Agent)"]
    wLinux["Linux Worker (systemd + mmp-workerctl + Node v24.22.3 自举)"]
    wDocker["Docker Worker (Dockerfile.worker · /data/agent 持久化自更新)"]
  end

  browser <-->|"HTTP(S) / SSE / E2EE WSS"| auth
  mobile <-->|"HTTP(S) / SSE / E2EE WSS"| auth
  gw <-->|"出站反向 WS 隧道 + FIFO RPC 穿透"| wMac
  gw <-->|"出站反向 WS 隧道 + FIFO RPC 穿透"| wLinux
  gw <-->|"出站反向 WS 隧道"| wDocker
  dist -.->|"一键守护接入与 Ed25519 签名自更新"| wMac
  dist -.->|"一键守护接入与 Ed25519 签名自更新"| wLinux
  dist -.->|"Ed25519 签名自更新 (exit 75)"| wDocker
```

[完整架构、路由表与时序图 → docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)

---

## 核心能力

- **Server-First 认证、在线改密与安全边界加固**：管理员密码采用异步有界 `scrypt` 哈希与 `0600` 原子落盘；内置按 IP 计数的有界 LRU 滑窗限流（`429` + `Retry-After`）、`MMP_TRUST_PROXY` 受控反代信任、Cookie 变更 CSRF 防护（`403`/`415`）及在线修改管理员密码（`POST /api/server-auth/password`，同步吊销全部其他并发会话）。
- **远端 Worker 交互式 PTY 与编码 Agent 会话穿透**：支持 `--mode auto|full|probe-only`；`full` 模式下 Worker 自动拉取并校验 Master 分发的 `orcad` 运行时与锚定 Node `v24.22.3`，在本地回环提供受保护引导，浏览器经 `/api/cluster/workers/:id/rpc`（同步 `arraybuffer` FIFO 帧转发）无缝挂载远端仓库与独立 Git Worktree，直接交互远端 PTY 终端与编码 Agent。
- **生产级服务守护与 `mmp-workerctl` 运维 CLI**：`/join.sh` 默认 `--service auto`（支持 `auto|system|user|none`）自动注册 Linux `systemd`（`SuccessExitStatus=0 75`）或 macOS `launchd`（`KeepAlive`），并生成 `$DATA_DIR/mmp-workerctl` 提供 `status` / `restart` / `stop` / `logs` / `uninstall [--purge]`；Docker Worker 通过 `/app/worker-seed` → `/data/agent` 保留 `worker-self-update` 升级状态。
- **实时 SSE 推送、异步调度与有界作业持久化**：`GET /api/cluster/events` 实时推送节点遥测、活跃令牌与流式作业日志；调度支持 `async: true` 立即返回 `202 Accepted` 避免大仓库克隆触发反代 `504` 超时；作业与日志异步落盘至 `cluster-jobs/`（上限 120 条 / 每条 250 行），支持 Master 重启自动崩溃恢复与 Worker 断线 `<1s` 快速失败。
- **20 款编码 Agent CLI 远程下发与 Ed25519 签名自更新**：统一盘点、安装与升级 `Claude Code`、`Codex CLI`、`Antigravity (agy)`、`OpenCode`、`Cursor Agent`、`GitHub Copilot CLI`、`Kimi Code`、`Qwen Code`、`Goose`、`DeepSeek Harness`、`CodeBuddy`、`Kilo CLI`、`Droid`、`Cline`、`Auggie`、`Grok CLI`、`Kiro CLI`、`Hermes Agent`、`Devin CLI`、`MiMo Code`；更新清单附带 Ed25519 签名（支持 [sign-worker-bundle.mjs](./deploy/server-first/sign-worker-bundle.mjs) 离线预签 + `--signing-pubkey` 锚定或 TOFU 校验）与 SHA-256 双重校验。
- **Obsidian Glass 工作台、移动端自适应与无条件零遥测**：全宽 Obsidian Glass 界面（聊天流零内联代码 Diff、工具调用默认折叠、`<768px` 移动浏览器自动折叠侧栏并以抽屉方式展开）；源码级永久锁死 `TELEMETRY_ENABLED = false`（[src/main/telemetry/client.ts](./src/main/telemetry/client.ts)），零 PostHog、零外部遥测与崩溃上报。

---

## 一行命令快速部署

### 1. 部署 Master 控制面

#### 方式 A：本机一键推远端服务器（SSH + Docker，无需镜像仓库）

自动探测远端 CPU 架构（`amd64` / `arm64`）、本地构建镜像并经 SSH 流式推送启动 `mmp-master`，完成后输出管理员凭据及 24 小时有效的 Worker 接入命令（追加 `--cordon` 可将 Master 设为纯控制面）：

```bash
bash deploy/server-first/deploy-master-ssh.sh root@<MASTER_IP> --server-name "MMP Master"
```

#### 方式 B：远端 Linux 服务器一行安装（源码构建）

直接在目标 Linux 服务器拉取仓库并构建启动 Master 容器（如需使用预构建镜像，可将 `--repo ...` 替换为 `--image ghcr.io/langchou/mmp-server:latest`）：

```bash
curl -fsSL https://raw.githubusercontent.com/langchou/mmp/main/deploy/server-first/install-master.sh \
  | bash -s -- --repo https://github.com/langchou/mmp.git --public-url http://<MASTER_IP>:7620
```

安装完成后可通过健康检查接口确认服务就绪：

```bash
curl -fsS http://<MASTER_IP>:7620/api/health
```

### 2. 任意机器（无公网 IP / NAT 后）一行接入与运维 Worker

复制 Master 部署输出或 **MMP Workbench → 集群节点 → 接入节点** 中生成的 Join Token，在任意 macOS / Linux 机器执行：

```bash
curl -fsSL http://<MASTER_IP>:7620/join.sh | sh -s -- \
  --token <MMP_JOIN_TOKEN> \
  --mode auto \
  --service auto \
  --labels mac,gpu
```

- `--mode auto|full|probe-only`：`auto` 优先启用支持远端 PTY/Agent 穿透的 `full` 桥接，`probe-only` 仅运行轻量遥测与 CLI/Worktree 探针。
- `--service auto|system|user|none`：自动注册 `systemd` / `launchd` 系统或用户级常驻守护服务，或选择 `none` 使用 `nohup` 看门狗。
- 可追加 `--signing-pubkey <base64>` 显式锚定 Ed25519 更新签名公钥（未指定时在首次注册自动 TOFU 锚定）。
- 接入完成后可直接使用生成的运维工具管理服务（亦支持通过 `/join.sh --status|--restart|--stop|--logs|--uninstall` 调用）：

```bash
mmp-workerctl status
mmp-workerctl logs -f
mmp-workerctl restart
mmp-workerctl stop
mmp-workerctl uninstall           # 默认保留 cluster-repos 与 cluster-worktrees（追加 --purge 彻底清理）
```

> 容器部署请参考 [Dockerfile.worker](./deploy/server-first/Dockerfile.worker)（自动将种子脚本同步至 `/data/agent` 持久化自更新）。

### 3. 本地 Node 24 开发启动、冒烟验证与 Docker Compose

#### 本地 Node 24 一键构建、启动与冒烟验证

```bash
# 一键构建 mobile-web、orcad 与 Web 工作台产物
pnpm run build:mmp

# 本机回环启动（127.0.0.1:7620），开发阶段可追加 --dev-auto-auth 免登录
pnpm run serve:mmp -- --local

# 独立端到端冒烟验证（/api/health、登录 Cookie、bootstrap、overview、Ed25519 验签与 SSE snapshot）
ORCA_BACKGROUND_LAUNCH=1 pnpm run smoke:mmp-serve
```

#### Docker Compose（支持 Caddy 自动 HTTPS）

```bash
cp deploy/server-first/.env.example deploy/server-first/.env
docker compose -f deploy/server-first/docker-compose.yml up -d --build
```

环境变量（含 `MMP_TRUST_PROXY`）、离线签名 `sign-worker-bundle.mjs`、在线改密 `POST /api/server-auth/password`、Caddy 自动 TLS（`--profile proxy`）与容器 Worker 接入详见 [deploy/server-first/README.md](./deploy/server-first/README.md)。

---

## 目录结构与开发校验

### 核心目录与关键文件

| 目录                                   | 职责                                                                                | 关键入口文件                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/main/server-first/`               | Server-First 认证、异步 `scrypt`、滑窗限流、CSRF、`MMP_TRUST_PROXY` 与在线改密      | [server-auth-http-handler.ts](./src/main/server-first/server-auth-http-handler.ts)、[server-auth-rate-limiter.ts](./src/main/server-first/server-auth-rate-limiter.ts)                                                                                                                                                                                                                                                                           |
| `src/main/server-first/cluster/`       | 集群控制面、SSE 事件流、异步持久化、Ed25519 签名、K8s 调度器、反向隧道与守护脚本    | [cluster-control-plane.ts](./src/main/server-first/cluster/cluster-control-plane.ts)、[cluster-scheduler.ts](./src/main/server-first/cluster/cluster-scheduler.ts)、[cluster-tunnel-gateway.ts](./src/main/server-first/cluster/cluster-tunnel-gateway.ts)、[cluster-job-persistence.ts](./src/main/server-first/cluster/cluster-job-persistence.ts)、[cluster-manifest-signing.ts](./src/main/server-first/cluster/cluster-manifest-signing.ts) |
| `src/renderer/src/components/cluster/` | Obsidian Glass 集群总览、活跃令牌管理、CLI 远程下发与非阻塞流式调度面板 UI          | [ClusterPage.tsx](./src/renderer/src/components/cluster/ClusterPage.tsx)                                                                                                                                                                                                                                                                                                                                                                         |
| `src/renderer/src/web/server-first/`   | Web 登录门禁、在线改密弹窗、共享 SSE 客户端与多主机远端 Worker 自动同步             | [ServerAuthGate.tsx](./src/renderer/src/web/server-first/ServerAuthGate.tsx)、[cluster-worker-runtime-sync.ts](./src/renderer/src/web/server-first/cluster-worker-runtime-sync.ts)                                                                                                                                                                                                                                                               |
| `deploy/server-first/`                 | Master 启动器、离线 Ed25519 签名 CLI、SSH/Linux 一键部署脚本、Dockerfile 与 Compose | [mmp-serve.mjs](./deploy/server-first/mmp-serve.mjs)、[sign-worker-bundle.mjs](./deploy/server-first/sign-worker-bundle.mjs)、[deploy-master-ssh.sh](./deploy/server-first/deploy-master-ssh.sh)、[install-master.sh](./deploy/server-first/install-master.sh)、[docker-compose.yml](./deploy/server-first/docker-compose.yml)                                                                                                                   |
| `deploy/server-first/worker/`          | 零外部依赖 Worker 探针、回环 `orcad` 全桥接、Ed25519 自更新与 Worktree 执行器       | [mmp-worker.mjs](./deploy/server-first/worker/mmp-worker.mjs)、[mmp-worker-jobs.mjs](./deploy/server-first/worker/mmp-worker-jobs.mjs)                                                                                                                                                                                                                                                                                                           |
| `docs/`                                | 系统架构文档、时序图与部署参考                                                      | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)、[deploy/server-first/README.md](./deploy/server-first/README.md)                                                                                                                                                                                                                                                                                                                                 |

### 开发与校验命令

使用 Node 24 与 pnpm 执行日常检查：

```bash
# 变更门禁（格式化、Lint、类型检查、关联测试与规则校验）
pnpm check:changed

# 构建并运行 Server-First 独立冒烟验证
pnpm run build:mmp
ORCA_BACKGROUND_LAUNCH=1 pnpm run smoke:mmp-serve

# 按子工程进行类型检查
pnpm run tc:node
pnpm run tc:web

# 运行单个测试文件
pnpm test src/main/server-first/cluster/cluster-control-plane.test.ts --maxWorkers=2

# 校验 README 本地相对链接有效性
pnpm run check:readme-local-links
```

---

## License

本项目基于 [MIT](./LICENSE) 协议开源。
