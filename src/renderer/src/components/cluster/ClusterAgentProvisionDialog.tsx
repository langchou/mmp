import React, { useMemo, useState } from 'react'
import { ArrowUpCircle, Download, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  broadcastClusterJob,
  dispatchClusterNodeJob,
  refreshSharedClusterOverview,
  type ClusterAgentCatalogEntry,
  type ClusterNodeSummary
} from '@/web/server-first/cluster-client'

type ClusterAgentProvisionDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  targetNode: ClusterNodeSummary | null
  onlineNodeCount: number
  catalog: readonly ClusterAgentCatalogEntry[]
  onJobDispatched?: (jobId: string) => void
}

export function ClusterAgentProvisionDialog({
  open,
  onOpenChange,
  targetNode,
  onlineNodeCount,
  catalog,
  onJobDispatched
}: ClusterAgentProvisionDialogProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const installedById = useMemo(() => {
    const map = new Map<string, { installed: boolean; version: string | null }>()
    for (const cli of targetNode?.telemetry?.installedClis ?? []) {
      map.set(cli.id, { installed: cli.installed, version: cli.version })
    }
    return map
  }, [targetNode])

  const filteredCatalog = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) {
      return catalog
    }
    return catalog.filter(
      (item) =>
        item.id.toLowerCase().includes(trimmed) ||
        item.name.toLowerCase().includes(trimmed) ||
        item.binary.toLowerCase().includes(trimmed)
    )
  }, [catalog, query])

  const runAction = async (
    key: string,
    payload:
      | { kind: 'cli-install'; agentId: string }
      | { kind: 'cli-upgrade'; agentId: string }
      | { kind: 'cli-upgrade-all' }
      | { kind: 'worker-self-update' },
    successLabel: string
  ) => {
    setBusyKey(key)
    try {
      if (targetNode) {
        const res = await dispatchClusterNodeJob(targetNode.id, payload)
        onJobDispatched?.(res.job.id)
        toast.success(`已下发至 ${targetNode.name}：${successLabel}`)
      } else {
        const res = await broadcastClusterJob(payload)
        const firstJob = res.jobs[0]
        if (firstJob) {
          onJobDispatched?.(firstJob.id)
        }
        toast.success(`已向 ${res.jobs.length} 台在线节点广播：${successLabel}`)
      }
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '下发任务失败')
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {targetNode ? `管理节点 Agent · ${targetNode.name}` : '全集群下发与升级 Agent CLI'}
          </DialogTitle>
          <DialogDescription>
            {targetNode
              ? '远程升级该节点已安装的 claude / codex / agy 等官方 CLI，或按需下发安装新的编码 Agent。'
              : `对当前 ${onlineNodeCount} 台在线节点统一升级已装 CLI，或批量安装新的编码 Agent 与探针更新。`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
          <Button
            type="button"
            size="sm"
            disabled={busyKey !== null}
            onClick={() =>
              void runAction('upgrade-all', { kind: 'cli-upgrade-all' }, '升级全部已装 CLI')
            }
          >
            {busyKey === 'upgrade-all' ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <ArrowUpCircle className="size-3.5" />
            )}
            一键升级全部已装 CLI
          </Button>
          {!targetNode || targetNode.kind === 'probe-worker' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyKey !== null}
              onClick={() =>
                void runAction('self-update', { kind: 'worker-self-update' }, 'Worker 探针自更新')
              }
            >
              {busyKey === 'self-update' ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
              {targetNode ? '更新该节点探针' : '全集群探针自更新'}
            </Button>
          ) : null}
          <div className="ml-auto min-w-44 flex-1 sm:flex-initial">
            <Input
              density="compact"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索 claude / codex / agy..."
            />
          </div>
        </div>

        <div className="scrollbar-sleek flex-1 space-y-1.5 overflow-y-auto pr-1">
          {filteredCatalog.map((entry) => {
            const state = installedById.get(entry.id)
            const installed = Boolean(state?.installed)
            const installBusy = busyKey === `install:${entry.id}`
            const upgradeBusy = busyKey === `upgrade:${entry.id}`

            return (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card/60 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">
                      {entry.name}
                    </span>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      {entry.binary}
                    </code>
                    {entry.category === 'primary' ? (
                      <Badge variant="hostContext">主力</Badge>
                    ) : null}
                    {targetNode && installed ? (
                      <Badge variant="outline">
                        已装 {state?.version ? `v${state.version}` : ''}
                      </Badge>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {(!targetNode || installed) && entry.posixUpgradeCommand ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAction(
                          `upgrade:${entry.id}`,
                          { kind: 'cli-upgrade', agentId: entry.id },
                          `升级 ${entry.name}`
                        )
                      }
                    >
                      {upgradeBusy ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <ArrowUpCircle className="size-3" />
                      )}
                      升级
                    </Button>
                  ) : null}
                  {entry.posixInstallCommand ? (
                    <Button
                      type="button"
                      size="xs"
                      variant={installed ? 'ghost' : 'secondary'}
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAction(
                          `install:${entry.id}`,
                          { kind: 'cli-install', agentId: entry.id },
                          `安装 ${entry.name}`
                        )
                      }
                    >
                      {installBusy ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Download className="size-3" />
                      )}
                      {installed ? '重装' : '下发安装'}
                    </Button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
