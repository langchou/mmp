import React, { useState } from 'react'
import { Check, PauseCircle, Pencil, PlayCircle, RefreshCw, Trash2, Wrench, X } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  dispatchClusterNodeJob,
  removeClusterNode,
  updateClusterNode,
  type ClusterNodeSummary
} from '@/web/server-first/cluster-client'
import { NodeStatusDot, formatRelativeAge, formatUptime } from './ClusterResourceTiles'

type ClusterNodeHeaderProps = {
  node: ClusterNodeSummary
  busy: boolean
  latestWorkerVersion: string | null
  runMutation: (fn: () => Promise<void>, fallbackError: string) => Promise<void>
  onManageAgents: (node: ClusterNodeSummary) => void
  onJobDispatched: (jobId: string) => void
}

export function ClusterNodeHeader({
  node,
  busy,
  latestWorkerVersion,
  runMutation,
  onManageAgents,
  onJobDispatched
}: ClusterNodeHeaderProps): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState(node.name)

  const telemetry = node.telemetry
  const needsProbeUpdate =
    node.kind === 'probe-worker' &&
    latestWorkerVersion !== null &&
    node.agentVersion !== null &&
    node.agentVersion !== latestWorkerVersion

  const handleRenameSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const nextName = nameDraft.trim()
    if (!nextName || nextName === node.name) {
      setRenaming(false)
      return
    }
    await runMutation(
      async () => {
        await updateClusterNode(node.id, { name: nextName })
        toast.success(
          t('mmp.cluster.node.renamedSuccess', 'Renamed node to {{name}}', { name: nextName })
        )
        setRenaming(false)
      },
      t('mmp.cluster.node.renameError', 'Failed to rename node')
    )
  }

  const handleRemoveNode = async () => {
    const confirmed = await confirm({
      title: t('mmp.cluster.node.removeConfirmTitle', 'Remove node {{name}}?', { name: node.name }),
      description: t(
        'mmp.cluster.node.removeConfirmDescription',
        'This disconnects the worker probe, fails any active jobs on it, and revokes its credential. You can rejoin the host later with a new join token.'
      ),
      confirmLabel: t('mmp.cluster.node.removeConfirmAction', 'Remove node'),
      confirmVariant: 'destructive'
    })
    if (!confirmed) {
      return
    }
    await runMutation(
      async () => {
        await removeClusterNode(node.id)
        toast.success(
          t('mmp.cluster.node.removedSuccess', 'Removed node {{name}}', { name: node.name })
        )
      },
      t('mmp.cluster.node.removeError', 'Failed to remove node')
    )
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <NodeStatusDot status={node.status} cordoned={node.cordoned} />
          {renaming ? (
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => void handleRenameSubmit(e)}
            >
              <div className="w-44">
                <Input
                  density="compact"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setRenaming(false)
                    }
                  }}
                  aria-label={t('mmp.cluster.node.renameInputAria', 'Node display name')}
                  autoFocus
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                aria-label={t('mmp.cluster.node.renameSaveAria', 'Save node name')}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-accent text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
              >
                <Check className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setRenaming(false)}
                aria-label={t('mmp.common.cancel', 'Cancel')}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/50 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50"
              >
                <X className="size-3.5" />
              </button>
            </form>
          ) : (
            <>
              <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
                {node.name}
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setNameDraft(node.name)
                  setRenaming(true)
                }}
                aria-label={t('mmp.cluster.node.renameAria', 'Rename node {{name}}', {
                  name: node.name
                })}
                title={t('mmp.cluster.node.renameTitle', 'Rename node')}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50"
              >
                <Pencil className="size-3" />
              </button>
            </>
          )}
          <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-2xs font-medium text-muted-foreground">
            {node.kind === 'master-builtin'
              ? t('mmp.cluster.node.masterBuiltin', 'Master Built-in')
              : node.agentVersion
                ? t('mmp.cluster.node.workerVersion', 'Worker v{{version}}', {
                    version: node.agentVersion
                  })
                : t('mmp.cluster.node.workerProbe', 'Worker Probe')}
          </span>
          {node.status === 'offline' ? (
            <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-2xs text-muted-foreground">
              {t('mmp.cluster.status.offline', 'Offline')}
            </span>
          ) : null}
          {node.status === 'updating' ? (
            <span className="inline-flex items-center rounded-full border border-status-warning-border bg-status-warning-background px-2.5 py-0.5 text-2xs font-medium text-status-warning-text">
              {t('mmp.cluster.status.updating', 'Updating')}
            </span>
          ) : null}
          {node.cordoned ? (
            <span className="inline-flex items-center rounded-full border border-status-warning-border bg-status-warning-background px-2.5 py-0.5 text-2xs font-medium text-status-warning-text">
              {t('mmp.cluster.status.cordoned', 'Cordoned')}
            </span>
          ) : null}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
          <span>{telemetry?.hostname ?? node.id}</span>
          <span aria-hidden="true">·</span>
          <span>
            {telemetry
              ? `${telemetry.platform}/${telemetry.arch}`
              : t('mmp.cluster.node.awaitingProbe', 'Awaiting probe report')}
          </span>
          {telemetry ? (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {t('mmp.cluster.node.uptimeInline', 'Uptime {{uptime}}', {
                  uptime: formatUptime(telemetry.uptimeSeconds, t)
                })}
              </span>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          <span>
            {t('mmp.cluster.node.heartbeatInline', 'Heartbeat {{age}}', {
              age: formatRelativeAge(node.lastSeenAt, t)
            })}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy || node.status !== 'online'}
          onClick={() => onManageAgents(node)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
        >
          <Wrench className="size-3.5" />
          <span>{t('mmp.cluster.node.manageAgents', 'Agents')}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void runMutation(
              async () => {
                await updateClusterNode(node.id, { cordoned: !node.cordoned })
                toast.success(
                  node.cordoned
                    ? t('mmp.cluster.node.uncordonSuccess', '{{name}} resumed scheduling', {
                        name: node.name
                      })
                    : t(
                        'mmp.cluster.node.cordonSuccess',
                        '{{name}} cordoned (existing workloads preserved)',
                        { name: node.name }
                      )
                )
              },
              t('mmp.cluster.node.cordonError', 'Failed to toggle scheduling state')
            )
          }
          title={
            node.cordoned
              ? t('mmp.cluster.node.uncordonTitle', 'Resume scheduling new workspaces')
              : t('mmp.cluster.node.cordonTitle', 'Pause scheduling (keep active workspaces)')
          }
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
        >
          {node.cordoned ? (
            <>
              <PlayCircle className="size-3.5" />
              <span>{t('mmp.cluster.node.uncordon', 'Uncordon')}</span>
            </>
          ) : (
            <>
              <PauseCircle className="size-3.5" />
              <span>{t('mmp.cluster.node.cordon', 'Cordon')}</span>
            </>
          )}
        </button>
        {node.kind === 'probe-worker' ? (
          <>
            <button
              type="button"
              disabled={busy || node.status !== 'online'}
              onClick={() =>
                void runMutation(
                  async () => {
                    const res = await dispatchClusterNodeJob(node.id, {
                      kind: 'worker-self-update'
                    })
                    onJobDispatched(res.job.id)
                    toast.success(
                      t(
                        'mmp.cluster.node.selfUpdateDispatched',
                        'Dispatched probe self-update to {{name}}',
                        { name: node.name }
                      )
                    )
                  },
                  t('mmp.cluster.node.selfUpdateError', 'Failed to trigger probe self-update')
                )
              }
              title={t(
                'mmp.cluster.node.selfUpdateTitle',
                'Fetch latest worker script from Master and restart smoothly'
              )}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors disabled:pointer-events-none disabled:opacity-50',
                needsProbeUpdate
                  ? 'border-status-success-border bg-status-success-background font-medium text-status-success hover:bg-accent'
                  : 'border-border bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'
              )}
            >
              <RefreshCw className="size-3" />
              <span>
                {needsProbeUpdate
                  ? t('mmp.cluster.node.upgradeToVersion', 'Upgrade v{{version}}', {
                      version: latestWorkerVersion
                    })
                  : t('mmp.cluster.node.selfUpdate', 'Self-update')}
              </span>
            </button>
            <button
              type="button"
              disabled={busy}
              aria-label={t('mmp.cluster.node.removeAria', 'Remove node {{name}}', {
                name: node.name
              })}
              onClick={() => void handleRemoveNode()}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/50 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive disabled:pointer-events-none disabled:opacity-50"
            >
              <Trash2 className="size-3.5" />
            </button>
          </>
        ) : null}
      </div>
    </div>
  )
}
