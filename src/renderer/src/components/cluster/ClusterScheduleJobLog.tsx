import React, { useEffect, useRef } from 'react'
import { CheckCircle2, Loader2, TerminalSquare, XCircle } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ClusterJobRecord } from '@/web/server-first/cluster-client'

type ClusterScheduleJobLogProps = {
  nodeName: string | null
  hydrateJob: ClusterJobRecord | null
  cliInstallJob: ClusterJobRecord | null
}

export function ClusterScheduleJobLog({
  nodeName,
  hydrateJob,
  cliInstallJob
}: ClusterScheduleJobLogProps): React.JSX.Element | null {
  const t = useTranslate()
  const logRef = useRef<HTMLPreElement>(null)

  const combinedLogs = [
    ...(cliInstallJob && cliInstallJob.logs.length > 0
      ? [`[cli-install:${String(cliInstallJob.payload.agentId ?? '')}]`, ...cliInstallJob.logs]
      : []),
    ...(hydrateJob?.logs ?? [])
  ]
  const logCount = combinedLogs.length

  useEffect(() => {
    const el = logRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [logCount])

  if (!hydrateJob && !cliInstallJob) {
    return null
  }

  const status = hydrateJob?.status ?? cliInstallJob?.status ?? 'queued'
  const isRunning = status === 'queued' || status === 'running'
  const errorText = hydrateJob?.error || cliInstallJob?.error || null

  return (
    <div className="mmp-bento-card space-y-2.5 rounded-2xl border border-border bg-card p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-2 font-medium text-foreground">
          {isRunning ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-foreground" />
          ) : status === 'succeeded' ? (
            <CheckCircle2 className="size-3.5 shrink-0 text-status-success" />
          ) : (
            <XCircle className="size-3.5 shrink-0 text-destructive" />
          )}
          <TerminalSquare className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">
            {nodeName
              ? t('mmp.cluster.scheduler.liveProgressOnNode', 'Live execution on {{nodeName}}', {
                  nodeName
                })
              : t('mmp.cluster.scheduler.liveProgress', 'Live execution progress')}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {cliInstallJob ? (
            <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2 py-0.5 font-mono text-3xs text-muted-foreground">
              {t('mmp.cluster.scheduler.cliInstallStatus', 'CLI {{status}}', {
                status: cliInstallJob.status
              })}
            </span>
          ) : null}
          <span
            className={cn(
              'inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-3xs font-medium',
              status === 'failed'
                ? 'border-destructive/40 bg-destructive/10 text-destructive'
                : status === 'succeeded'
                  ? 'border-status-success-border bg-status-success-background text-status-success'
                  : 'border-border bg-secondary text-muted-foreground'
            )}
          >
            {status}
          </span>
        </div>
      </div>

      {errorText ? <p className="text-xs text-destructive">{errorText}</p> : null}

      <pre
        ref={logRef}
        className="scrollbar-sleek max-h-36 overflow-auto rounded-xl border border-border/70 bg-background/80 p-2.5 font-mono text-2xs leading-relaxed whitespace-pre-wrap text-foreground/90"
      >
        {combinedLogs.length > 0
          ? combinedLogs.join('\n')
          : t('mmp.cluster.scheduler.awaitingStreamLogs', 'Streaming job logs from node…')}
      </pre>
    </div>
  )
}
