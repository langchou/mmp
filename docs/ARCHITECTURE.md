# MMP 系统架构文档

**MMP** 是一个自托管、Server-First、无条件零遥测的多主机编码 Agent 协同工作台。用户通过单入口 Web 工作台（桌面浏览器与 `<768px` 移动端自适应抽屉视图）直连 **MMP Master 控制平面**，统一纳管分布在不同网络环境（公网云主机、内网服务器、本地 Mac/Linux 工作站、Docker 容器）的 **Probe Worker** 节点，提供 **实时 SSE 事件推送**、**20 款编码 Agent CLI 远程下发与升级**、**Ed25519 签名自更新**、**K8s 风格非阻塞自动工作区调度**，以及基于反向隧道与本地 `orcad` 运行时桥接的 **远端 Worker 交互式 PTY 终端与编码 Agent 会话穿透**。

---

## 1. 总体系统架构与网络拓扑

MMP 采用 **控制平面集中化（Master） + 算力平面去中心化（Reverse-Tunnel Workers）** 的架构：

- **统一单端口入口（HTTP(S) / SSE / WSS）**：Master 默认监听 `0.0.0.0:7620`（生产环境推荐前置 Caddy / Nginx / Traefik 终止 TLS，并通过 `MMP_TRUST_PROXY` 显式控制可信反代网段后解析 `X-Forwarded-Proto`、`X-Forwarded-Host` 与 `X-Forwarded-For`），同一端口承载 Obsidian Glass Web 静态资源、Server-First 认证与在线改密 API、集群管理 API、实时 SSE 事件流（`GET /api/cluster/events`）、Master/远端 Worker 运行时 E2EE WebSocket RPC，以及 Worker 反向隧道。
- **零入站端口反向隧道与全桥接穿透**：位于 NAT / 防火墙之后的 Worker 节点无需公网 IP、无需开放入站端口、无需配置 SSH，仅需主动发起出站 `ws(s)://<master>/api/cluster/worker-tunnel` 长连接即可接入集群。启用 `full` 运行时桥接模式（`--mode auto|full`，自动按需拉取 Master 分发的 `orcad` 运行时包与锚定 Node `v24.22.3`）后，Worker 在本地回环拉起受限 `orcad` 运行时，浏览器即可经 `/api/cluster/workers/:id/rpc` 多路复用隧道直连远端交互式 PTY 终端与编码 Agent 会话。
- **内置节点与控制面隔离**：Master 启动时自动注册内置本机节点 `master-local`（单机开箱即用），也可随时对其执行 `Cordon`（暂停调度），将 Master 严格隔离为纯控制面、认证网关与隧道汇聚节点。
- **无条件零遥测（Zero Telemetry）**：在源码层永久锁死 `TELEMETRY_ENABLED = false`（[src/main/telemetry/client.ts](../src/main/telemetry/client.ts)），不初始化 PostHog、不向任何外部服务器发送分析事件或崩溃上报，设置页不暴露任何可开启的遥测开关。

```mermaid
flowchart LR
  subgraph Clients["客户端接入层 (Obsidian Glass Web & Mobile <768px)"]
    DesktopWeb["桌面浏览器 (MMP Workbench · 多主机 WebRuntimeClient 池)"]
    MobileWeb["移动端 Web (<768px 响应式抽屉 / 全宽内容区)"]
  end

  subgraph Edge["可选反向代理层 (受 MMP_TRUST_PROXY 约束)"]
    Proxy["Caddy / Nginx (HTTPS / WSS / SSE 透传)"]
  end

  subgraph Master["MMP Master 控制平面 (mmp-serve.mjs -> orcad.js :7620)"]
    HttpGate["HTTP / SSE 路由器 (static-web-client-handler + server-auth-http-handler)"]
    AuthGate["Auth / Rate-Limit / CSRF Gate (异步 scrypt + 429 滑窗 + 403/415 CSRF + /password)"]
    AutoBoot["Multi-Host Bootstrap (/api/server-auth/bootstrap & /nodes/:id/bootstrap)"]
    RuntimeWSS["Runtime RPC WebSocket (Master E2EE WSS + /workers/:id/rpc 代理)"]
    ClusterStore["Cluster Store + 异步有界 Job 持久化 (cluster-state.json + cluster-jobs/)"]
    SsePush["实时事件流 (GET /api/cluster/events SSE + 25s keepalive)"]
    Scheduler["K8s 风格调度器 (selectNodeForWorkspace + async: true 202 派发)"]
    Dist["Ed25519 签名分发器 (/join.sh + worker-manifest + orcad-manifest / bundle)"]
    TunnelGW["Reverse Tunnel Gateway (/api/cluster/worker-tunnel + FIFO RPC Mux)"]
    BuiltinNode["Built-in Local Node (master-local · 支持 Cordon 隔离)"]
  end

  subgraph Workers["NAT 后算力节点层 (systemd / launchd / Docker Workers)"]
    subgraph W1["宿主机 Worker (macOS launchd / Linux systemd + mmp-workerctl)"]
      W1Agent["mmp-worker.mjs (出站 WS 隧道 + arraybuffer 同步 FIFO 帧转发)"]
      W1Runtime["本地回环 orcad (127.0.0.1 /api/worker-runtime/bootstrap · Node v24.22.3)"]
      W1Work["资源遥测 / 20 款 Agent CLI / Git Worktree / Ed25519 校验自更新 (exit 75)"]
    end

    subgraph W2["Docker Worker (Dockerfile.worker · /app/worker-seed -> /data/agent)"]
      W2Agent["mmp-worker.mjs (隔离容器算力 · --read-only rootfs 兼容)"]
      W2Work["遥测 / CLI 下发 / Git Worktree / /data/agent 自更新持久化"]
    end
  end

  DesktopWeb <-->|"HTTP(S) / SSE / WSS"| Proxy
  MobileWeb <-->|"HTTP(S) / SSE / WSS"| Proxy
  Proxy <-->|"HTTP / SSE"| HttpGate
  Proxy <-->|"WS Upgrade (Master & Worker RPC)"| RuntimeWSS

  HttpGate --> AuthGate
  AuthGate --> AutoBoot
  AutoBoot -.->|"签发 Master / 远端 Worker 配对 Offer"| RuntimeWSS
  HttpGate --> ClusterStore
  HttpGate --> SsePush
  HttpGate --> Scheduler
  HttpGate --> Dist
  ClusterStore --> SsePush
  Scheduler --> ClusterStore
  Scheduler -->|"本机作业"| BuiltinNode
  Scheduler -->|"远程作业分发"| TunnelGW
  RuntimeWSS <-->|"rpc.open / rpc.frame / rpc.close"| TunnelGW
  TunnelGW <--> ClusterStore

  W1Agent -->|"出站 WS 反向隧道 (/api/cluster/worker-tunnel)"| TunnelGW
  W2Agent -->|"出站 WS 反向隧道 (/api/cluster/worker-tunnel)"| TunnelGW
  W1Agent -.->|"拉取 /join.sh、Ed25519 清单与 orcad-bundle.tar.gz"| Dist
  W2Agent -.->|"拉取 Ed25519 签名更新包"| Dist

  W1Agent <-->|"127.0.0.1 回环 WS + Secret Bootstrap"| W1Runtime
  W1Agent --- W1Work
  W2Agent --- W2Work
```

