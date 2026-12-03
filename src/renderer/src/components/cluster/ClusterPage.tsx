import React, { useMemo, useState } from 'react'
import {
  Activity,
  ArrowUpCircle,
  Cpu,
  HardDrive,
  Loader2,
  MemoryStick,
  Plus,
  RefreshCw,
  Search,
  Server
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  useClusterOverview,
  type ClusterAgentCatalogEntry,
  type ClusterJobRecord,
  type ClusterNodeSummary,
  type ClusterProjectRecord
} from '@/web/server-first/cluster-client'
import { ClusterAgentProvisionDialog } from './ClusterAgentProvisionDialog'
import { ClusterJoinNodeDialog } from './ClusterJoinNodeDialog'
import { ClusterNodeCard } from './ClusterNodeCard'
import { ClusterProjectsAndJobsSection } from './ClusterProjectsAndJobsSection'
import {
  ClusterSummaryKpiCard,
  formatBytesGiB,
  resolveCpuUsedPct,
  resolveDiskStats,
  resolveMemoryStats
} from './ClusterResourceTiles'

const EMPTY_NODES: ClusterNodeSummary[] = []
const EMPTY_PROJECTS: ClusterProjectRecord[] = []
const EMPTY_JOBS: ClusterJobRecord[] = []
const EMPTY_CATALOG: ClusterAgentCatalogEntry[] = []

type NodeFilterKey = 'all' | 'online' | 'offline' | 'cordoned'

