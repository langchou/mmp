# MMP

[![License: MIT](https://img.shields.io/badge/license-MIT-08C?style=flat)](./LICENSE)
[![Master: Node 24+](https://img.shields.io/badge/Master-Node%2024%2B-339933?style=flat)](./deploy/server-first/Dockerfile)
[![Worker: Node 22+](https://img.shields.io/badge/Worker-Node%2022%2B%20Zero--Deps-339933?style=flat)](./deploy/server-first/worker/mmp-worker.mjs)
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Linux%20%7C%20Docker-4493F8?style=flat)](./deploy/server-first/README.md)

**自托管、Server-First 的多主机编码 Agent 协同工作台（多端浏览器直连 + K8s 风格 Master/Worker 反向隧道集群 + 独立 Worktree 调度）。**

[架构文档](./docs/ARCHITECTURE.md) · [部署指南](./deploy/server-first/README.md) · [Docker Compose](./deploy/server-first/docker-compose.yml) · [License](./LICENSE)

---

## 系统架构图

```mermaid
flowchart LR
  subgraph clients["多端客户端 (Clients)"]
    browser["桌面浏览器 (MMP Workbench)"]
    mobile["移动端浏览器 (Mobile Web)"]
  end

  subgraph master["HK / 云端 Master 控制面 (Port 7620)"]
    auth["Server-First 认证与引导 (/api/server-auth/*)"]
    cp["集群控制面与调度器 (selectNodeForWorkspace)"]
    gw["反向隧道网关 (/api/cluster/worker-tunnel)"]
    dist["接入脚本与自更新分发 (/join.sh + Manifest)"]
    localNode["内置本地节点 (master-local / 可 Cordon 隔离)"]
    auth --> cp
    cp --> gw
    cp --> dist
    cp --> localNode
  end

  subgraph workers["NAT 内网算力集群 (无需公网 IP)"]
    wMac["macOS 探针 Worker (Agent CLIs + Git Worktrees)"]
    wLinux["Linux 探针 Worker (Agent CLIs + Git Worktrees)"]
    wDocker["Docker 探针 Worker (Dockerfile.worker / 退出码 75 自更新)"]
  end

  browser <-->|"HTTP(S) / WSS"| auth
  mobile <-->|"HTTP(S) / WSS"| auth
  gw <-->|"出站反向 WS 隧道"| wMac
  gw <-->|"出站反向 WS 隧道"| wLinux
  gw <-->|"出站反向 WS 隧道"| wDocker
  dist -.->|"一键接入与 SHA-256 自更新"| wMac
  dist -.->|"一键接入与 SHA-256 自更新"| wLinux
  dist -.->|"一键接入与 SHA-256 自更新"| wDocker
```

[完整架构与时序图 → docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)

---

## 核心能力

- **Server-First 认证与多端直连**：以服务端为唯一入口，通过管理员账号登录签发 `HttpOnly` Session Cookie / Bearer Token，桌面浏览器与移动端直接访问 Master URL 即可经 `/api/server-auth/bootstrap` 自动建立认证后的 WebSocket 运行时连接。
- **无公网 IP 反向隧道探针 Worker**：零外部依赖的独立探针（Node.js 22+ 或 Docker）由 NAT 后主机主动向 Master 发起出站反向 WebSocket 隧道（`/api/cluster/worker-tunnel`），无需公网 IP、入站端口或 SSH 密钥即可纳管 macOS / Linux / Docker 算力节点。
- **K8s 风格自动调度与 Cordon 隔离**：内置 `selectNodeForWorkspace` 调度引擎，按节点在线状态、Cordon 标记、标签选择器与最小磁盘余量进行谓词过滤，并综合仓库本地缓存命中、Agent CLI 就绪度、活跃 Worktree 负载、可用内存与 CPU 负载打分；支持对 `master-local` 一键 Cordon 实现纯控制面隔离。
- **20 款编码 Agent CLI 远程下发与探针自更新**：统一扫描、安装与升级 `Claude Code`、`Codex CLI`、`Antigravity (agy)`、`OpenCode`、`Cursor Agent`、`GitHub Copilot CLI`、`Kimi Code`、`Qwen Code`、`Goose`、`DeepSeek Harness`、`CodeBuddy`、`Kilo CLI`、`Droid`、`Cline`、`Auggie`、`Grok CLI`、`Kiro CLI`、`Hermes Agent`、`Devin CLI`、`MiMo Code` 共 20 款编码 Agent CLI，并支持经 SHA-256 校验与退出码 `75` 触发的 Worker 探针无感自更新。
- **高密度实时主机资源监控**：通过周期心跳与实时采集展示各节点 CPU 使用率、Load Average、可用内存（macOS `vm_stat` / Linux `/proc/meminfo`）、磁盘余量、已安装 CLI 清单、缓存仓库与隔离 Git Worktree 状态。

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

### 2. 任意机器（无公网 IP / NAT 后）一行接入 Worker

复制 Master 部署输出或 **MMP Workbench → 集群节点 → 接入节点** 中生成的 Join Token，在任意 macOS / Linux 机器执行：

```bash
curl -fsSL http://<MASTER_IP>:7620/join.sh | sh -s -- --token <MMP_JOIN_TOKEN>
```

> 支持追加 `--labels mac,gpu` 指定调度标签，或使用 [Dockerfile.worker](./deploy/server-first/Dockerfile.worker) 以容器方式接入；Worker 首次交换的 `workerToken` 以 `0600` 权限持久化保存在本地。

### 3. 本地 Node 24 开发启动与 Docker Compose

#### 本地 Node 24 构建与启动

```bash
pnpm run build:mobile-web
pnpm run build:orcad
pnpm run build:web

# 本机回环模式（127.0.0.1:7620），开发阶段可追加 --dev-auto-auth 免登录
node deploy/server-first/mmp-serve.mjs --local
```

#### Docker Compose（支持 Caddy 自动 HTTPS）

```bash
cp deploy/server-first/.env.example deploy/server-first/.env
docker compose -f deploy/server-first/docker-compose.yml up -d --build
```

环境变量参考、Caddy 自动 TLS（`--profile proxy`）、反向代理 WebSocket 配置与容器 Worker 接入详见 [deploy/server-first/README.md](./deploy/server-first/README.md)。

---

## 目录结构与开发校验

### 核心目录与关键文件

| 目录                                   | 职责                                                             | 关键入口文件                                                                                                                                                                                                                                               |
| -------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/server-first/`               | Master Server-First 认证、Session 持久化与自动引导               | [server-auth-http-handler.ts](./src/main/server-first/server-auth-http-handler.ts)                                                                                                                                                                         |
| `src/main/server-first/cluster/`       | 集群控制面、K8s 风格调度器、反向隧道网关与 `/join.sh` 分发       | [cluster-control-plane.ts](./src/main/server-first/cluster/cluster-control-plane.ts)、[cluster-scheduler.ts](./src/main/server-first/cluster/cluster-scheduler.ts)、[cluster-tunnel-gateway.ts](./src/main/server-first/cluster/cluster-tunnel-gateway.ts) |
| `src/renderer/src/components/cluster/` | 集群节点监控卡片、接入引导、CLI 远程下发与调度面板 UI            | [ClusterPage.tsx](./src/renderer/src/components/cluster/ClusterPage.tsx)                                                                                                                                                                                   |
| `src/renderer/src/web/server-first/`   | Web 端登录门禁、自动引导连接与集群 API 客户端                    | [ServerAuthGate.tsx](./src/renderer/src/web/server-first/ServerAuthGate.tsx)                                                                                                                                                                               |
| `deploy/server-first/`                 | Master 启动器、SSH/Linux 一键部署脚本、Dockerfile 与 Compose     | [mmp-serve.mjs](./deploy/server-first/mmp-serve.mjs)、[deploy-master-ssh.sh](./deploy/server-first/deploy-master-ssh.sh)、[install-master.sh](./deploy/server-first/install-master.sh)、[docker-compose.yml](./deploy/server-first/docker-compose.yml)     |
| `deploy/server-first/worker/`          | 零外部依赖 Probe Worker 探针、遥测采集、CLI 作业与 Worktree 准备 | [mmp-worker.mjs](./deploy/server-first/worker/mmp-worker.mjs)、[mmp-worker-jobs.mjs](./deploy/server-first/worker/mmp-worker-jobs.mjs)                                                                                                                     |
| `docs/`                                | 系统架构文档、时序图与部署参考                                   | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)、[deploy/server-first/README.md](./deploy/server-first/README.md)                                                                                                                                           |

### 开发与校验命令

使用 Node 24 与 pnpm 执行日常检查：

```bash
# 变更门禁（格式化、Lint、类型检查、关联测试与规则校验）
pnpm check:changed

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