### 关键 HTTP、SSE 与 WebSocket 路由总览

| 路径                                         | 方法 / 协议           | 鉴权与防护                             | 职责说明                                                                                              |
| -------------------------------------------- | --------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/`、`/web-index.html`、`/assets/*`          | `GET / HEAD`          | 公开（静态白名单）                     | 托管 MMP Obsidian Glass Web 前端资源（异步清单加载，防路径穿越）                                      |
| `/api/health`                                | `GET / HEAD`          | 公开                                   | 健康检查，返回 `{ ok, mode: "server-first", runtimeId, serverName }`                                  |
| `/api/server-auth/status`                    | `GET / HEAD`          | 可选会话                               | 查询初始化态、登录态、开发免登开关、用户名与服务器名称                                                |
| `/api/server-auth/setup`                     | `POST`                | 未初始化开放 + 滑窗限流 `429`          | 创建唯一管理员账号（异步有界 `scrypt`）并签发首枚 `HttpOnly` 会话                                     |
| `/api/server-auth/login`                     | `POST`                | 凭证 + 滑窗限流 `429` / 指数退避       | 校验管理员凭证，签发 `HttpOnly` Cookie 与 `token`（先限流后 `scrypt`）                                |
| `/api/server-auth/password`                  | `POST`                | 会话 + 限流 `429` + Cookie CSRF        | 在线校验当前密码并原子轮换新密码，立即吊销全部其他并发会话并刷新当前会话                              |
| `/api/server-auth/logout`                    | `POST`                | 会话 + Cookie CSRF                     | 吊销当前会话并清除 Cookie（`Max-Age=0`）                                                              |
| `/api/server-auth/bootstrap`                 | `POST`                | 会话 + Cookie CSRF                     | 依据 `MMP_PUBLIC_URL` / 受信任 `X-Forwarded-*` 推导 `ws(s)://` 并签发 Master `scope: "runtime"` Offer |
| `/join.sh`                                   | `GET / HEAD`          | 公开                                   | 动态渲染 POSIX Worker 安装/运维脚本（支持 `--service`、`--mode`、`--signing-pubkey`、`--status` 等）  |
| `/api/cluster/worker-manifest`               | `GET / HEAD`          | 公开                                   | 返回 Worker 版本、`sha256`、`jobsSha256`、下载地址及 Ed25519 签名元数据（`offline` 或 `master` 模式） |
| `/api/cluster/worker-agent.mjs`              | `GET / HEAD`          | 公开                                   | 分发 `mmp-worker.mjs`（附 `X-MMP-Worker-Version` / `X-MMP-Worker-SHA256`）                            |
| `/api/cluster/worker-jobs.mjs`               | `GET / HEAD`          | 公开                                   | 分发 `mmp-worker-jobs.mjs`（附版本与 SHA-256 响应头）                                                 |
| `/api/cluster/orcad-manifest`                | `GET / HEAD`          | 公开                                   | 返回指定 `target` 的 `orcad` 运行时包版本、SHA-256 及锚定 Node `v24.22.3` 校验元数据                  |
| `/api/cluster/orcad-bundle.tar.gz`           | `GET / HEAD`          | 公开                                   | 流式分发预打包或按需从 `out/orcad-template` 组装的 `orcad` 运行时归档（支持全桥接自举）               |
| `/api/cluster/join`                          | `POST`                | Join Token + 滑窗限流 `429`            | 用一次性或限时 Join Token 换取 `workerId`、`workerToken`、`tunnelUrl` 及 Master Ed25519 公钥          |
| `/api/cluster/overview`                      | `GET`                 | 会话 Cookie / Bearer                   | 聚合集群节点、实时遥测、项目池、活跃令牌、最近作业与 20 款 Agent CLI 目录                             |
| `/api/cluster/events`                        | `GET`                 | 会话 Cookie / Bearer                   | `text/event-stream` 实时推送 `snapshot` / `overview` / `job` / `job-log` 与 25s `: keepalive`         |
| `/api/cluster/join-tokens`、`/:id`           | `GET / POST / DELETE` | 会话 + Cookie CSRF                     | 查询、签发（生成 `curl` 与 `docker` 命令）或立即吊销 Worker Join Token                                |
| `/api/cluster/nodes/:id`                     | `PATCH / DELETE`      | 会话 + Cookie CSRF                     | 更新节点名称 / 标签 / `cordoned` 状态，或移除 Worker（内置 `master-local` 禁止删除）                  |
| `/api/cluster/nodes/:id/bootstrap`           | `POST`                | 会话 + Cookie CSRF                     | 经反向隧道向在线 `full` 桥接 Worker 申请运行时配对 Offer，重写端点为 `/api/cluster/workers/:id/rpc`   |
| `/api/cluster/nodes/:id/jobs`                | `POST`                | 会话 + Cookie CSRF                     | 向指定节点派发 `cli-install` / `cli-upgrade` / `cli-upgrade-all` / `worker-self-update`（返回 `202`） |
| `/api/cluster/jobs/broadcast`                | `POST`                | 会话 + Cookie CSRF                     | 向全部在线节点（或指定 `nodeIds`）广播作业并返回 `jobs` 与 `skipped` 明细（返回 `202`）               |
| `/api/cluster/jobs`、`/api/cluster/jobs/:id` | `GET`                 | 会话 Cookie / Bearer                   | 查询持久化的最近 50 条作业列表（磁盘上限 120 条）或单条作业详情与完整日志                             |
| `/api/cluster/projects`、`/:id`              | `GET / POST / DELETE` | 会话 + Cookie CSRF                     | 管理集群共享 Git 项目池（名称、默认分支、必需标签、首选 CLI）                                         |
| `/api/cluster/schedule`                      | `POST`                | 会话 + Cookie CSRF                     | 预览评分（`execute: false`）、同步水合（`execute: true`）或非阻塞异步派发（`async: true` 返回 `202`） |
| `/api/cluster/worker-tunnel`                 | `WS Upgrade`          | 首帧 `hello` 凭证                      | Worker 出站反向隧道（16 MiB 单帧上限、心跳、作业分发、`rpc.*` 双向多路复用与 `rpc.bootstrap`）        |
| `/api/cluster/workers/:id/rpc`               | `WS Upgrade`          | 会话 Cookie / Bearer                   | 浏览器直连远端 `full` 桥接 Worker 本地 `orcad` 的 E2EE 双向 RPC 代理（支持交互式 PTY 与 Agent 会话）  |
| Worker 本地 `/api/worker-runtime/health`     | `GET / HEAD`          | 仅 `127.0.0.1` + `x-mmp-worker-secret` | Worker 探针检查本地回环 `orcad` 运行时就绪状态与 `runtimeId`                                          |
| Worker 本地 `/api/worker-runtime/bootstrap`  | `POST`                | 仅 `127.0.0.1` + `x-mmp-worker-secret` | Worker 探针向本地回环 `orcad` 签发短期（5 分钟 TTL）运行时配对 Offer                                  |

---

## 2. Server-First 认证、安全边界与多主机运行时引导时序

MMP 将 **Web 身份鉴权**、**在线密码轮换**、**Master 自动引导** 以及 **远端 Full-Bridge Worker 自动挂载** 串联为统一闭环。浏览器只需完成一次管理员登录，即可在 `WebRoot`（[src/renderer/src/web/main.tsx](../src/renderer/src/web/main.tsx)）中同时建立到 Master 运行时和所有在线 `full` 桥接 Worker 的多主机 `WebRuntimeClient` 连接池。

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (WebRoot / ServerAuthGate / Multi-Host Pool)
  participant H as Master HTTP (server-auth-http-handler + RateLimiter + CSRF)
  participant S as ServerAuthStore (server-auth.json · 异步 scrypt)
  participant R as Master Runtime RPC (OrcaRuntimeRpcServer / WSS)
  participant W as Remote Full-Bridge Worker (Tunnel + 127.0.0.1 orcad)

  B->>H: GET / & GET /api/server-auth/status (携带 Cookie)
  H->>S: authenticate(extractSessionTokens)
  H-->>B: 200 OK { enabled: true, initialized, authenticated, devAutoAuth, username, serverName }

  alt 首次初始化 (initialized = false) 或未登录 (authenticated = false)
    B->>H: POST /api/server-auth/setup 或 /login (Content-Type: application/json)
    H->>H: resolveClientIp(MMP_TRUST_PROXY) -> SlidingWindowRateLimiter (超限返回 429 + Retry-After)
    H->>S: 异步有界 scrypt (并发上限 4) + timingSafeEqual -> 原子写入 server-auth.json (0600)
    H-->>B: 200/201 + Set-Cookie (mmp_server_session, HttpOnly, SameSite=Lax, HTTPS 自动 Secure)
  end

  opt 在线修改管理员密码 (AppRail 账户菜单 / Settings -> ServerPasswordDialog)
    B->>H: POST /api/server-auth/password { currentPassword, newPassword }
    H->>H: Cookie CSRF 校验 (Origin / Sec-Fetch-Site -> 403) + JSON 校验 (415) + 限流 (429)
    H->>S: 校验旧密码 -> 原子落盘新哈希 -> 吊销全部其他并发会话并签发新 Cookie
    H-->>B: 200 OK { ok: true, revokedSessions, token } + Set-Cookie
  end

  B->>H: POST /api/server-auth/bootstrap (Cookie / Bearer)
  H->>H: deriveServerFirstWsEndpoint(MMP_PUBLIC_URL / 受信任 X-Forwarded-* / Host)
  H->>R: mintPairingOffer(address, name, scope="runtime", reach)
  H-->>B: 200 OK { ok: true, offerUrl, endpoint, serverName }
  B->>R: WebSocket Upgrade (ws:// 或 wss:// endpoint) + E2EE 握手

  opt 自动同步在线 Full-Bridge 远端 Worker (useClusterWorkerRuntimeSync)
    B->>H: POST /api/cluster/nodes/:id/bootstrap (Cookie)
    H->>W: 经反向隧道发送 rpc.bootstrap (clientName, endpoint)
    W->>W: 127.0.0.1 POST /api/worker-runtime/bootstrap (x-mmp-worker-secret)
    W-->>H: 返回本地 orcad 配对 Offer (offerUrl, runtimeId)
    H-->>B: 200 OK { offerUrl (端点重写为 ws(s)://<master>/api/cluster/workers/:id/rpc), runtimeId }
    B->>W: WebSocket Upgrade (/api/cluster/workers/:id/rpc) + E2EE 握手 (经反向隧道 FIFO 透传)
  end
```

### 认证、限流与引导实现细节

1. **双通道令牌与严格边界校验**：后端同时接受 `Authorization: Bearer <token>` 与 `Cookie: mmp_server_session=<token>`。对使用 Cookie 鉴权的变更请求（`POST` / `PUT` / `PATCH` / `DELETE`），`validateCookieMutationCsrf` 强制校验 `Origin`（匹配当前派生源或 `MMP_PUBLIC_URL`）与 `Sec-Fetch-Site != cross-site`，违规立即返回 `403 csrf_origin_mismatch`；所有 JSON 变更接口统一在 `readJsonObjectBody` 强制校验 `Content-Type: application/json`（否则返回 `415 unsupported_media_type`）及 `64 KiB` 请求体上限（`413`）。
2. **受控反代信任（`MMP_TRUST_PROXY`）与滑窗限流**：默认 `MMP_TRUST_PROXY=loopback`（支持 `none`、`private`、`all` 及自定义 IP/CIDR 列表）。仅当 TCP 对端命中可信代理白名单时才采信 `X-Forwarded-For`、`X-Forwarded-Proto` 与 `X-Forwarded-Host`，防止公网直连伪造源 IP 绕过限流或污染 `/join.sh` 与 `Secure` Cookie 属性。`/setup`、`/login`、`/password`（默认 60s 10 次 / 连续失败 5 次触发 30s 起指数退避至 15 分钟）和 `/api/cluster/join`（默认 60s 20 次 / 连续失败 10 次锁定）在执行 `scrypt` 之前即拦截并返回 `429` + `Retry-After`，滑窗表采用 `2048` 槽位有界 LRU 防内存耗尽。
3. **非阻塞密码学与在线改密**：[server-auth-crypto.ts](../src/main/server-first/server-auth-crypto.ts) 使用异步 `crypto.scrypt` 并以信号量限制最大并发为 `4`，避免高频登录阻塞 `orcad` 事件循环；`POST /api/server-auth/password` 支持登录后在线轮换管理员密码，原子落盘新盐与哈希的同时吊销所有其他设备会话，仅刷新调用者自身 Cookie。
4. **开发免登与 UI 联动**：当本机回环启动 `--dev-auto-auth`（默认拒绝绑定非回环地址）时，`__MMP_SERVER_AUTH__` 响应态自动隐藏 `AppRail` 账户菜单与帮助菜单中的「退出登录」及「修改管理员密码」入口，并保留「重新连接运行时」与「切换配对模式」兜底操作。

---

## 3. Worker 接入守护、实时 SSE、异步调度、远端 PTY 穿透与 Ed25519 自更新时序

下图呈现 Worker 从 **一键守护接入 -> 反向隧道与实时 SSE 推送 -> 异步非阻塞调度与远端 PTY 穿透 -> Ed25519 签名校验自更新** 的完整生产生命周期。

```mermaid
sequenceDiagram
  autonumber
  participant A as Admin (Obsidian Workbench / ClusterPage)
  participant M as Master Control Plane (HTTP + SSE + Scheduler + JobPersistence)
  participant G as ClusterTunnelGateway (/worker-tunnel & /workers/:id/rpc)
  participant W as Worker (systemd/launchd/Docker + mmp-worker.mjs + local orcad)

  rect rgba(59, 130, 246, 0.08)
    Note over A,W: 阶段 1 · Join Token 签发、运行时自举与系统服务守护安装
    A->>M: POST /api/cluster/join-tokens { label, defaultLabels, ttlSeconds, singleUse }
    M-->>A: 201 Created { token: "mmp_join_...", commands: { curlCommand, dockerCommand } }
    W->>M: GET /join.sh (--service auto|system|user|none --mode auto|full|probe-only --signing-pubkey)
    M-->>W: POSIX 安装脚本 (发现或自动下载校验 Node v24.22.3 至 $DATA_DIR/node)
    W->>M: GET /api/cluster/worker-manifest & worker-agent.mjs & worker-jobs.mjs
    W->>W: 校验双文件 SHA-256，落盘至 $DATA_DIR，生成 run-worker.sh 与 mmp-workerctl
    W->>M: POST /api/cluster/join (MMP_JOIN_TOKEN 环境变量传入，零 argv 泄露，受 429 限流)
    M-->>W: 201 Created { workerId, workerToken, tunnelUrl, publicKey (Ed25519) }
    W->>W: 原子写入 worker-config.json (0600，固定 --signing-pubkey 或 TOFU 锚定 publicKey)
    W->>W: 注册 systemd (SuccessExitStatus=0 75) / launchd (KeepAlive) / nohup，full 模式拉取 orcad-bundle.tar.gz
  end

  rect rgba(16, 185, 129, 0.08)
    Note over A,W: 阶段 2 · 反向隧道建连、心跳遥测与实时 SSE 推送
    A->>M: GET /api/cluster/events (Accept: text/event-stream)
    M-->>A: event: snapshot (完整节点/项目/令牌/作业快照) + 每 25s : keepalive
    W->>G: 出站 WebSocket Upgrade (/api/cluster/worker-tunnel) + hello { workerId, workerToken, runtimeBridge }
    G->>M: 校验 SHA-256(workerToken)，置 status=online，广播 SSE event: overview
    loop 每 10s (响应 Master 15s 巡检 ping，超 45s 判 offline)
      W->>G: heartbeat { agentVersion, runtimeBridge, telemetry }
      G->>M: 更新 liveTelemetry 并向 SSE 订阅者推送增量更新 (断线 <1s 内立即失败在途作业)
    end
  end

  rect rgba(245, 158, 11, 0.08)
    Note over A,W: 阶段 3 · 非阻塞异步调度 (202) + 远端 Full-Bridge PTY / Agent 穿透
    A->>M: POST /api/cluster/schedule { projectId/gitUrl, requiredCli, execute: true, async: true }
    M->>M: selectNodeForWorkspace() + 创建持久化 Job (cluster-jobs/index.json)
    M-->>A: 202 Accepted { ok: true, async: true, decision, job } (零反代 504 超时)
    M->>G: 异步派发 cli-install (可选) + workspace-hydrate
    G->>W: job.dispatch -> git clone/fetch + git worktree add
    W-->>G: job.started -> job.log -> job.result { repoPath, worktreePath, telemetry }
    G->>M: 1s 合并写 logs/<id>.log + 终态立即刷盘，通过 SSE 推送 event: job-log / event: job
    A->>M: POST /api/cluster/nodes/:id/bootstrap -> 获取 /api/cluster/workers/:id/rpc Offer
    A->>W: 经 /api/cluster/workers/:id/rpc (arraybuffer 同步 FIFO 转发) 挂载仓库 (externalWorktreeVisibility="show") 并打开实时 PTY / Agent 会话
  end

  rect rgba(168, 85, 247, 0.08)
    Note over A,W: 阶段 4 · Ed25519 + SHA-256 校验自更新与退出码 75 无感重启
    A->>M: POST /api/cluster/nodes/:id/jobs { kind: "worker-self-update" }
    M->>G: 标记 status=updating，下发 worker-self-update
    W->>M: GET /api/cluster/worker-manifest + worker-agent.mjs + worker-jobs.mjs
    W->>W: 校验 Ed25519 签名 (对比 trustedSigningPublicKey) + 双文件 SHA-256，任一失败立即中止
    W->>W: 原子替换本地脚本 (Docker 写 /data/agent/) -> 回复 job.result -> 400ms 后 process.exit(75)
    Note over W: systemd (SuccessExitStatus=0 75) / launchd (KeepAlive) / run-worker.sh / Docker entrypoint 捕获 75 自动拉起新进程
    W->>G: 使用持久化 worker-config.json 重新建连，恢复 online 并上报新版本号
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

3. **CLI 缺失自动兜底与异步执行**：若当前所有在线且未 Cordon 的节点均未安装 `requiredCli`，调度器仍会选出最高分节点并标记 `needsCliInstall: true`；当 `execute: true` 且开启 `autoInstallMissingCli` 时自动在工作区水合前派发 `cli-install`。前端调度面板默认传 `async: true`，由 Master 立即返回 `202 Accepted` 并通过 SSE 实时流式回显克隆与安装日志，作业完成后调用 `openScheduledClusterWorkspace` 自动挂载仓库（设置 `externalWorktreeVisibility: 'show'`）、切换工作树并启动目标编码 Agent PTY 会话。

### 主机遥测与 20 款 Agent CLI 盘点

Master 内置节点（每 `30s`）与 Worker 探针（默认每 `10s`，可由 `MMP_WORKER_HEARTBEAT_MS` 配置，下限 `2s`）采集完全一致的 `ClusterNodeTelemetry` 结构：

- **CPU**：间隔 `200ms` 两次读取 `os.cpus()` 时间片计算实时 `cpuUsedPct`，并附带 `cpuCores` 与 1/5/15 分钟 Load Average（Windows 下 Load 为 `null`）。
- **真实可用内存**：macOS 解析 `vm_stat`（`Pages free + Pages inactive + Pages speculative` 乘以页大小），Linux 解析 `/proc/meminfo` 的 `MemAvailable`，其余环境回退 `os.freemem()`。
- **磁盘容量**：通过 `fs.promises.statfs` 探测数据目录所在挂载点的 `diskTotalBytes`、`diskFreeBytes` 与 `diskUsedBytes`。
- **20 款编码 Agent CLI 目录**：覆盖 3 款主力（`claude`、`codex`、`antigravity`/`agy`）与 17 款生态 CLI（`opencode`、`cursor`、`copilot`、`kimi`、`goose`、`qwen-code`、`codebuddy`、`dsh`、`kilo`、`droid`、`cline`、`aug`、`grok`、`kiro`、`hermes`、`devin`、`mimo-code`），在 `PATH` 及常见用户安装路径（`~/.local/bin`、`~/.npm-global/bin`、`~/.bun/bin`、`~/.cargo/bin`、`/opt/homebrew/bin` 等）检索可执行文件并提取 SemVer 版本号。

---

## 4. 代码模块与数据持久化映射

下图展示 Obsidian Glass 前端、Master 控制面与安全边界、独立零依赖 Worker 探针以及磁盘持久化状态之间的完整模块依赖。

```mermaid
flowchart TD
  subgraph DeployLayer["部署启动、签名与探针层 (deploy/server-first)"]
    ServeLauncher["mmp-serve.mjs + mmp-serve-config.mjs + sign-worker-bundle.mjs"]
    DeployScripts["install-master.sh / deploy-master-ssh.sh / Dockerfile / Dockerfile.worker"]
    WorkerRuntime["worker/mmp-worker.mjs + worker/mmp-worker-jobs.mjs"]
  end

  subgraph FrontendLayer["Obsidian Glass Web 前端层 (src/renderer/src)"]
    WebMain["web/main.tsx + app-shell/AppWorkspaceShell.tsx (<768px 响应式抽屉)"]
    AuthUI["web/server-first/ (ServerAuthGate / ServerPasswordDialog / server-bootstrap)"]
    RuntimeSync["web/server-first/ (cluster-worker-runtime-sync / cluster-scheduled-workspace-open)"]
    ClusterClient["web/server-first/cluster-client.ts (共享 SSE EventSource + 降级轮询)"]
    ClusterUI["components/cluster/ + components/app-rail/ (ClusterPage / JoinTokens / AccountMenu)"]
  end

  subgraph MasterCore["Master 运行时与传输层 (src/main/runtime/rpc)"]
    RpcServer["server/runtime-rpc.ts (OrcaRuntimeRpcServer)"]
    WsTransport["transports/websocket/ (ws-transport / node-websocket-lifecycle / static-web-client-handler)"]
  end

  subgraph ServerFirstLayer["Server-First 认证与集群控制面 (src/main/server-first)"]
    AuthHandler["server-auth-http-handler.ts + server-auth-request.ts + server-auth-rate-limiter.ts"]
    AuthStore["server-auth-store.ts + server-auth-crypto.ts + server-auth-persistence.ts"]
    WorkerBoot["worker-runtime-bootstrap-handler.ts (127.0.0.1 /api/worker-runtime/*)"]
    ControlPlane["cluster/cluster-control-plane.ts (编排中枢 + stopAsync)"]
    ClusterHttp["cluster/ (cluster-http-handler / cluster-public-http / cluster-schedule-http / cluster-events-sse)"]
    ClusterRuntime["cluster/ (cluster-worker-runtime-http / cluster-orcad-bundle-store / cluster-manifest-signing)"]
    ClusterDaemon["cluster/ (cluster-join-script / cluster-worker-daemon-units / cluster-worker-service-script / cluster-scheduler)"]
    TunnelGateway["cluster/ (cluster-tunnel-gateway / cluster-tunnel-rpc-mux / cluster-tunnel-protocol)"]
    StoreMods["cluster/ (cluster-store / cluster-store-persistence / cluster-token-store / cluster-job-store / cluster-job-persistence)"]
    LocalExec["cluster/ (cluster-host-probe / cluster-host-metrics / cluster-job-runner / cluster-agent-catalog)"]
  end

  subgraph StorageLayer["异步原子磁盘持久化 (0600 / 0700)"]
    MasterDisk["Master 数据目录 (server-auth.json / cluster-state.json / cluster-jobs/ / worker-signing-key.json)"]
    WorkerDisk["Worker 数据目录 (worker-config.json / mmp-worker*.mjs / mmp-workerctl / node/ / orcad/ / cluster-worktrees/)"]
  end

  ServeLauncher -->|"spawn out/orcad/orcad.js"| RpcServer
  DeployScripts -.->|"容器化启动"| ServeLauncher
  WebMain --> AuthUI
  WebMain --> ClusterUI
  WebMain --> RuntimeSync
  ClusterUI --> ClusterClient
  RuntimeSync --> ClusterClient
  AuthUI -->|"HTTP Auth & /password"| WsTransport
  ClusterClient -->|"HTTP / SSE /api/cluster/*"| WsTransport

  RpcServer --> WsTransport
  RpcServer --> AuthHandler
  RpcServer --> ControlPlane
  RpcServer --> WorkerBoot
  WsTransport -->|"HTTP / SSE API 优先分流"| AuthHandler
  WsTransport -->|"WS Upgrade 优先分流"| TunnelGateway

  AuthHandler --> AuthStore
  AuthHandler --> ClusterHttp
  ClusterHttp --> ControlPlane
  ClusterHttp --> ClusterRuntime
  ClusterHttp --> ClusterDaemon
  ControlPlane --> TunnelGateway
  ControlPlane --> StoreMods
  ControlPlane --> LocalExec

  AuthStore --> MasterDisk
  StoreMods --> MasterDisk
  ClusterRuntime --> MasterDisk
  LocalExec --> MasterDisk
  WorkerRuntime <-->|"反向 WS 隧道 + HTTP 拉取"| TunnelGateway
  WorkerRuntime --> WorkerDisk
```

### 代码路径与职责索引

| 分层               | 模块路径                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 核心职责                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 启动、部署与签名   | [mmp-serve.mjs](../deploy/server-first/mmp-serve.mjs) / [mmp-serve-config.mjs](../deploy/server-first/mmp-serve-config.mjs) / [sign-worker-bundle.mjs](../deploy/server-first/sign-worker-bundle.mjs)                                                                                                                                                                                                                                                                                                                                                                                                                  | 解析 CLI/环境变量拉起 `orcad.js`，以及离线生成 Ed25519 签名清单 `mmp-worker.sig.json`                                                  |
| 容器与一键脚本     | [install-master.sh](../deploy/server-first/install-master.sh) / [deploy-master-ssh.sh](../deploy/server-first/deploy-master-ssh.sh) / [Dockerfile](../deploy/server-first/Dockerfile) / [Dockerfile.worker](../deploy/server-first/Dockerfile.worker) / [docker-compose.yml](../deploy/server-first/docker-compose.yml) / [Caddyfile.example](../deploy/server-first/Caddyfile.example)                                                                                                                                                                                                                                | 加固版 Linux 一键安装（安全 JSON 编码 + `0600` 临时 Cookie）、SSH 跨架构推送、Master/Worker 多阶段镜像（`/data/agent` 持久化）         |
| 运行时宿主与遥测   | [runtime-rpc.ts](../src/main/runtime/rpc/server/runtime-rpc.ts) / [ws-transport.ts](../src/main/runtime/rpc/transports/websocket/ws-transport.ts) / [static-web-client-handler.ts](../src/main/runtime/rpc/transports/websocket/static-web-client-handler.ts) / [client.ts](../src/main/telemetry/client.ts)                                                                                                                                                                                                                                                                                                           | 单端口复用 HTTP/SSE/静态白名单/多路 WS 分发，以及源码级 `TELEMETRY_ENABLED = false` 无条件零遥测保障                                   |
| 认证、限流与防护   | [server-auth-http-handler.ts](../src/main/server-first/server-auth-http-handler.ts) / [server-auth-request.ts](../src/main/server-first/server-auth-request.ts) / [server-auth-rate-limiter.ts](../src/main/server-first/server-auth-rate-limiter.ts) / [server-auth-store.ts](../src/main/server-first/server-auth-store.ts) / [server-auth-crypto.ts](../src/main/server-first/server-auth-crypto.ts) / [server-auth-persistence.ts](../src/main/server-first/server-auth-persistence.ts)                                                                                                                            | 异步有界 `scrypt`、`0600` 原子持久化、在线改密与会话吊销、滑窗限流（`429`）、`MMP_TRUST_PROXY`、Cookie CSRF（`403`/`415`）             |
| Worker 回环引导    | [worker-runtime-bootstrap-handler.ts](../src/main/server-first/worker-runtime-bootstrap-handler.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 运行在 Worker 本地 `orcad` 的回环受限 API（`/api/worker-runtime/health` 与 `/bootstrap`，`x-mmp-worker-secret` 校验）                  |
| 集群控制面与 SSE   | [cluster-control-plane.ts](../src/main/server-first/cluster/cluster-control-plane.ts) / [cluster-http-handler.ts](../src/main/server-first/cluster/cluster-http-handler.ts) / [cluster-public-http.ts](../src/main/server-first/cluster/cluster-public-http.ts) / [cluster-schedule-http.ts](../src/main/server-first/cluster/cluster-schedule-http.ts) / `cluster-events-sse.ts`                                                                                                                                                                                                                                      | 控制面编排、公开接入/清单路由、非阻塞 `async: true` (`202`) 调度与 `GET /api/cluster/events` SSE 实时推送                              |
| 运行时分发与签名   | [cluster-worker-runtime-http.ts](../src/main/server-first/cluster/cluster-worker-runtime-http.ts) / [cluster-orcad-bundle-store.ts](../src/main/server-first/cluster/cluster-orcad-bundle-store.ts) / [cluster-manifest-signing.ts](../src/main/server-first/cluster/cluster-manifest-signing.ts)                                                                                                                                                                                                                                                                                                                      | 远端 Worker `/nodes/:id/bootstrap`、`orcad-manifest` / `orcad-bundle.tar.gz` 按 target 组装分发、Ed25519 离线/Master 签名              |
| 守护脚本与调度     | [cluster-join-script.ts](../src/main/server-first/cluster/cluster-join-script.ts) / [cluster-worker-daemon-units.ts](../src/main/server-first/cluster/cluster-worker-daemon-units.ts) / [cluster-worker-service-script.ts](../src/main/server-first/cluster/cluster-worker-service-script.ts) / [cluster-scheduler.ts](../src/main/server-first/cluster/cluster-scheduler.ts)                                                                                                                                                                                                                                          | `/join.sh`、`systemd`/`launchd` 守护单元、`mmp-workerctl`、锚定 Node `v24.22.3` 自举与 K8s 风格两阶段调度引擎                          |
| 反向隧道与多路复用 | [cluster-tunnel-gateway.ts](../src/main/server-first/cluster/cluster-tunnel-gateway.ts) / [cluster-tunnel-rpc-mux.ts](../src/main/server-first/cluster/cluster-tunnel-rpc-mux.ts) / [cluster-tunnel-protocol.ts](../src/main/server-first/cluster/cluster-tunnel-protocol.ts)                                                                                                                                                                                                                                                                                                                                          | Worker 出站反向隧道、`rpc.open` / `rpc.frame` / `rpc.close` / `rpc.bootstrap` 多路复用与 15s/45s 心跳巡检                              |
| 集群与作业持久化   | [cluster-store.ts](../src/main/server-first/cluster/cluster-store.ts) / [cluster-store-persistence.ts](../src/main/server-first/cluster/cluster-store-persistence.ts) / [cluster-token-store.ts](../src/main/server-first/cluster/cluster-token-store.ts) / [cluster-job-store.ts](../src/main/server-first/cluster/cluster-job-store.ts) / [cluster-job-persistence.ts](../src/main/server-first/cluster/cluster-job-persistence.ts)                                                                                                                                                                                  | `cluster-state.json` 原子存储、异步有界 `cluster-jobs/index.json` + 1s 合并写 `logs/<id>.log`、重启崩溃恢复与断线即刻失败              |
| 本机探针与独立端   | [cluster-host-probe.ts](../src/main/server-first/cluster/cluster-host-probe.ts) / [cluster-host-metrics.ts](../src/main/server-first/cluster/cluster-host-metrics.ts) / [cluster-job-runner.ts](../src/main/server-first/cluster/cluster-job-runner.ts) / [cluster-agent-catalog.ts](../src/main/server-first/cluster/cluster-agent-catalog.ts) / [mmp-worker.mjs](../deploy/server-first/worker/mmp-worker.mjs) / [mmp-worker-jobs.mjs](../deploy/server-first/worker/mmp-worker-jobs.mjs)                                                                                                                            | 20 款 Agent CLI 目录、宿主机遥测采集，以及零外部依赖独立 Worker（`arraybuffer` 同步 FIFO 转发 + Ed25519 自更新）                       |
| Web 引导与多主机   | [main.tsx](../src/renderer/src/web/main.tsx) / [server-auth-client.ts](../src/renderer/src/web/server-first/server-auth-client.ts) / [server-bootstrap.ts](../src/renderer/src/web/server-first/server-bootstrap.ts) / [ServerAuthGate.tsx](../src/renderer/src/web/server-first/ServerAuthGate.tsx) / [cluster-worker-runtime-sync.ts](../src/renderer/src/web/server-first/cluster-worker-runtime-sync.ts) / [cluster-scheduled-workspace-open.ts](../src/renderer/src/web/server-first/cluster-scheduled-workspace-open.ts) / `ServerPasswordDialog.tsx`                                                            | 浏览器认证引导、在线改密弹窗、多主机 `WebRuntimeClient` 池同步、自动挂载远端仓库与启动交互式 PTY/Agent 会话                            |
| 集群与响应式 UI    | [cluster-client.ts](../src/renderer/src/web/server-first/cluster-client.ts) / [ClusterPage.tsx](../src/renderer/src/components/cluster/ClusterPage.tsx) / [ClusterNodeCard.tsx](../src/renderer/src/components/cluster/ClusterNodeCard.tsx) / [ClusterWorkspaceSchedulerPanel.tsx](../src/renderer/src/components/cluster/ClusterWorkspaceSchedulerPanel.tsx) / [ClusterProjectsAndJobsSection.tsx](../src/renderer/src/components/cluster/ClusterProjectsAndJobsSection.tsx) / [AppWorkspaceShell.tsx](../src/renderer/src/app-shell/AppWorkspaceShell.tsx) / `ClusterJoinTokensSection.tsx` / `components/app-rail/` | Obsidian Glass 集群总览（SSE 实时刷新、活跃令牌管理、节点改名、流式调度）、AppRail 集群与账户菜单、`<768px` 移动端抽屉与零 Diff 聊天流 |

### 数据持久化布局

| 位置                                                        | 路径                                                                                         | 权限 / 生命周期                   | 持久化内容                                                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Master (`MMP_DATA_DIR` / `/data`)                           | `server-auth.json`                                                                           | `0600` 异步原子写入               | 管理员用户名、`scrypt` 盐与哈希、活跃会话 SHA-256 `tokenHash` 与过期时间（上限 64 条）                                               |
| Master (`MMP_DATA_DIR` / `/data`)                           | `cluster-state.json`                                                                         | `0600` 异步原子写入               | `master-local` 配置（名称/标签/`cordoned`）、已注册 Worker 列表与 `tokenHash`、Join Token、集群项目池 `projects`                     |
| Master (`MMP_DATA_DIR` / `/data`)                           | `cluster-jobs/index.json`                                                                    | `0600`（目录 `0700`）异步原子写入 | 最近 120 条作业元数据；重启自动恢复滞留 `queued`/`running` 为 `failed`（`Interrupted by Master restart`）并清理残留 `.tmp-*`         |
| Master (`MMP_DATA_DIR` / `/data`)                           | `cluster-jobs/logs/<jobId>.log`                                                              | `0600` 1s 合并防抖 + 终态立即刷盘 | 每条作业最多 250 行日志（单行上限 1024 字符）；作业淘汰或启动时自动 GC 清理孤立日志文件                                              |
| Master (`MMP_DATA_DIR` / `/data`)                           | `worker-signing-key.json`                                                                    | `0600` 异步原子写入               | 当离线 `mmp-worker.sig.json` 不存在时自动生成的 Master Ed25519 签名密钥对（支持 `MMP_WORKER_SIGNING_PRIVATE_KEY` 覆盖）              |
| Master 分发目录（可选离线签名）                             | `deploy/server-first/worker/mmp-worker.sig.json`                                             | `0644` 构建产物                   | 由 `sign-worker-bundle.mjs` 生成的离线 Ed25519 签名清单；存在且摘要/签名验证通过时优先于 Master 自动密钥                             |
| Master (`MMP_DATA_DIR` / `/data`)                           | `cluster-repos/<slug>/` 与 `cluster-worktrees/<slug>/<branch>/`                              | 持久目录                          | Master 内置节点缓存的 Git 仓库与独立 Worktree                                                                                        |
| Master 宿主机（Docker 安装）                                | `/opt/mmp-master/master.env`                                                                 | `0600`（`umask 077`）             | `install-master.sh` 生成的服务环境变量与初始管理员密码（含换行符注入拦截）                                                           |
| Master 进程内存                                             | `liveStatus` / `liveTelemetry` / `liveRuntimeBridge` / SSE / 限流表                          | 瞬态（重启重建）                  | 实时在线态、最新遥测快照、SSE 订阅连接及有界 `2048`-IP LRU 滑窗限流桶                                                                |
| Worker (`~/.mmp-worker` 或 root 默认 `/var/lib/mmp-worker`) | `worker-config.json`                                                                         | `0600` 原子写入                   | `masterUrl`、`tunnelUrl`、`workerId`、`workerToken`、`name`、`joinedAt` 与 `trustedSigningPublicKey`（TOFU 或 `--signing-pubkey`）   |
| Worker 数据目录                                             | `mmp-worker.mjs` / `mmp-worker-jobs.mjs` / `run-worker.sh` / `mmp-workerctl` / `service.env` | `0755` / `0644`                   | 探针程序、作业模块、退出码 `75` 看门狗、运维 CLI（支持 `status/restart/stop/logs/uninstall [--purge]`）及服务元数据                  |
| Worker 数据目录                                             | `node/`、`orcad/`、`runtime/`、`cluster-repos/`、`cluster-worktrees/`                        | 持久目录                          | 按需自举的锚定 Node `v24.22.3`、`orcad` 全桥接运行包、本地运行时状态、Git 仓库缓存与隔离工作树                                       |
| Worker 系统服务单元                                         | `systemd` (`mmp-worker[-<8hex>].service`) / `launchd` (`dev.mmp.worker.*.plist`)             | `0644` 开机自启                   | Linux system/user `systemd` 单元（`Restart=always`, `SuccessExitStatus=0 75`）与 macOS `LaunchDaemons`/`LaunchAgents`（`KeepAlive`） |
| Docker Worker (`/data`)                                     | `/data/agent/`（种子位于只读 `/app/worker-seed/`）                                           | 持久卷                            | 首次启动或镜像版本更新时从 `/app/worker-seed/` 同步，保留 `worker-self-update` 升级成果并兼容 `--read-only` rootfs                   |

---

## 5. 安全模型、零遥测保障与生产能力全景

### 5.1 安全模型与无条件零遥测保障

1. **零明文落盘、非阻塞密码学与在线密码轮换**：
   - 管理员密码采用 16 字节随机盐 + 异步有界 `crypto.scrypt`（64 字节派生密钥，并发上限 4，不阻塞 `orcad` 主事件循环）；登录路径恒定执行 `scrypt` 再以 `timingSafeEqual` 比对用户名与密码摘要，消除账号枚举侧信道。
   - 会话令牌（32 字节随机）、Join Token（`mmp_join_` + 24 字节随机）和 Worker 长期令牌（`mmp_wk_` + 32 字节随机）在 Master 侧均仅保存 SHA-256 哈希，全程使用 `timingSafeHexEqual`。
   - `POST /api/server-auth/password` 支持登录后在线修改管理员密码，原子更新 `server-auth.json` 并立即吊销除当前调用方之外的所有并发会话。
2. **滑窗限流、`MMP_TRUST_PROXY` 与 Cookie CSRF 防护**：
   - 登录/初始化/改密接口与 `/api/cluster/join` 均接入按源 IP 计数的有界 LRU（2048 槽）滑窗限流器与连续失败指数退避锁定，在 `scrypt` 之前拦截暴力破解并返回 `429` + `Retry-After`。
   - `MMP_TRUST_PROXY`（默认 `loopback`，支持 `none`/`private`/`all`/IP/CIDR 列表）严格约束仅信任受控反代透传的 `X-Forwarded-For`、`X-Forwarded-Proto` 与 `X-Forwarded-Host`。
   - 对携带会话 Cookie 的变更请求强制执行 CSRF 检查（校验 `Origin` 与 `Sec-Fetch-Site`，不匹配返回 `403 csrf_origin_mismatch`），并要求 JSON 变更接口携带 `Content-Type: application/json`（否则返回 `415`）且请求体不超过 `64 KiB`（`413`）。
3. **最小权限异步原子落盘与攻击面收敛**：
   - Master 侧所有状态与密钥文件（`server-auth.json`、`cluster-state.json`、`cluster-jobs/**`、`worker-signing-key.json`）均完全异步地以临时文件 + `0o600` + `rename` 原子落盘，零 `*Sync` 文件系统或同步加密调用。
   - Worker 仅发起出站反向 WebSocket 连接，零入站端口与 SSH 依赖；`/join.sh` 注册阶段通过 `MMP_JOIN_TOKEN` 环境变量传入一次性令牌，确保进程列表 `ps` 中零明文令牌泄露；`full` 模式下的本地 `orcad` 仅监听回环并以 `x-mmp-worker-secret` 保护 `/api/worker-runtime/bootstrap`。
   - 推荐多节点生产环境对 `master-local` 开启 `Cordon`（`install-master.sh --cordon` 或 UI「暂停调度」），将 Master 严格隔离为纯控制面与隧道网关；容器镜像均以非 root 用户 `node` 运行。
4. **Ed25519 + SHA-256 双重校验自更新供应链防护**：
   - `/api/cluster/worker-manifest` 对规范化载荷 `mmp-worker-manifest-v1\n<version>\n<sha256>\n<jobsSha256>` 附加 Ed25519 签名，支持离线构建时使用 [sign-worker-bundle.mjs](../deploy/server-first/sign-worker-bundle.mjs) 预签 `mmp-worker.sig.json`（推荐高安全部署），或自动使用 Master 持久化的 `worker-signing-key.json`。
   - Worker 在 `--enroll` 阶段通过显式 `--signing-pubkey <base64>`（或首次信任 TOFU）将公钥锚定在 `0600` `worker-config.json` 的 `trustedSigningPublicKey` 中；执行 `worker-self-update` 时必须同时通过 Ed25519 验签与双脚本 SHA-256 校验，签名篡改、摘要不匹配或公钥偏移均立即中止更新且不触碰磁盘上正在运行的文件。
5. **无条件零遥测保障（Unconditional Zero Telemetry）**：
   - [src/main/telemetry/client.ts](../src/main/telemetry/client.ts) 将 `TELEMETRY_ENABLED` 永久设为 `false`，运行期零 PostHog 请求、零外部遥测或崩溃上报、设置页隐私面板仅展示永久零遥测声明而不提供开启开关。

### 5.2 已交付的生产能力全景（P0 + P1 + P2 达成状态）

先前架构演进边界中列出的全部核心生产能力均已在代码库中完整落地并通过端到端验证：

1. **远端 Worker 交互式 PTY 与编码 Agent 会话穿透（已交付）**：
   - Master 提供 `POST /api/cluster/nodes/:id/bootstrap`、`GET /api/cluster/orcad-manifest` 与 `GET /api/cluster/orcad-bundle.tar.gz`，按平台 `target` 分发或按需组装 `orcad` 运行时与锚定 Node `v24.22.3`；Worker 在 `full` 模式下于 `127.0.0.1` 拉起受 `x-mmp-worker-secret` 保护的本地 `orcad` 并响应 `/api/worker-runtime/bootstrap`。
   - Worker 反向隧道桥接采用 `localWs.binaryType = 'arraybuffer'` 同步 FIFO `rpc.frame` 转发，消除二进制/文本 E2EE v2 帧乱序导致的终端假死；前端多主机 `WebRuntimeClient` 池（[cluster-worker-runtime-sync.ts](../src/renderer/src/web/server-first/cluster-worker-runtime-sync.ts)）自动连接在线 `full` Worker，调度水合后自动挂载仓库（`externalWorktreeVisibility: 'show'`）并直开远端交互式 PTY 终端与编码 Agent 会话。
2. **生产级 Worker 服务守护、运维工具与容器自更新持久化（已交付）**：
   - `/join.sh` 默认 `--service auto`（支持 `auto|system|user|none`）自动探测并注册 Linux `systemd`（`Restart=always`、`SuccessExitStatus=0 75`、自动尝试 `loginctl enable-linger`）或 macOS `launchd`（`KeepAlive: true`、`RunAtLoad: true`），支持多实例自定义 `--data-dir` 的 8 位哈希 unit 命名隔离，并内置锚定 Node `v24.22.3` 自动校验下载。
   - 自动生成独立运维命令 `$DATA_DIR/mmp-workerctl`（并软链至 `~/.local/bin` 或 `/usr/local/bin`），提供 `status` / `restart` / `stop` / `logs` / `uninstall [--purge]`，默认卸载保留工作树；`Dockerfile.worker` 采用 `/app/worker-seed/` -> `/data/agent/` 按 SemVer 种子同步策略，确保容器重建不丢失 `worker-self-update` 结果并兼容只读根文件系统。
3. **异步有界作业持久化与双端故障恢复（已交付）**：
   - [cluster-job-persistence.ts](../src/main/server-first/cluster/cluster-job-persistence.ts) 全异步落盘 `cluster-jobs/index.json`（上限 120 条）与 1 秒防抖合并写入的 `cluster-jobs/logs/<id>.log`（每条上限 250 行），终态与优雅关机（`stopAsync()`）立即刷盘并自动 GC 过期与孤立日志。
   - Master 重启时自动恢复所有滞留 `queued`/`running` 作业为 `failed`（`Interrupted by Master restart`）；Worker 隧道断开时在 `<1s` 内立即触发 `failActiveJobsForNode` 结束该节点所有在途作业，彻底消除挂起僵尸任务。
4. **Ed25519 更新包签名、认证边界加固与无条件零遥测（已交付）**：
   - 完整交付 `cluster-manifest-signing.ts`、`sign-worker-bundle.mjs`、TOFU / `--signing-pubkey` 验签、每 IP 滑窗限流（`429`）、`MMP_TRUST_PROXY`、Cookie CSRF（`403`/`415`）、`POST /api/server-auth/password` 在线改密，以及源码级无条件零遥测（`TELEMETRY_ENABLED = false`）。
5. **实时 SSE 事件流、非阻塞异步调度与全屏 Obsidian Glass / 移动端响应式体验（已交付）**：
   - 新增 `GET /api/cluster/events` SSE 实时流（前端共享单一 `EventSource` 并在断流时自动退避降级至可见性感知轮询），以及 `POST /api/cluster/schedule` `async: true` 立即返回 `202 Accepted` 的非阻塞流式调度，避免大仓库克隆触发反代 `504` 超时。
   - Web 工作台采用全宽 Obsidian Glass 视觉规范（聊天流零内联代码 Diff、工具调用行默认折叠、Settings 用量统计与隐私面板全宽布局），在 `AppRail` 集成「集群节点」入口与 Server-First 账户菜单（含 `ServerPasswordDialog` 在线改密弹窗），并在 `<768px` 移动浏览器视口下默认折叠双侧栏且以响应式浮层抽屉展开，彻底消除小屏内容区挤压。