function formatClockTime(timestampMs: number | null): string {
  if (!timestampMs) {
    return '—'
  }
  return new Date(timestampMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

export default function ClusterPage(): React.JSX.Element {
  const { overview, loading, error, refresh } = useClusterOverview({ pollIntervalMs: 4_000 })
  const [joinDialogOpen, setJoinDialogOpen] = useState(false)
  const [provisionOpen, setProvisionOpen] = useState(false)
  const [provisionNode, setProvisionNode] = useState<ClusterNodeSummary | null>(null)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<NodeFilterKey>('all')
  const [searchQuery, setSearchQuery] = useState('')

  const nodes = overview?.nodes ?? EMPTY_NODES
  const projects = overview?.projects ?? EMPTY_PROJECTS
  const jobs = overview?.jobs ?? EMPTY_JOBS
  const catalog = overview?.agentCatalog ?? EMPTY_CATALOG

  const summary = useMemo(() => {
    const online = nodes.filter((n) => n.status === 'online')
    const offline = nodes.filter((n) => n.status === 'offline')
    const cordoned = nodes.filter((n) => n.cordoned)
    const schedulable = online.filter((n) => !n.cordoned)

    let totalCores = 0
    let weightedCpuSum = 0
    let cpuWeight = 0
    let memTotal = 0
    let memUsed = 0
    let memAvail = 0
    let diskTotal = 0
    let diskFree = 0
    let diskUsed = 0
    let activeWorkspaces = 0
    let cachedRepos = 0
    let lastCollectedAt = 0

    for (const node of online) {
      const t = node.telemetry
      if (!t) {
        continue
      }
      totalCores += t.cpuCores
      const cpuPct = resolveCpuUsedPct(t)
      if (cpuPct !== null) {
        weightedCpuSum += cpuPct * t.cpuCores
        cpuWeight += t.cpuCores
      }
      const m = resolveMemoryStats(t)
      memTotal += m.total
      memUsed += m.used
      memAvail += m.available
      const d = resolveDiskStats(t)
      if (d.total !== null && d.free !== null && d.used !== null) {
        diskTotal += d.total
        diskFree += d.free
        diskUsed += d.used
      }
      activeWorkspaces += t.activeWorkspaces
      cachedRepos += t.cachedRepos.length
      if (t.collectedAt > lastCollectedAt) {
        lastCollectedAt = t.collectedAt
      }
    }

    return {
      onlineCount: online.length,
      offlineCount: offline.length,
      cordonedCount: cordoned.length,
      schedulableCount: schedulable.length,
      totalCores,
      avgCpuPct: cpuWeight > 0 ? Math.round((weightedCpuSum / cpuWeight) * 10) / 10 : null,
      memTotal,
      memUsed,
      memAvail,
      memUsedPct: memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null,
      diskTotal,
      diskFree,
      diskUsed,
      diskUsedPct: diskTotal > 0 ? Math.round((diskUsed / diskTotal) * 100) : null,
      activeWorkspaces,
      cachedRepos,
      lastCollectedAt: lastCollectedAt || null
    }
  }, [nodes])

  const filteredNodes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return nodes.filter((node) => {
      if (statusFilter === 'online' && node.status !== 'online') {
        return false
      }
      if (statusFilter === 'offline' && node.status !== 'offline') {
        return false
      }
      if (statusFilter === 'cordoned' && !node.cordoned) {
        return false
      }
      if (!query) {
        return true
      }
      const clis = (node.telemetry?.installedClis ?? [])
        .filter((cli) => cli.installed)
        .map((cli) => `${cli.id} ${cli.binary}`)
        .join(' ')
      const haystack = [
        node.name,
        node.id,
        node.telemetry?.hostname ?? '',
        node.telemetry?.platform ?? '',
        node.telemetry?.arch ?? '',
        node.labels.join(' '),
        clis
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(query)
    })
  }, [nodes, searchQuery, statusFilter])

  const filterTabs: { key: NodeFilterKey; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: nodes.length },
    { key: 'online', label: '在线', count: summary.onlineCount },
    { key: 'offline', label: '离线', count: summary.offlineCount },
    { key: 'cordoned', label: '暂停调度', count: summary.cordonedCount }
  ]
  const totalNodes = Math.max(1, nodes.length)

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Server className="size-4 shrink-0 text-primary" />
          <h1 className="truncate text-sm font-semibold text-foreground">集群节点</h1>
          <span className="hidden font-mono text-[11px] text-muted-foreground tabular-nums sm:inline">
            更新于 {formatClockTime(summary.lastCollectedAt)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button type="button" variant="ghost-muted" size="toolbar" onClick={() => void refresh()}>
            <RefreshCw className="size-3.5" />
            刷新
          </Button>
          <Button
            type="button"
            variant="outline"
            size="toolbar"
            onClick={() => {
              setProvisionNode(null)
              setProvisionOpen(true)
            }}
          >
            <ArrowUpCircle className="size-3.5" />
            全集群 Agent 管理
          </Button>
          <Button type="button" size="toolbar" onClick={() => setJoinDialogOpen(true)}>
            <Plus className="size-3.5" />
            接入节点
          </Button>
        </div>
      </header>

      <div className="@container scrollbar-sleek flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
            无法加载集群状态：{error}
          </div>
        ) : null}

        <section className="grid grid-cols-2 gap-2.5 @4xl:grid-cols-4">
          <ClusterSummaryKpiCard
            label="节点状态"
            icon={<Activity className="size-3.5" />}
            primary={`${summary.onlineCount} / ${nodes.length}`}
            secondary="在线"
            segments={[
              {
                key: 'schedulable',
                pct: (summary.schedulableCount / totalNodes) * 100,
                className: 'bg-status-success'
              },
              {
                key: 'cordoned',
                pct: (summary.cordonedCount / totalNodes) * 100,
                className: 'bg-status-warning'
              },
              {
                key: 'offline',
                pct: (summary.offlineCount / totalNodes) * 100,
                className: 'bg-muted-foreground/40'
              }
            ]}
            footnote={`可调度 ${summary.schedulableCount} · 暂停 ${summary.cordonedCount} · 离线 ${summary.offlineCount}`}
          />

          <ClusterSummaryKpiCard
            label="集群 CPU 算力"
            icon={<Cpu className="size-3.5" />}
            primary={summary.avgCpuPct !== null ? `${summary.avgCpuPct.toFixed(1)}%` : '—'}
            secondary={`${summary.totalCores} vCPU`}
            percent={summary.avgCpuPct}
            footnote={`${summary.onlineCount} 台在线节点加权负载`}
          />

          <ClusterSummaryKpiCard
            label="集群内存池"
            icon={<MemoryStick className="size-3.5" />}
            primary={summary.memTotal > 0 ? formatBytesGiB(summary.memUsed) : '—'}
            secondary={summary.memUsedPct !== null ? `${summary.memUsedPct}%` : undefined}
            percent={summary.memUsedPct}
            footnote={
              summary.memTotal > 0
                ? `可用 ${formatBytesGiB(summary.memAvail)} / 总计 ${formatBytesGiB(summary.memTotal)}`
                : '等待节点上报内存画像'
            }
          />

          <ClusterSummaryKpiCard
            label="存储与工作区"
            icon={<HardDrive className="size-3.5" />}
            primary={summary.diskTotal > 0 ? formatBytesGiB(summary.diskFree) : '—'}
            secondary={summary.diskUsedPct !== null ? `已用 ${summary.diskUsedPct}%` : undefined}
            percent={summary.diskUsedPct}
            footnote={`工作区 ${summary.activeWorkspaces} · 缓存仓库 ${summary.cachedRepos} · 项目 ${projects.length}`}
          />
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5">
              {filterTabs.map((tab) => {
                const active = statusFilter === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={
                      active
                        ? 'inline-flex items-center gap-1.5 rounded-md bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs'
                        : 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground'
                    }
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[10px] opacity-75 tabular-nums">
                      {tab.count}
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                density="compact"
                inset="leadingIcon"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索节点名、主机、标签或 CLI…"
              />
            </div>
          </div>

          {loading && nodes.length === 0 ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              正在读取集群节点资源状态…
            </div>
          ) : filteredNodes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-card/50 px-4 py-8 text-center text-xs text-muted-foreground">
              没有匹配当前筛选条件的集群节点。
            </div>
          ) : (
            <div className="space-y-3">
              {filteredNodes.map((node) => (
                <ClusterNodeCard
                  key={node.id}
                  node={node}
                  latestWorkerVersion={overview?.latestWorkerVersion ?? null}
                  onManageAgents={(target) => {
                    setProvisionNode(target)
                    setProvisionOpen(true)
                  }}
                  onJobDispatched={(jobId) => setSelectedJobId(jobId)}
                />
              ))}
            </div>
          )}
        </section>

        <ClusterProjectsAndJobsSection
          projects={projects}
          jobs={jobs}
          selectedJobId={selectedJobId}
          onSelectJobId={setSelectedJobId}
        />
      </div>

      <ClusterJoinNodeDialog
        open={joinDialogOpen}
        onOpenChange={setJoinDialogOpen}
        onlineNodeCount={summary.onlineCount}
      />
      <ClusterAgentProvisionDialog
        open={provisionOpen}
        onOpenChange={setProvisionOpen}
        targetNode={provisionNode}
        onlineNodeCount={summary.onlineCount}
        catalog={catalog}
        onJobDispatched={(jobId) => setSelectedJobId(jobId)}
      />
    </div>
  )
}
