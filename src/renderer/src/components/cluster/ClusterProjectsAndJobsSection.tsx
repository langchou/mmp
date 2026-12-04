import React, { useMemo, useState } from 'react'
import {
  CheckCircle2,
  FolderGit2,
  Loader2,
  Plus,
  TerminalSquare,
  Trash2,
  XCircle
} from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  deleteClusterProject,
  refreshSharedClusterOverview,
  upsertClusterProject,
  type ClusterJobRecord,
  type ClusterProjectRecord
} from '@/web/server-first/cluster-client'

type ClusterProjectsAndJobsSectionProps = {
  projects: ClusterProjectRecord[]
  jobs: ClusterJobRecord[]
  selectedJobId: string | null
  onSelectJobId: (jobId: string) => void
}

async function runSavingProjectTask(
  setSavingProject: (saving: boolean) => void,
  task: () => Promise<void>
): Promise<void> {
  setSavingProject(true)
  try {
    await task()
  } finally {
    setSavingProject(false)
  }
}

function formatJobTitle(job: ClusterJobRecord, t: Translate): string {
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

export function ClusterProjectsAndJobsSection({
  projects,
  jobs,
  selectedJobId,
  onSelectJobId
}: ClusterProjectsAndJobsSectionProps): React.JSX.Element {
  const t = useTranslate()
  const [gitUrl, setGitUrl] = useState('')
  const [defaultBranch, setDefaultBranch] = useState('main')
  const [requiredLabels, setRequiredLabels] = useState('')
  const [savingProject, setSavingProject] = useState(false)

  const activeJob = useMemo(
    () => jobs.find((job) => job.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  )

  const handleAddProject = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!gitUrl.trim()) {
      return
    }
    await runSavingProjectTask(setSavingProject, async () => {
      try {
        const labels = requiredLabels
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
        const res = await upsertClusterProject({
          gitUrl: gitUrl.trim(),
          defaultBranch: defaultBranch.trim() || 'main',
          requiredLabels: labels
        })
        toast.success(
          t(
            'mmp.cluster.projects.addedSuccess',
            'Cluster project {{name}} registered for automatic scheduling',
            { name: res.project.name }
          )
        )
        setGitUrl('')
        setRequiredLabels('')
        void refreshSharedClusterOverview()
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : t('mmp.cluster.projects.addError', 'Failed to add cluster project')
        )
      }
    })
  }

  const handleDeleteProject = async (projectId: string, name: string) => {
    try {
      await deleteClusterProject(projectId)
      toast.success(
        t('mmp.cluster.projects.removedSuccess', 'Removed {{name}} from cluster project pool', {
          name
        })
      )
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('mmp.cluster.projects.removeError', 'Failed to delete cluster project')
      )
    }
  }

  return (
    <>
      <section className="mmp-bento-card space-y-4 rounded-2xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                {t('mmp.cluster.projects.title', 'Cluster Project Pool')}
              </h2>
              <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2 py-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
                {projects.length}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(
                'mmp.cluster.projects.description',
                'Register a Git repository once so Master can automatically schedule isolated worktrees onto the best node.'
              )}
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleAddProject(e)}
          className="grid gap-2.5 sm:grid-cols-[1fr_110px_140px_auto]"
        >
          <Input
            density="compact"
            value={gitUrl}
            onChange={(e) => setGitUrl(e.target.value)}
            placeholder={t(
              'mmp.cluster.projects.gitUrlPlaceholder',
              'Paste Git URL (https://github.com/org/repo.git or git@...)'
            )}
          />
          <Input
            density="compact"
            value={defaultBranch}
            onChange={(e) => setDefaultBranch(e.target.value)}
            placeholder={t('mmp.cluster.projects.defaultBranchPlaceholder', 'Default branch')}
          />
          <Input
            density="compact"
            value={requiredLabels}
            onChange={(e) => setRequiredLabels(e.target.value)}
            placeholder={t('mmp.cluster.projects.labelsPlaceholder', 'Labels (e.g. gpu)')}
          />
          <button
            type="submit"
            disabled={savingProject || !gitUrl.trim()}
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
          >
            {savingProject ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Plus className="size-3.5" />
            )}
            <span>{t('mmp.cluster.projects.addButton', 'Add to Cluster')}</span>
          </button>
        </form>

        {projects.length > 0 ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {projects.map((project) => (
              <div
                key={project.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate text-xs font-medium text-foreground">
                      {project.name}
                    </span>
                    <span className="inline-flex items-center rounded-full border border-border bg-secondary px-2 py-0.5 font-mono text-3xs text-muted-foreground">
                      {project.defaultBranch}
                    </span>
                    {project.requiredLabels.map((label) => (
                      <span
                        key={label}
                        className="inline-flex items-center rounded-full border border-border bg-accent px-2 py-0.5 text-3xs text-foreground"
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 truncate font-mono text-2xs text-muted-foreground">
                    {project.gitUrl}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t('mmp.cluster.projects.removeAria', 'Remove project {{name}}', {
                    name: project.name
                  })}
                  onClick={() => void handleDeleteProject(project.id, project.name)}
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {jobs.length > 0 ? (
        <section className="mmp-bento-card space-y-4 rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              {t('mmp.cluster.jobs.sectionTitle', 'Remote Provisioning & Update Jobs')}
            </h2>
            <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2 py-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
              {jobs.length}
            </span>
          </div>
          <div className="grid gap-3.5 lg:grid-cols-[280px_1fr]">
            <div className="scrollbar-sleek max-h-60 space-y-1.5 overflow-y-auto pr-1">
              {jobs.slice(0, 25).map((job) => {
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
                        {formatJobTitle(job, t)}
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
              })}
            </div>

            {activeJob ? (
              <div className="flex min-h-44 flex-col rounded-xl border border-border bg-background/80 p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border/60 pb-2 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <TerminalSquare className="size-3.5 text-muted-foreground" />
                    <span>
                      {formatJobTitle(activeJob, t)} · {activeJob.nodeName}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-3xs font-medium',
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
                <pre className="scrollbar-sleek max-h-48 flex-1 overflow-auto font-mono text-2xs leading-relaxed whitespace-pre-wrap text-foreground/90">
                  {activeJob.logs.length > 0
                    ? activeJob.logs.join('\n')
                    : t('mmp.cluster.jobs.awaitingLogs', 'Waiting for job output logs…')}
                </pre>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </>
  )
}
