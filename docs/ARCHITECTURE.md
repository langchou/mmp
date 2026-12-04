# MMP 系统架构文档

**MMP** 是一个自托管、Server-First 的多主机编码 Agent 协同工作台。用户通过单入口 Web 工作台（桌面浏览器 / 移动端 Web）直连 **MMP Master 控制平面**，统一纳管分布在不同网络环境（公网云主机、内网服务器、本地 Mac/Linux 工作站、Docker 容器）的 **Probe Worker** 节点，实现跨主机资源遥测、20 款编码 Agent CLI 远程下发与升级、以及 K8s 风格的自动工作区调度与独立 Git Worktree 隔离。

---

## 1. 总体系统架构与网络拓扑

MMP 采用 **控制平面集中化（Master） + 算力平面去中心化（Reverse-Tunnel Probe Workers）** 的架构：

- **统一入口（HTTP(S) / WSS）**：Master 默认监听 `0.0.0.0:7620`（生产环境推荐前置 Caddy / Nginx / Traefik 终止 TLS 并透传 `X-Forwarded-Proto`、`X-Forwarded-Host` 与 WebSocket 升级头），同一端口承载 Web 静态资源、Server-First 认证 API、集群管理 API、运行时 WebSocket RPC 以及 Worker 反向隧道。
- **零入站端口反向隧道**：位于 NAT / 防火墙之后的 Worker 节点无需公网 IP、无需开放入站端口、无需配置 SSH，仅需主动发起出站 `ws(s)://<master>/api/cluster/worker-tunnel` 长连接即可接入集群。
- **内置节点与控制面隔离**：Master 启动时自动注册内置本机节点 `master-local`（单机开箱即用），也可随时对其执行 `Cordon`（暂停调度），将 Master 严格隔离为纯控制面与网关节点。

```mermaid
flowchart LR
  subgraph Clients["客户端接入层 (Multi-Device Web)"]
    DesktopWeb["桌面浏览器 (MMP Workbench)"]
    MobileWeb["移动端 Web (PWA / 响应式视图)"]
  end

  subgraph Edge["可选反向代理层"]
    Proxy["Caddy / Nginx (HTTPS / WSS + X-Forwarded-*)"]
  end

  subgraph Master["MMP Master 控制平面 (mmp-serve.mjs → orcad.js :7620)"]
    HttpGate["HTTP 路由器 (static-web-client-handler + server-auth-http-handler)"]
    AuthGate["Auth & Session Gate (scrypt + mmp_server_session / Bearer)"]
    AutoBoot["Auto-Bootstrap (/api/server-auth/bootstrap → Runtime Offer)"]
    RuntimeWSS["Runtime RPC WebSocket (E2EE 会话与工作台通道)"]
    ClusterStore["Cluster & Job Store (cluster-state.json + 内存作业队列)"]
    Scheduler["K8s 风格调度器 (selectNodeForWorkspace Predicates + Scoring)"]
    Dist["分发器 (/join.sh + /api/cluster/worker-manifest & .mjs)"]
    TunnelGW["Reverse Tunnel Gateway (/api/cluster/worker-tunnel & /workers/:id/rpc)"]
    BuiltinNode["Built-in Local Node (master-local · 支持 Cordon 隔离)"]
  end

  subgraph Workers["NAT 后算力节点层 (macOS / Linux / Docker Probe Workers)"]
    subgraph W1["Worker 节点 A (macOS / Linux 宿主机 · Node 22+)"]
      W1Agent["mmp-worker.mjs (出站反向 WS 隧道 + 指数退避重连)"]
      W1Tel["资源遥测 (CPU 200ms 采样 / vm_stat / meminfo / statfs)"]
      W1Cli["20 款 Agent CLI 盘点与下发 (claude / codex / agy 等)"]
      W1Git["Git 仓库缓存 + 独立 Worktree (cluster-repos & cluster-worktrees)"]
      W1Upd["SHA-256 校验自更新 (exit 75 → run-worker.sh 平滑重启)"]
    end

    subgraph W2["Worker 节点 B (Docker 容器 · Dockerfile.worker)"]
      W2Agent["mmp-worker.mjs (隔离容器算力 · 标签 docker,linux)"]
      W2Work["遥测 / CLI 下发 / Git Worktree / exit 75 重启循环"]
    end
  end

  DesktopWeb <-->|"HTTP(S) / WSS"| Proxy
  MobileWeb <-->|"HTTP(S) / WSS"| Proxy
  Proxy <-->|"HTTP / WS Upgrade"| HttpGate
  Proxy <-->|"WS Upgrade (默认通道)"| RuntimeWSS

  HttpGate --> AuthGate
  AuthGate --> AutoBoot
  AutoBoot -.->|"签发 ws(s):// 配对 Offer"| RuntimeWSS
  HttpGate --> ClusterStore
  HttpGate --> Scheduler
  HttpGate --> Dist
  Scheduler --> ClusterStore
  Scheduler -->|"本机作业"| BuiltinNode
  Scheduler -->|"远程作业分发"| TunnelGW
  TunnelGW <--> ClusterStore

  W1Agent -->|"出站 WS 反向隧道 (/api/cluster/worker-tunnel)"| TunnelGW
  W2Agent -->|"出站 WS 反向隧道 (/api/cluster/worker-tunnel)"| TunnelGW
  W1Agent -.->|"拉取脚本与清单 (/join.sh & worker-manifest)"| Dist
  W2Agent -.->|"拉取更新包 (worker-agent.mjs & worker-jobs.mjs)"| Dist

  W1Agent --- W1Tel
  W1Agent --- W1Cli
  W1Agent --- W1Git
  W1Agent --- W1Upd
  W2Agent --- W2Work
```

