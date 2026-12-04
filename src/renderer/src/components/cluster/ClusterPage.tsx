import React, { useMemo, useState } from 'react'
import { ArrowUpCircle, Loader2, Plus, RefreshCw, Search, Server } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  useClusterOverview,
  type ClusterAgentCatalogEntry,
  type ClusterJobRecord,
  type ClusterJoinTokenSummary,
  type ClusterNodeSummary,
  type ClusterProjectRecord
} from '@/web/server-first/cluster-client'
import { ClusterAgentProvisionDialog } from './ClusterAgentProvisionDialog'
import { ClusterHeroSection, computeClusterCapacitySummary } from './ClusterHeroSection'
import { ClusterJoinNodeDialog } from './ClusterJoinNodeDialog'
import { ClusterJoinTokensSection } from './ClusterJoinTokensSection'
import { ClusterNodeCard } from './ClusterNodeCard'
import { ClusterFloatingStatusCapsule } from './ClusterNodeFooterBar'
import { ClusterProjectsAndJobsSection } from './ClusterProjectsAndJobsSection'

const EMPTY_NODES: ClusterNodeSummary[] = []
const EMPTY_PROJECTS: ClusterProjectRecord[] = []
const EMPTY_JOBS: ClusterJobRecord[] = []
const EMPTY_CATALOG: ClusterAgentCatalogEntry[] = []
const EMPTY_JOIN_TOKENS: ClusterJoinTokenSummary[] = []
const DEFAULT_MASTER_NAME = 'MMP Master'

type NodeFilterKey = 'all' | 'online' | 'updating' | 'offline' | 'cordoned'

function formatClockTime(timestampMs: number | null): string {
  if (!timestampMs) {
    return '—'
  }
  return new Date(timestampMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  })
}

export default function ClusterPage(): React.JSX.Element {
  const t = useTranslate()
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
  const joinTokens = overview?.joinTokens ?? EMPTY_JOIN_TOKENS

  const summary = useMemo(() => computeClusterCapacitySummary(nodes), [nodes])

  const filteredNodes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return nodes.filter((node) => {
      if (statusFilter === 'online' && node.status !== 'online') {
        return false
      }
      if (statusFilter === 'updating' && node.status !== 'updating') {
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
    { key: 'all', label: t('mmp.cluster.filter.all', 'All'), count: nodes.length },
    { key: 'online', label: t('mmp.cluster.status.online', 'Online'), count: summary.onlineCount },
    {
      key: 'updating',
      label: t('mmp.cluster.status.updating', 'Updating'),
      count: summary.updatingCount
    },
    {
      key: 'offline',
      label: t('mmp.cluster.status.offline', 'Offline'),
      count: summary.offlineCount
    },
    {
      key: 'cordoned',
      label: t('mmp.cluster.status.cordoned', 'Cordoned'),
      count: summary.cordonedCount
    }
  ]

  return (
    <div className="mmp-glass-shell relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-background">
      <header className="flex min-h-13 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-2 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-secondary/70 text-foreground">
            <Server className="size-3.5" />
          </span>
          <h1 className="truncate text-sm font-semibold tracking-tight text-foreground">
            {t('mmp.cluster.nav.title', 'Cluster Nodes')}
          </h1>
          <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
            {t('mmp.cluster.page.updatedAt', 'Updated {{time}}', {
              time: formatClockTime(summary.lastCollectedAt)
            })}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void refresh()}
            aria-label={t('mmp.cluster.page.refresh', 'Refresh cluster status')}
            title={t('mmp.cluster.page.refresh', 'Refresh cluster status')}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <RefreshCw className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setProvisionNode(null)
              setProvisionOpen(true)
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            <ArrowUpCircle className="size-3.5" />
            <span>{t('mmp.cluster.page.manageAllAgents', 'Cluster Agent Management')}</span>
          </button>
          <button
            type="button"
            onClick={() => setJoinDialogOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Plus className="size-3.5" />
            <span>{t('mmp.cluster.page.joinNode', 'Join Node')}</span>
          </button>
        </div>
      </header>

      <div className="@container scrollbar-sleek w-full flex-1 space-y-6 overflow-y-auto px-6 pt-5 pb-20 lg:px-8">
        {error ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
            {t('mmp.cluster.page.loadError', 'Unable to load cluster status: {{error}}', { error })}
          </div>
        ) : null}

        <ClusterHeroSection
          masterName={overview?.masterName ?? DEFAULT_MASTER_NAME}
          totalNodes={nodes.length}
          projectCount={projects.length}
          summary={summary}
        />

        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {filterTabs.map((tab) => {
                const active = statusFilter === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'border-border bg-accent text-foreground'
                        : 'border-transparent bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-3xs opacity-75 tabular-nums">{tab.count}</span>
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
                placeholder={t(
                  'mmp.cluster.page.searchPlaceholder',
                  'Search node name, host, label, or CLI…'
                )}
              />
            </div>
          </div>

          {loading && nodes.length === 0 ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              <span>{t('mmp.cluster.page.loading', 'Loading cluster node telemetry…')}</span>
            </div>
          ) : filteredNodes.length === 0 ? (
            <div className="mmp-bento-card rounded-2xl border border-dashed border-border bg-card px-4 py-10 text-center text-xs text-muted-foreground">
              {t('mmp.cluster.page.emptyFiltered', 'No cluster nodes match the current filters.')}
            </div>
          ) : (
            <div className="space-y-4">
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

        <ClusterJoinTokensSection
          tokens={joinTokens}
          onOpenJoinDialog={() => setJoinDialogOpen(true)}
        />

        <ClusterProjectsAndJobsSection
          projects={projects}
          jobs={jobs}
          catalog={catalog}
          selectedJobId={selectedJobId}
          onSelectJobId={setSelectedJobId}
        />
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
        <div className="pointer-events-auto">
          <ClusterFloatingStatusCapsule
            onlineCount={summary.onlineCount}
            totalCount={nodes.length}
            avgCpuPct={summary.avgCpuPct}
            memAvailBytes={summary.memAvail}
            onRefresh={() => void refresh()}
          />
        </div>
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
