import React, { useState } from 'react'
import { FolderGit2, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import {
  deleteClusterProject,
  refreshSharedClusterOverview,
  upsertClusterProject,
  type ClusterAgentCatalogEntry,
  type ClusterJobRecord,
  type ClusterProjectRecord
} from '@/web/server-first/cluster-client'
import { ClusterJobsSection } from './ClusterJobsSection'

const EMPTY_CATALOG: readonly ClusterAgentCatalogEntry[] = []
const PREFERRED_CLI_AUTO = '__auto__'

type ClusterProjectsAndJobsSectionProps = {
  projects: ClusterProjectRecord[]
  jobs: ClusterJobRecord[]
  catalog?: readonly ClusterAgentCatalogEntry[]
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

export function ClusterProjectsAndJobsSection({
  projects,
  jobs,
  catalog = EMPTY_CATALOG,
  selectedJobId,
  onSelectJobId
}: ClusterProjectsAndJobsSectionProps): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [gitUrl, setGitUrl] = useState('')
  const [projectName, setProjectName] = useState('')
  const [defaultBranch, setDefaultBranch] = useState('main')
  const [requiredLabels, setRequiredLabels] = useState('')
  const [preferredCli, setPreferredCli] = useState(PREFERRED_CLI_AUTO)
  const [savingProject, setSavingProject] = useState(false)

  const primaryClis = catalog.filter((item) => item.category === 'primary')
  const ecosystemClis = catalog.filter((item) => item.category !== 'primary')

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
        const trimmedName = projectName.trim()
        const res = await upsertClusterProject({
          gitUrl: gitUrl.trim(),
          ...(trimmedName ? { name: trimmedName } : {}),
          defaultBranch: defaultBranch.trim() || 'main',
          requiredLabels: labels,
          preferredCli: preferredCli === PREFERRED_CLI_AUTO ? null : preferredCli
        })
        toast.success(
          t(
            'mmp.cluster.projects.addedSuccess',
            'Cluster project {{name}} registered for automatic scheduling',
            { name: res.project.name }
          )
        )
        setGitUrl('')
        setProjectName('')
        setRequiredLabels('')
        setPreferredCli(PREFERRED_CLI_AUTO)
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
    const confirmed = await confirm({
      title: t('mmp.cluster.projects.removeConfirmTitle', 'Remove project {{name}}?', { name }),
      description: t(
        'mmp.cluster.projects.removeConfirmDescription',
        'Removes this repository from the cluster scheduling pool. Existing cached repositories and worktrees on nodes are kept intact.'
      ),
      confirmLabel: t('mmp.cluster.projects.removeConfirmAction', 'Remove project'),
      confirmVariant: 'destructive'
    })
    if (!confirmed) {
      return
    }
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

        <form onSubmit={(e) => void handleAddProject(e)} className="space-y-2.5">
          <div className="grid gap-2.5 sm:grid-cols-[1.5fr_1fr]">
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
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder={t('mmp.cluster.projects.namePlaceholder', 'Project name (optional)')}
            />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-[120px_1fr_180px_auto]">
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
            <Select value={preferredCli} onValueChange={setPreferredCli}>
              <SelectTrigger size="sm" density="compact" className="w-full">
                <SelectValue
                  placeholder={t('mmp.cluster.projects.preferredCliPlaceholder', 'Preferred CLI')}
                />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={PREFERRED_CLI_AUTO}>
                  {t('mmp.cluster.projects.preferredCliAuto', 'Any CLI (auto)')}
                </SelectItem>
                {primaryClis.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel>
                      {t('mmp.cluster.scheduler.primaryClis', 'Primary Agents')}
                    </SelectLabel>
                    {primaryClis.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name} ({item.binary})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
                {ecosystemClis.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel>
                      {t('mmp.cluster.scheduler.ecosystemClis', 'Ecosystem Agents')}
                    </SelectLabel>
                    {ecosystemClis.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name} ({item.binary})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
              </SelectContent>
            </Select>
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
          </div>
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
                    {project.preferredCli ? (
                      <span className="inline-flex items-center rounded-full border border-status-success-border bg-status-success-background px-2 py-0.5 font-mono text-3xs text-status-success">
                        {project.preferredCli}
                      </span>
                    ) : null}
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

      <ClusterJobsSection jobs={jobs} selectedJobId={selectedJobId} onSelectJobId={onSelectJobId} />
    </>
  )
}
