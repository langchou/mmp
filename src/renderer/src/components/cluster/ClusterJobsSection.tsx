import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Search, TerminalSquare, XCircle } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ClusterJobRecord } from '@/web/server-first/cluster-client'

type JobFilterKey = 'all' | 'active' | 'succeeded' | 'failed'

type ClusterJobsSectionProps = {
  jobs: readonly ClusterJobRecord[]
  selectedJobId: string | null
  onSelectJobId: (jobId: string) => void
}

export function formatClusterJobTitle(job: ClusterJobRecord, t: Translate): string {
  const agent = typeof job.payload.agentId === 'string' ? job.payload.agentId : ''
  switch (job.kind) {
    case 'cli-install':
      return t('mmp.cluster.jobs.cliInstall', 'Install {{agent}}', { agent })
    case 'cli-upgrade':
      return t('mmp.cluster.jobs.cliUpgrade', 'Upgrade {{agent}}', { agent })
    case 'cli-upgrade-all':
      return t('mmp.cluster.jobs.cliUpgradeAll', 'Upgrade all installed CLIs')
    case 'worker-self-update':
      return t('mmp.cluster.jobs.workerSelfUpdate', 'Worker probe self-update')
    case 'workspace-hydrate':
      return t('mmp.cluster.jobs.workspaceHydrate', 'Hydrate workspace {{project}}', {
        project: typeof job.payload.projectName === 'string' ? job.payload.projectName : ''
      })
    default:
      return job.kind
  }
}

export function ClusterJobsSection({
  jobs,
  selectedJobId,
  onSelectJobId
}: ClusterJobsSectionProps): React.JSX.Element | null {
  const t = useTranslate()
  const [statusFilter, setStatusFilter] = useState<JobFilterKey>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const logPreRef = useRef<HTMLPreElement>(null)
  const shouldAutoScrollRef = useRef(true)

  const counts = useMemo(() => {
    let active = 0
    let succeeded = 0
    let failed = 0
    for (const job of jobs) {
      if (job.status === 'running' || job.status === 'queued') {
        active += 1
      } else if (job.status === 'succeeded') {
        succeeded += 1
      } else {
        failed += 1
      }
    }
    return { active, succeeded, failed }
  }, [jobs])

  const filteredJobs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return jobs.filter((job) => {
      if (statusFilter === 'active' && job.status !== 'running' && job.status !== 'queued') {
        return false
      }
      if (statusFilter === 'succeeded' && job.status !== 'succeeded') {
        return false
      }
      if (statusFilter === 'failed' && job.status !== 'failed') {
        return false
      }
      if (!query) {
        return true
      }
      const haystack = [
        job.id,
        job.kind,
        job.nodeName,
        job.error ?? '',
        typeof job.payload.agentId === 'string' ? job.payload.agentId : '',
        typeof job.payload.projectName === 'string' ? job.payload.projectName : ''
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(query)
    })
  }, [jobs, searchQuery, statusFilter])

  const activeJob = useMemo(
    () =>
      filteredJobs.find((job) => job.id === selectedJobId) ??
      filteredJobs[0] ??
      jobs.find((job) => job.id === selectedJobId) ??
      jobs[0] ??
      null,
    [filteredJobs, jobs, selectedJobId]
  )

  const activeJobId = activeJob?.id ?? null
  const activeLogCount = activeJob?.logs.length ?? 0

  useEffect(() => {
    shouldAutoScrollRef.current = true
  }, [activeJobId])

  useEffect(() => {
    const el = logPreRef.current
    if (el && shouldAutoScrollRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [activeJobId, activeLogCount])

  if (jobs.length === 0) {
    return null
  }

  const filterTabs: { key: JobFilterKey; label: string; count: number }[] = [
    { key: 'all', label: t('mmp.cluster.filter.all', 'All'), count: jobs.length },
    { key: 'active', label: t('mmp.cluster.jobs.filterActive', 'Running'), count: counts.active },
    {
      key: 'succeeded',
      label: t('mmp.cluster.jobs.filterSucceeded', 'Succeeded'),
      count: counts.succeeded
    },
    { key: 'failed', label: t('mmp.cluster.jobs.filterFailed', 'Failed'), count: counts.failed }
  ]

  return (
    <section className="mmp-bento-card space-y-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            {t('mmp.cluster.jobs.sectionTitle', 'Remote Provisioning & Update Jobs')}
          </h2>
          <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2 py-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
            {jobs.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {filterTabs.map((tab) => {
              const active = statusFilter === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-2xs font-medium transition-colors',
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
          <div className="relative w-44">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              density="compact"
              inset="leadingIcon"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('mmp.cluster.jobs.searchPlaceholder', 'Filter jobs…')}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-3.5 lg:grid-cols-[280px_1fr]">
        <div className="scrollbar-sleek max-h-72 space-y-1.5 overflow-y-auto pr-1">
          {filteredJobs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
              {t('mmp.cluster.jobs.emptyFiltered', 'No jobs match the current filter.')}
            </div>
          ) : (
            filteredJobs.map((job) => {
              const selected = activeJob?.id === job.id
              return (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => onSelectJobId(job.id)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors',
                    selected
                      ? 'border-border bg-accent text-foreground'
                      : 'border-transparent bg-secondary/40 text-muted-foreground hover:bg-secondary/80 hover:text-foreground'
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">
                      {formatClusterJobTitle(job, t)}
                    </div>
                    <div className="truncate text-2xs text-muted-foreground">{job.nodeName}</div>
                  </div>
                  {job.status === 'running' || job.status === 'queued' ? (
                    <Loader2 className="size-3.5 shrink-0 animate-spin text-foreground" />
                  ) : job.status === 'succeeded' ? (
                    <CheckCircle2 className="size-3.5 shrink-0 text-status-success" />
                  ) : (
                    <XCircle className="size-3.5 shrink-0 text-destructive" />
                  )}
                </button>
              )
            })
          )}
        </div>

        {activeJob ? (
          <div className="flex min-h-48 flex-col rounded-xl border border-border bg-background/80 p-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border/60 pb-2 text-xs">
              <div className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                <TerminalSquare className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">
                  {formatClusterJobTitle(activeJob, t)} · {activeJob.nodeName}
                </span>
              </div>
              <span
                className={cn(
                  'inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 font-mono text-3xs font-medium',
                  activeJob.status === 'failed'
                    ? 'border-destructive/40 bg-destructive/10 text-destructive'
                    : activeJob.status === 'succeeded'
                      ? 'border-status-success-border bg-status-success-background text-status-success'
                      : 'border-border bg-secondary text-muted-foreground'
                )}
              >
                {activeJob.status}
              </span>
            </div>
            {activeJob.error ? (
              <p className="mb-2 text-xs text-destructive">{activeJob.error}</p>
            ) : null}
            <pre
              ref={logPreRef}
              onScroll={(event) => {
                const el = event.currentTarget
                shouldAutoScrollRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
              }}
              className="scrollbar-sleek max-h-56 flex-1 overflow-auto font-mono text-2xs leading-relaxed whitespace-pre-wrap text-foreground/90"
            >
              {activeJob.logs.length > 0
                ? activeJob.logs.join('\n')
                : t('mmp.cluster.jobs.awaitingLogs', 'Waiting for job output logs…')}
            </pre>
          </div>
        ) : null}
      </div>
    </section>
  )
}