### 关键 HTTP 与 WebSocket 路由总览

| 路径                                         | 方法 / 协议           | 鉴权方式             | 职责说明                                                                                      |
| -------------------------------------------- | --------------------- | -------------------- | --------------------------------------------------------------------------------------------- |
| `/`、`/web-index.html`、`/assets/*`          | `GET / HEAD`          | 公开（静态白名单）   | 托管 MMP Workbench Web 前端资源（防路径穿越）                                                 |
| `/api/health`                                | `GET / HEAD`          | 公开                 | 健康检查，返回 `{ ok, mode: "server-first", runtimeId, serverName }`                          |
| `/api/server-auth/status`                    | `GET / HEAD`          | 可选会话             | 查询初始化与登录态、开发免登开关及服务器名称                                                  |
| `/api/server-auth/setup`                     | `POST`                | 未初始化时开放       | 创建唯一管理员账号（`scrypt` 哈希）并签发首枚会话                                             |
| `/api/server-auth/login`                     | `POST`                | 用户名 + 密码        | 校验管理员凭证，下发 `HttpOnly` Cookie 与明文 `token`                                         |
| `/api/server-auth/logout`                    | `POST`                | 会话 Cookie / Bearer | 吊销当前会话并清除 Cookie（`Max-Age=0`）                                                      |
| `/api/server-auth/bootstrap`                 | `POST`                | 会话 Cookie / Bearer | 推导 `ws(s)://` 端点并签发 `scope: "runtime"` 自动连接 Offer                                  |
| `/join.sh`                                   | `GET / HEAD`          | 公开                 | 动态渲染绑定当前 `masterOrigin` 的 POSIX Worker 一行接入脚本                                  |
| `/api/cluster/worker-manifest`               | `GET / HEAD`          | 公开                 | 返回 Worker 探针版本、`sha256`、`jobsSha256` 及下载地址                                       |
| `/api/cluster/worker-agent.mjs`              | `GET / HEAD`          | 公开                 | 分发 `mmp-worker.mjs`（附 `X-MMP-Worker-Version` / `X-MMP-Worker-SHA256`）                    |
| `/api/cluster/worker-jobs.mjs`               | `GET / HEAD`          | 公开                 | 分发 `mmp-worker-jobs.mjs`（附版本与 SHA-256 响应头）                                         |
| `/api/cluster/join`                          | `POST`                | Join Token           | 用一次性或限时 Join Token 换取 `workerId` 与长期 `workerToken`                                |
| `/api/cluster/overview`                      | `GET`                 | 会话 Cookie / Bearer | 聚合集群节点、遥测、项目池、活跃令牌、最近 30 条作业与 20 款 CLI 目录                         |
| `/api/cluster/join-tokens`                   | `GET / POST`          | 会话 Cookie / Bearer | 查询或签发 Worker Join Token，同时生成 `curl` 与 `docker` 接入命令                            |
| `/api/cluster/join-tokens/:id`               | `DELETE`              | 会话 Cookie / Bearer | 立即吊销指定 Join Token                                                                       |
| `/api/cluster/nodes/:id`                     | `PATCH / DELETE`      | 会话 Cookie / Bearer | 更新节点名称 / 标签 / `cordoned` 状态，或移除 Worker（内置 Master 禁止删除）                  |
| `/api/cluster/nodes/:id/jobs`                | `POST`                | 会话 Cookie / Bearer | 向指定节点派发 `cli-install` / `cli-upgrade` / `cli-upgrade-all` / `worker-self-update`       |
| `/api/cluster/jobs/broadcast`                | `POST`                | 会话 Cookie / Bearer | 向全部在线节点（或指定 `nodeIds`）广播作业（自更新自动跳过 `master-local`）                   |
| `/api/cluster/jobs`、`/api/cluster/jobs/:id` | `GET`                 | 会话 Cookie / Bearer | 查询最近 50 条作业列表或单条作业详情与流式日志                                                |
| `/api/cluster/projects`、`/:id`              | `GET / POST / DELETE` | 会话 Cookie / Bearer | 管理集群共享 Git 项目池（名称、默认分支、必需标签、首选 CLI）                                 |
| `/api/cluster/schedule`                      | `POST`                | 会话 Cookie / Bearer | 预览调度评分（`execute: false`）或执行调度 + 可选 CLI 安装 + Worktree 水合（`execute: true`） |
| `/api/cluster/worker-tunnel`                 | `WS Upgrade`          | 首帧 `hello` 凭证    | Worker 出站反向隧道（16 MiB 单帧上限、心跳、作业分发、RPC 多路复用）                          |
| `/api/cluster/workers/:id/rpc`               | `WS Upgrade`          | 会话 Cookie / Bearer | 预留的浏览器到远端 Worker 本地运行时反向 RPC 代理通道                                         |

---

## 2. Server-First 认证与自动引导时序

传统远程客户端往往需要手工复制配对码才能建连；MMP 在 Server-First 模式下将 **Web 身份鉴权** 与 **运行时 WebSocket 引导** 串联为无缝闭环。浏览器访问根路径 `/` 后，由 `WebRoot`（`src/renderer/src/web/main.tsx`）自动探测认证状态、引导登录、换取同源运行时 Offer，并建立已鉴权的 WebSocket 运行时连接。

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (WebRoot / ServerAuthGate)
  participant H as Master HTTP (ws-transport + server-auth-http-handler)
  participant S as ServerAuthStore (server-auth.json)
  participant R as Runtime RPC Server (OrcaRuntimeRpcServer / WSS)

  B->>H: GET / (请求工作台入口)
  H-->>B: 200 OK (out/web/web-index.html + 静态资源)
  B->>H: GET /api/server-auth/status (携带 Cookie)
  H->>S: authenticate(extractSessionTokens)
  S-->>H: initialized / authenticated / devAutoAuth / serverName
  H-->>B: 200 OK { enabled: true, initialized, authenticated, ... }

  alt 首次运行且未通过 MMP_ADMIN_PASSWORD 预设 (initialized = false)
    B->>H: POST /api/server-auth/setup { username, password }
    H->>S: setupAdmin() (16B 盐 + scrypt 64B 哈希, 0600 原子写入)
    S-->>H: 签发 32B Session Token (仅落盘 SHA-256 哈希, TTL 30d)
    H-->>B: 201 Created + Set-Cookie (mmp_server_session, HttpOnly, SameSite=Lax) + { token }
  else 已初始化但未登录 (authenticated = false 且 devAutoAuth = false)
    B->>H: POST /api/server-auth/login { username, password }
    H->>S: login() (恒定先执行 scrypt 再 timingSafeEqual 比对)
    S-->>H: 追加会话 (上限 64 并发会话) 并原子落盘
    H-->>B: 200 OK + Set-Cookie (mmp_server_session) + { token }
  else 已持有有效会话或 MMP_DEV_AUTO_AUTH = 1
    Note over B,H: 跳过登录门控，直接进入运行时引导阶段
  end

  Note over B: shouldBootstrapServerRuntime() 校验缓存端点与 sessionStorage 同步标记
  B->>H: POST /api/server-auth/bootstrap (Cookie 或 Authorization Bearer)
  H->>S: authenticate(extractSessionTokens)
  S-->>H: 校验通过 (identity)
  H->>H: deriveServerFirstWsEndpoint() (优先级 MMP_PUBLIC_URL / X-Forwarded-* / Host)
  H->>R: mintPairingOffer(address, name, scope="runtime", reach)
  R-->>H: { available: true, pairingUrl, endpoint }
  H-->>B: 200 OK { ok: true, offerUrl, endpoint, serverName }

  B->>B: applyServerBootstrapResult() 写入运行时配置并装载 WebPreloadApi
  B->>R: WebSocket Upgrade (ws:// 或 wss:// endpoint) + E2EE 握手
  R-->>B: 已鉴权运行时 RPC 通道就绪，加载完整 MMP Workbench
```

### 认证与引导实现细节

1. **双通道令牌提取（`extractSessionTokens`）**：后端同时接受 `Authorization: Bearer <token>` 与 `Cookie: mmp_server_session=<token>`，使浏览器自动携带 HttpOnly Cookie 访问 `/api/server-auth/bootstrap` 与 `/api/cluster/*`，同时允许自动化脚本（如 `install-master.sh` 或 CI）以 Bearer Token 或 Cookie 文件无头调用。
2. **反代与 TLS 自适应**：当请求直连 TLS 或包含 `X-Forwarded-Proto: https` 时，`buildSessionCookie` 自动附加 `Secure` 属性；`deriveServerFirstWsEndpoint` 优先采用 `MMP_PUBLIC_URL`，其次解析 `X-Forwarded-Proto` 与 `X-Forwarded-Host`，确保反向代理后的浏览器获得正确的 `wss://` 连接地址。
3. **优雅降级**：若 `bootstrap` 返回 `401`，前端清除 `sessionStorage` 中的 `mmp.serverFirst.bootstrappedSession.v1` 标记并回退至 `ServerAuthGate`；若运行时暂时不可达，则展示 `ServerBootstrapError` 并提供重试、登出或切换手动配对码的兜底入口。

---

## 3. Worker 接入、心跳、调度与自更新时序

下图完整呈现 Worker 节点从 **令牌签发 -> 一行接入 -> 凭证落盘 -> 反向隧道心跳 -> 调度器评分与工作区水合 -> SHA-256 校验自更新重启** 的端到端生命周期。

```mermaid
sequenceDiagram
  autonumber
  participant A as Admin (Workbench UI / CLI)
  participant M as Master Control Plane (HTTP + Scheduler + Store)
  participant G as ClusterTunnelGateway (/api/cluster/worker-tunnel)
  participant W as Probe Worker (mmp-worker.mjs + run-worker.sh)

  rect rgba(59, 130, 246, 0.08)
    Note over A,W: 阶段 1 · Join Token 签发与一行脚本接入
    A->>M: POST /api/cluster/join-tokens { label, defaultLabels, ttlSeconds, singleUse }
    M-->>A: 201 Created { token: "mmp_join_...", commands: { curlCommand, dockerCommand } }
    W->>M: GET /join.sh (校验 Node.js 22+)
    M-->>W: POSIX 安装脚本 (绑定 masterOrigin)
    W->>M: GET /api/cluster/worker-agent.mjs & /api/cluster/worker-jobs.mjs
    M-->>W: 下载双脚本并生成 run-worker.sh (捕获退出码 75 重启)
    W->>M: POST /api/cluster/join { token, name, labels, agentVersion, telemetry }
    M->>M: 校验 tokenHash / TTL / singleUse，生成 workerId 与 mmp_wk_...
    M-->>W: 201 Created { workerId, workerToken, tunnelUrl }
    W->>W: atomicWriteFile(worker-config.json, mode 0600)
  end

  rect rgba(16, 185, 129, 0.08)
    Note over G,W: 阶段 2 · 出站反向隧道建连与周期遥测
    W->>G: 出站 WebSocket Upgrade (/api/cluster/worker-tunnel)
    W->>G: { type: "hello", workerId, workerToken, agentVersion, telemetry }
    G->>M: authenticateWorker(workerId, SHA-256(workerToken))
    M-->>G: 验证通过，标记节点 status = online
    G-->>W: { type: "hello.ok", workerId, serverTime }
    loop 每 10s (或响应 Master 每 15s 下发的 ping)
      W->>G: { type: "heartbeat", agentVersion, runtimeBridge, telemetry }
      G->>M: 更新 liveTelemetry 与 lastSeenAt (超 45s 无帧则判 offline)
    end
  end

  rect rgba(245, 158, 11, 0.08)
    Note over A,W: 阶段 3 · K8s 风格调度与 Worktree / CLI 作业下发
    A->>M: POST /api/cluster/schedule { projectId/gitUrl, requiredCli, execute: true }
    M->>M: selectNodeForWorkspace() (Predicates 过滤 + 缓存/CLI/并发/RAM/CPU 评分)
    opt 选中节点缺失目标 CLI 且 autoInstallMissingCli = true
      M->>G: dispatchJob(nodeId, jobId, { kind: "cli-install", agentId })
      G->>W: { type: "job.dispatch", jobId, payload: cli-install }
      W-->>G: job.started → job.log → job.result (重扫 CLI 清单)
    end
    M->>G: dispatchJob(nodeId, jobId, { kind: "workspace-hydrate", gitUrl, branchName, baseBranch })
    G->>W: { type: "job.dispatch", jobId, payload: workspace-hydrate }
    W->>W: git clone/fetch (cluster-repos) + git worktree add (cluster-worktrees)
    W-->>G: job.started → job.log → job.result { repoPath, worktreePath, telemetry }
    G->>M: 更新 Job 状态为 succeeded 并唤醒 waitForJobCompletion()
    M-->>A: 200 OK { ok: true, decision, job, hydrated }
  end

  rect rgba(168, 85, 247, 0.08)
    Note over A,W: 阶段 4 · SHA-256 校验自更新与退出码 75 平滑重启
    A->>M: POST /api/cluster/nodes/:id/jobs { kind: "worker-self-update" }
    M->>G: 标记节点 status = updating 并下发 job.dispatch
    G->>W: { type: "job.dispatch", jobId, payload: { kind: "worker-self-update" } }
    W->>M: GET /api/cluster/worker-manifest + worker-agent.mjs + worker-jobs.mjs
    M-->>W: { version, sha256, jobsSha256 } + 最新源码
    W->>W: 分别校验 agent 与 jobs 的 SHA-256，原子写入 (0644 / 0755)
    W-->>G: { type: "job.result", ok: true, result: { previousVersion, updatedVersion } }
    W->>W: 延迟 400ms 后 process.exit(75)
    Note over W: run-worker.sh / 容器启动循环捕获退出码 75，sleep 1 后重启新进程
    W->>G: 使用持久化 worker-config.json 重新建连并发送 hello
    G-->>W: hello.ok (节点恢复 status = online 并上报新版本号)
  end
```

### 调度算法详述（`selectNodeForWorkspace`）

调度器实现于 [cluster-scheduler.ts](../src/main/server-first/cluster/cluster-scheduler.ts)，参考 Kubernetes 调度流水线分为 **硬过滤（Predicates）** 与 **加权打分（Scoring）** 两阶段；若请求指定了 `preferredNodeId`，则跳过打分直接校验该节点在线后以 `100` 分选中。

1. **Predicates 硬过滤（`checkPredicates`）**：
   - 节点必须处于 `online` 状态（排除 `offline` 与 `updating`）。
   - 节点不能被 `Cordon`（`cordoned === false`）。
   - 节点标签集合必须完全覆盖请求与项目合并后的 `requiredLabels`。
   - 若节点已上报磁盘指标，可用空间必须 `>= 512 MiB`（`MIN_FREE_DISK_BYTES`）。
2. **Scoring 综合打分（`scoreNode`，封顶 100 分）**：

| 维度                    | 权重 / 计算公式                | 说明                                                                                                                                                   |
| ----------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 仓库本地缓存命中        | `+40`                          | `cachedRepos` 中归一化 Git Repo Key（兼容 HTTPS / SSH / `.git` 后缀）匹配目标仓库                                                                      |
| 编码 Agent CLI 就绪     | `+25`（未指定 CLI 时 `+15`）   | 节点已安装请求所需的 `requiredCli`（支持 `agy`/`claude-code`/`auggie`/`qwen` 别名归一化）                                                              |
| 活跃工作区空闲度        | `+20 / (1 + activeWorkspaces)` | 0 个活跃工作区得满 20 分，随工作区并发数递减                                                                                                           |
| 真实可用内存与 CPU 余量 | 最高 `+15`（无遥测默认 `+7`）  | `availableMemRatio * 9 + (1 - cpuPenalty) * 6`；内存优先取 `memAvailableBytes`，CPU 优先取 `cpuUsedPct / 100`（回退 `loadAvg1m / cpuCores` 或 `0.25`） |
| 算力卸载偏好            | `+1`                           | `kind === 'probe-worker'` 节点额外 +1 分，同分时优先将工作区调度到 Worker 节点                                                                         |

3. **CLI 缺失自动兜底**：若当前所有在线且未 Cordon 的节点均未安装 `requiredCli`，即使未显式传 `autoInstallMissingCli: true`，调度器也会从满足 Predicates 的节点中选出最高分节点并标记 `needsCliInstall: true`；当 `execute: true` 且开启 `autoInstallMissingCli` 时，Master 会在水合工作区前自动派发一次 `cli-install` 作业（等待上限 `180s`）。

### 主机遥测与 20 款 Agent CLI 盘点

Master 内置节点（每 `30s`）与 Worker 探针（默认每 `10s`，可由 `MMP_WORKER_HEARTBEAT_MS` 配置，下限 `2s`）采集完全一致的 `ClusterNodeTelemetry` 结构：

- **CPU**：间隔 `200ms` 两次读取 `os.cpus()` 时间片计算实时 `cpuUsedPct`，并附带 `cpuCores` 与 1/5/15 分钟 Load Average（Windows 下 Load 为 `null`）。
- **真实可用内存**：macOS 解析 `vm_stat`（`Pages free + Pages inactive + Pages speculative` 乘以页大小），Linux 解析 `/proc/meminfo` 的 `MemAvailable`，其余环境回退 `os.freemem()`。
- **磁盘容量**：通过 `fs.promises.statfs` 探测数据目录所在挂载点的 `diskTotalBytes`、`diskFreeBytes` 与 `diskUsedBytes`。
- **20 款编码 Agent CLI 目录**：覆盖 3 款主力（`claude`、`codex`、`antigravity`/`agy`）与 17 款生态 CLI（`opencode`、`cursor`、`copilot`、`kimi`、`goose`、`qwen-code`、`codebuddy`、`dsh`、`kilo`、`droid`、`cline`、`aug`、`grok`、`kiro`、`hermes`、`devin`、`mimo-code`），在 `PATH` 及常见安装路径（`~/.local/bin`、`~/.npm-global/bin`、`~/.bun/bin`、`~/.cargo/bin`、`/opt/homebrew/bin` 等）检索可执行文件并提取 SemVer 版本号。

---

## 4. 代码模块与数据持久化映射

下图展示前端工作台、Master 运行时与集群控制面、零依赖 Worker 探针以及持久化磁盘状态之间的模块依赖关系。

```mermaid
flowchart TD
  subgraph DeployLayer["部署启动与探针分发层 (deploy/server-first)"]
    ServeLauncher["mmp-serve.mjs + mmp-serve-config.mjs"]
    DeployScripts["install-master.sh / deploy-master-ssh.sh / Dockerfile"]
    WorkerRuntime["worker/mmp-worker.mjs + worker/mmp-worker-jobs.mjs"]
  end

  subgraph FrontendLayer["Web 前端层 (src/renderer/src)"]
    WebMain["web/main.tsx (WebRoot 状态机)"]
    AuthUI["web/server-first/ (ServerAuthGate / server-auth-client / server-bootstrap)"]
    ClusterClient["web/server-first/cluster-client.ts (轮询与 REST 封装)"]
    ClusterUI["components/cluster/ (ClusterPage / NodeCard / SchedulerPanel / Dialogs)"]
  end

  subgraph MasterCore["Master 运行时与路由层 (src/main/runtime/rpc)"]
    RpcServer["server/runtime-rpc.ts (OrcaRuntimeRpcServer)"]
    WsTransport["transports/websocket/ (ws-transport / node-websocket-lifecycle / static-web-client-handler)"]
  end

  subgraph ServerFirstLayer["Server-First 认证与集群控制面 (src/main/server-first)"]
    AuthHandler["server-auth-http-handler.ts + server-auth-request.ts"]
    AuthStore["server-auth-store.ts + server-auth-crypto.ts + server-auth-persistence.ts"]
    ControlPlane["cluster/cluster-control-plane.ts (编排中枢)"]
    ClusterHttp["cluster/cluster-http-handler.ts + cluster-public-http.ts + cluster-schedule-http.ts"]
    ClusterSched["cluster/cluster-scheduler.ts + cluster-join-script.ts"]
    TunnelGateway["cluster/cluster-tunnel-gateway.ts + cluster-tunnel-protocol.ts"]
    StoreMods["cluster/cluster-store.ts + cluster-store-persistence.ts + cluster-token-store.ts + cluster-job-store.ts"]
    LocalExec["cluster/cluster-host-probe.ts + cluster-host-metrics.ts + cluster-job-runner.ts + cluster-agent-catalog.ts"]
  end

  subgraph StorageLayer["磁盘持久化与本地目录"]
    MasterDisk["Master 数据目录 (server-auth.json / cluster-state.json / cluster-repos / cluster-worktrees)"]
    WorkerDisk["Worker 数据目录 (worker-config.json / mmp-worker*.mjs / run-worker.sh / cluster-repos / cluster-worktrees)"]
  end

  ServeLauncher -->|"spawn out/orcad/orcad.js"| RpcServer
  DeployScripts -.->|"容器化启动"| ServeLauncher
  WebMain --> AuthUI
  WebMain --> ClusterUI
  ClusterUI --> ClusterClient
  AuthUI -->|"HTTP Auth & Bootstrap"| WsTransport
  ClusterClient -->|"HTTP /api/cluster/*"| WsTransport

  RpcServer --> WsTransport
  RpcServer --> AuthHandler
  RpcServer --> ControlPlane
  WsTransport -->|"HTTP API 优先分流"| AuthHandler
  WsTransport -->|"WS Upgrade 优先分流"| TunnelGateway

  AuthHandler --> AuthStore
  AuthHandler --> ClusterHttp
  ClusterHttp --> ControlPlane
  ClusterHttp --> ClusterSched
  ControlPlane --> TunnelGateway
  ControlPlane --> StoreMods
  ControlPlane --> LocalExec

  AuthStore --> MasterDisk
  StoreMods --> MasterDisk
  LocalExec --> MasterDisk
  WorkerRuntime <-->|"反向 WS 隧道 + HTTP 拉取"| TunnelGateway
  WorkerRuntime --> WorkerDisk
```

### 代码路径与职责索引

| 分层           | 模块路径                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 核心职责                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 启动与部署     | [mmp-serve.mjs](../deploy/server-first/mmp-serve.mjs) / [mmp-serve-config.mjs](../deploy/server-first/mmp-serve-config.mjs)                                                                                                                                                                                                                                                                                                                                                                                                                 | 解析 CLI 参数与 `MMP_*` 环境变量，校验构建产物并拉起 `out/orcad/orcad.js`                                      |
| 启动与部署     | [install-master.sh](../deploy/server-first/install-master.sh) / [deploy-master-ssh.sh](../deploy/server-first/deploy-master-ssh.sh)                                                                                                                                                                                                                                                                                                                                                                                                         | Linux 一行 Docker 安装脚本与本机跨架构构建 + SSH 流式推送部署脚本                                              |
| 启动与部署     | [Dockerfile](../deploy/server-first/Dockerfile) / [Dockerfile.worker](../deploy/server-first/Dockerfile.worker) / [docker-compose.yml](../deploy/server-first/docker-compose.yml) / [Caddyfile.example](../deploy/server-first/Caddyfile.example)                                                                                                                                                                                                                                                                                           | Master / Worker 多阶段容器镜像、Compose 编排（含 `proxy` / `relay` / `worker` profile）与自动 HTTPS 反代配置   |
| 运行时宿主     | [runtime-rpc.ts](../src/main/runtime/rpc/server/runtime-rpc.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 装配 `ServerAuthStore` 与 `ClusterControlPlane`，向 HTTP/WS 传输层注入鉴权与隧道处理器                         |
| 运行时宿主     | [ws-transport.ts](../src/main/runtime/rpc/transports/websocket/ws-transport.ts) / [node-websocket-lifecycle.ts](../src/main/runtime/rpc/transports/websocket/node-websocket-lifecycle.ts) / [static-web-client-handler.ts](../src/main/runtime/rpc/transports/websocket/static-web-client-handler.ts)                                                                                                                                                                                                                                       | 单端口复用 HTTP API、静态白名单 Web 资源与多路 WebSocket Upgrade 分发                                          |
| 认证与引导     | [server-auth-http-handler.ts](../src/main/server-first/server-auth-http-handler.ts) / [server-auth-request.ts](../src/main/server-first/server-auth-request.ts)                                                                                                                                                                                                                                                                                                                                                                             | 处理 `/api/health`、`/api/server-auth/*`，提取 Cookie/Bearer、推导 `ws(s)://` 端点并限流 64 KiB JSON 请求体    |
| 认证与引导     | [server-auth-store.ts](../src/main/server-first/server-auth-store.ts) / [server-auth-crypto.ts](../src/main/server-first/server-auth-crypto.ts) / [server-auth-persistence.ts](../src/main/server-first/server-auth-persistence.ts)                                                                                                                                                                                                                                                                                                         | 管理员 `scrypt` 密码学校验、30 天会话生命周期与 `server-auth.json` (`0600`) 原子持久化                         |
| 集群控制面     | [cluster-control-plane.ts](../src/main/server-first/cluster/cluster-control-plane.ts) / [cluster-types.ts](../src/main/server-first/cluster/cluster-types.ts)                                                                                                                                                                                                                                                                                                                                                                               | 集群控制面总控、30s Master 内置遥测循环、单节点/广播作业调度与异步完成等待                                     |
| 集群控制面     | [cluster-http-handler.ts](../src/main/server-first/cluster/cluster-http-handler.ts) / [cluster-public-http.ts](../src/main/server-first/cluster/cluster-public-http.ts) / [cluster-schedule-http.ts](../src/main/server-first/cluster/cluster-schedule-http.ts)                                                                                                                                                                                                                                                                             | 鉴权集群 API、公开接入/脚本/清单分发路由、项目池 CRUD 与调度执行路由                                           |
| 集群控制面     | [cluster-scheduler.ts](../src/main/server-first/cluster/cluster-scheduler.ts) / [cluster-join-script.ts](../src/main/server-first/cluster/cluster-join-script.ts)                                                                                                                                                                                                                                                                                                                                                                           | K8s 风格两阶段调度评分引擎、`/join.sh` 脚本渲染与 Worker 源码 SHA-256 清单加载                                 |
| 集群控制面     | [cluster-tunnel-gateway.ts](../src/main/server-first/cluster/cluster-tunnel-gateway.ts) / [cluster-tunnel-protocol.ts](../src/main/server-first/cluster/cluster-tunnel-protocol.ts)                                                                                                                                                                                                                                                                                                                                                         | Worker 反向隧道网关（`hello` / `heartbeat` / `job.*` / `rpc.*` 协议帧、15s 巡检与 45s 过期清理）               |
| 集群持久化     | [cluster-store.ts](../src/main/server-first/cluster/cluster-store.ts) / [cluster-store-persistence.ts](../src/main/server-first/cluster/cluster-store-persistence.ts) / [cluster-token-store.ts](../src/main/server-first/cluster/cluster-token-store.ts) / [cluster-job-store.ts](../src/main/server-first/cluster/cluster-job-store.ts)                                                                                                                                                                                                   | `cluster-state.json` (`0600`) 原子存储、Join/Worker Token 哈希管理与内存 120 条作业日志缓冲                    |
| 本机探针与执行 | [cluster-host-probe.ts](../src/main/server-first/cluster/cluster-host-probe.ts) / [cluster-host-metrics.ts](../src/main/server-first/cluster/cluster-host-metrics.ts) / [cluster-job-runner.ts](../src/main/server-first/cluster/cluster-job-runner.ts) / [cluster-agent-catalog.ts](../src/main/server-first/cluster/cluster-agent-catalog.ts)                                                                                                                                                                                             | Master 内置节点 CPU/内存/磁盘遥测、20 款 Agent CLI 目录定义与本机 CLI/Worktree 执行器                          |
| 独立 Worker    | [mmp-worker.mjs](../deploy/server-first/worker/mmp-worker.mjs) / [mmp-worker-jobs.mjs](../deploy/server-first/worker/mmp-worker-jobs.mjs)                                                                                                                                                                                                                                                                                                                                                                                                   | 零外部依赖独立探针（Node 22+）：注册落盘、反向 WS 重连、遥测采集、CLI/Git/自更新作业及可选 loopback 运行时桥接 |
| Web 引导层     | [main.tsx](../src/renderer/src/web/main.tsx) / [server-auth-client.ts](../src/renderer/src/web/server-first/server-auth-client.ts) / [server-bootstrap.ts](../src/renderer/src/web/server-first/server-bootstrap.ts) / [ServerAuthGate.tsx](../src/renderer/src/web/server-first/ServerAuthGate.tsx) / [ServerBootstrapError.tsx](../src/renderer/src/web/server-first/ServerBootstrapError.tsx)                                                                                                                                            | 浏览器启动状态机、登录/初始化门控与运行时自动引导                                                              |
| Web 集群 UI    | [cluster-client.ts](../src/renderer/src/web/server-first/cluster-client.ts) / [ClusterPage.tsx](../src/renderer/src/components/cluster/ClusterPage.tsx) / [ClusterNodeCard.tsx](../src/renderer/src/components/cluster/ClusterNodeCard.tsx) / [ClusterResourceTiles.tsx](../src/renderer/src/components/cluster/ClusterResourceTiles.tsx) / [ClusterNodeFooterBar.tsx](../src/renderer/src/components/cluster/ClusterNodeFooterBar.tsx)                                                                                                     | 集群状态轮询、KPI 概览、单节点高密度 CPU/内存/磁盘监控卡片与标签/仓库明细                                      |
| Web 集群 UI    | [ClusterJoinNodeDialog.tsx](../src/renderer/src/components/cluster/ClusterJoinNodeDialog.tsx) / [ClusterAgentProvisionDialog.tsx](../src/renderer/src/components/cluster/ClusterAgentProvisionDialog.tsx) / [ClusterWorkspaceSchedulerPanel.tsx](../src/renderer/src/components/cluster/ClusterWorkspaceSchedulerPanel.tsx) / [ClusterComposerSwitch.tsx](../src/renderer/src/components/cluster/ClusterComposerSwitch.tsx) / [ClusterProjectsAndJobsSection.tsx](../src/renderer/src/components/cluster/ClusterProjectsAndJobsSection.tsx) | 节点接入命令生成、单节点/全集群 CLI 与自更新弹窗、调度预览/创建面板、项目池与实时作业日志视图                  |

### 数据持久化布局

| 位置                                             | 路径                                                            | 权限 / 生命周期          | 持久化内容                                                                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Master (`MMP_DATA_DIR` / `/data`)                | `server-auth.json`                                              | `0600` 原子写入          | 管理员用户名、`scrypt` 盐与哈希、活跃会话 SHA-256 `tokenHash` 与过期时间（上限 64 条）                                                          |
| Master (`MMP_DATA_DIR` / `/data`)                | `cluster-state.json`                                            | `0600` 原子写入          | `master-local` 配置（名称/标签/`cordoned`）、已注册 Worker 列表与 `tokenHash`、Join Token（`tokenHash`/TTL/`singleUse`）、集群项目池 `projects` |
| Master (`MMP_DATA_DIR` / `/data`)                | `cluster-repos/<slug>/` 与 `cluster-worktrees/<slug>/<branch>/` | 持久目录                 | Master 内置节点缓存的 Git 仓库与独立 Worktree                                                                                                   |
| Master 宿主机（Docker 安装）                     | `/opt/mmp-master/master.env`                                    | `0600`（`umask 077`）    | `install-master.sh` 生成的服务环境变量与初始管理员密码                                                                                          |
| Master 进程内存                                  | `liveStatus` / `liveTelemetry` / `ClusterJobStore`              | 瞬态（重启清空）         | 实时在线态、最新遥测快照、最近 120 条作业及每条最多 250 行日志                                                                                  |
| Worker (`MMP_WORKER_DATA_DIR` / `~/.mmp-worker`) | `worker-config.json`                                            | `0600` 原子写入          | `masterUrl`、`tunnelUrl`、`workerId`、`workerToken`、`name`、`joinedAt`                                                                         |
| Worker (`MMP_WORKER_DATA_DIR` / `~/.mmp-worker`) | `mmp-worker.mjs` / `mmp-worker-jobs.mjs` / `run-worker.sh`      | `0755` / `0644` / `0755` | 探针程序、作业模块与捕获退出码 `75` 的自更新看门狗包装器（附 `worker.pid`、`worker.log`）                                                       |
| Worker (`MMP_WORKER_DATA_DIR` / `~/.mmp-worker`) | `cluster-repos/<slug>/` 与 `cluster-worktrees/<slug>/<branch>/` | 持久目录                 | Worker 本地缓存的 Git 仓库与隔离工作树（开启 `--orcad-entry` 时另含 `runtime/`）                                                                |

---

## 5. 安全模型与当前演进边界

### 5.1 安全模型（已落地机制）

1. **零明文落盘与防时序侧信道**：
   - 管理员密码采用 16 字节随机盐 + `scryptSync`（64 字节密钥）；登录路径强制先执行 `scrypt` 再以 `timingSafeEqual` 比对用户名与密码摘要，防止通过响应耗时枚举账号。
   - 会话令牌（32 字节随机）、Join Token（`mmp_join_` + 24 字节随机）和 Worker 长期令牌（`mmp_wk_` + 32 字节随机）在 Master 侧均仅保存 SHA-256 哈希，且校验全程使用 `timingSafeHexEqual`。
   - Join Token 支持设置有效期（5 分钟至 30 天，默认 24 小时）、单次使用（`singleUse`）与随时吊销（`DELETE /api/cluster/join-tokens/:id`）。
2. **最小权限原子写入与请求边界保护**：
   - 所有凭证与状态文件（`server-auth.json`、`cluster-state.json`、`worker-config.json`）均以随机临时文件 + `0o600` + `renameSync` 原子落盘，避免半写损坏或同机越权读取。
   - 会话 Cookie 启用 `HttpOnly`、`SameSite=Lax`，在 HTTPS / `X-Forwarded-Proto: https` 环境下自动启用 `Secure`；所有 API 响应附加 `Cache-Control: no-store` 与 `X-Content-Type-Options: nosniff`；JSON 请求体硬限制 `64 KiB`（超限返回 `413` 并断开连接）。
   - Git 仓库 URL 严格过滤前导 `-` 与控制字符，所有目录 slug 与分支名均经过白名单字符清洗，防止参数注入与目录穿越；容器镜像均以非 root 用户 `node` 运行。
3. **Cordon 控制面隔离与出站反连收敛攻击面**：
   - Worker 仅通过出站 WebSocket 接入，无需在算力机开放任何入站端口或托管 SSH 私钥。
   - 推荐在多节点生产部署时对 `master-local` 开启 `Cordon`（`install-master.sh --cordon` 或 UI「暂停调度」），将 Master 隔离为纯控制面/认证网关/隧道汇聚点，避免编码 Agent 与构建任务争抢控制面资源或带来侧向风险。
4. **SHA-256 校验自更新**：
   - Worker 执行 `worker-self-update` 时会先拉取 `/api/cluster/worker-manifest`，再分别对下载的 `mmp-worker.mjs` 与 `mmp-worker-jobs.mjs` 计算 SHA-256 并与清单严格比对；任一校验失败即中止更新，不覆盖磁盘上正在运行的探针。

### 5.2 当前演进边界（现状说明）

为确保架构文档与代码现状严格一致，以下能力边界仍在持续演进中：

1. **远端 Worker 交互式 PTY / Agent 会话穿透**：
   - 底层协议与网关均已预留完整通道：`ClusterTunnelGateway` 已实现 `/api/cluster/workers/:id/rpc` 的会话鉴权与双向 `rpc.open` / `rpc.frame` / `rpc.close` 多路复用代理，`mmp-worker.mjs` 也已支持通过 `--orcad-entry` 拉起本地 loopback（`127.0.0.1:17620`）运行时进入 `runtimeBridge: "full"` 模式。
   - 但默认通过 `/join.sh` 接入的轻量探针以 `probe-only` 模式运行，主要负责遥测上报、20 款 CLI 远程安装/升级、探针自更新与 Git Worktree 水合。当前浏览器端调度远端 Worker 创建好独立 Worktree 后，仍会导航至集群管理页查看节点与工作树状态，尚未在前端工作台直接通过 `/api/cluster/workers/:id/rpc` 挂载远端 Worker 的交互式 PTY 终端与编码 Agent 会话。
2. **`/join.sh` 系统服务守护与运行时自动安装加固**：
   - 当前 [cluster-join-script.ts](../src/main/server-first/cluster/cluster-join-script.ts) 生成的 `/join.sh` 要求目标宿主机预先安装 Node.js 22+（缺失或版本不足时报错退出），后台驻留采用 `nohup run-worker.sh &` + `worker.pid` 方式，在宿主机重启后不会自动恢复（Docker Worker 可依赖 `--restart always` 自动拉起）。
   - 后续加固方向包括：为 `/join.sh` 增加 Linux `systemd` / macOS `launchd` 持久化服务注册与卸载选项，以及在无 Node.js 22+ 环境下的受控运行时自动安装或独立二进制分发。
3. **作业历史持久化与更新包离线签名**：
   - 当前 `ClusterJobStore` 仅驻留 Master 内存（最多 120 条作业 / 每条 250 行日志），Master 进程重启后历史任务日志不保留。
   - 探针自更新当前依靠 SHA-256 摘要校验完整性，并依赖生产环境的 HTTPS/WSS 反向代理（如 Caddy）保障传输与来源可信；若需防范 Master 被攻破后的供应链篡改，后续可进一步叠加 Ed25519 非对称离线签名校验。
