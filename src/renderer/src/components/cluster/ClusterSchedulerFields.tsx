import React from 'react'
import { FolderGit2, Plus } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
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
import { cn } from '@/lib/class-names'
import type { ClusterNodeSummary, ClusterProjectRecord } from '@/web/server-first/cluster-client'

export type SchedulerCliOption = {
  id: string
  name: string
  binary: string
  category: 'primary' | 'ecosystem'
}

type ClusterSchedulerFieldsProps = {
  nodes: readonly ClusterNodeSummary[]
  onlineNodeCount: number
  projects: readonly ClusterProjectRecord[]
  activeProject: ClusterProjectRecord | null
  gitUrlDraft: string
  baseBranch: string
  branchName: string
  preferredNodeId: string
  selectedCli: string
  cliOptions: readonly SchedulerCliOption[]
  autoInstallMissingCli: boolean
  onSelectProject: (project: ClusterProjectRecord | null) => void
  onGitUrlDraftChange: (value: string) => void
  onBaseBranchChange: (value: string) => void
  onBranchNameChange: (value: string) => void
  onPreferredNodeIdChange: (value: string) => void
  onSelectCli: (cliId: string) => void
  onAutoInstallMissingCliChange: (checked: boolean) => void
  onOpenJoinDialog: () => void
  onManageCluster: () => void
}

export function ClusterSchedulerFields({
  nodes,
  onlineNodeCount,
  projects,
  activeProject,
  gitUrlDraft,
  baseBranch,
  branchName,
  preferredNodeId,
  selectedCli,
  cliOptions,
  autoInstallMissingCli,
  onSelectProject,
  onGitUrlDraftChange,
  onBaseBranchChange,
  onBranchNameChange,
  onPreferredNodeIdChange,
  onSelectCli,
  onAutoInstallMissingCliChange,
  onOpenJoinDialog,
  onManageCluster
}: ClusterSchedulerFieldsProps): React.JSX.Element {
  const t = useTranslate()
  const primaryClis = cliOptions.filter((item) => item.category === 'primary')
  const ecosystemClis = cliOptions.filter((item) => item.category !== 'primary')

  return (
    <>
      <div className="mmp-bento-card flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-3">
        <div className="flex items-center gap-2 text-xs">
          <span
            aria-hidden="true"
            className="size-3 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
          />
          <span className="font-medium text-foreground tabular-nums">
            {t('mmp.cluster.scheduler.onlineSummary', 'Cluster online {{online}}/{{total}}', {
              online: onlineNodeCount,
              total: nodes.length
            })}
          </span>
          <span className="text-muted-foreground">
            {onlineNodeCount <= 1
              ? t('mmp.cluster.scheduler.masterOnly', 'Master built-in node only')
              : t('mmp.cluster.scheduler.autoBalancing', 'Automatic Master load balancing')}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenJoinDialog}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-secondary/70 px-3 py-1 text-2xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            <Plus className="size-3" />
            <span>{t('mmp.cluster.scheduler.joinHost', 'Join host')}</span>
          </button>
          <button
            type="button"
            onClick={onManageCluster}
            className="inline-flex cursor-pointer items-center rounded-full border border-transparent bg-secondary/50 px-3 py-1 text-2xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            {t('mmp.cluster.scheduler.manageCluster', 'Manage cluster')}
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-muted-foreground">
            {t(
              'mmp.cluster.scheduler.projectRepoLabel',
              'Project repository (shared across all cluster nodes)'
            )}
          </label>
          {projects.length > 0 ? (
            <button
              type="button"
              className="cursor-pointer text-xs text-foreground underline-offset-4 hover:underline"
              onClick={() => onSelectProject(activeProject ? null : (projects[0] ?? null))}
            >
              {activeProject
                ? t('mmp.cluster.scheduler.pasteNewRepoUrl', '+ Paste new repo URL')
                : t('mmp.cluster.scheduler.selectExistingProject', 'Select cluster project')}
            </button>
          ) : null}
        </div>

        {activeProject ? (
          <div className="flex flex-wrap gap-1.5">
            {projects.map((project) => {
              const selected = project.id === activeProject.id
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => onSelectProject(project)}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors',
                    selected
                      ? 'border-border bg-accent font-medium text-foreground'
                      : 'border-transparent bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'
                  )}
                >
                  <FolderGit2 className="size-3.5" />
                  <span>{project.name}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <Input
            density="compact"
            value={gitUrlDraft}
            onChange={(e) => onGitUrlDraftChange(e.target.value)}
            placeholder={t(
              'mmp.cluster.scheduler.gitUrlPlaceholder',
              'https://github.com/org/repo.git or git@github.com:org/repo.git'
            )}
            autoFocus
          />
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-cluster-cli">
            {t('mmp.cluster.scheduler.agentCliLabel', 'Coding Agent CLI')}
          </label>
          <Select value={selectedCli} onValueChange={onSelectCli}>
            <SelectTrigger id="mmp-cluster-cli" size="sm" density="compact" className="w-full">
              <SelectValue
                placeholder={t('mmp.cluster.scheduler.selectAgentCli', 'Select coding agent CLI')}
              />
            </SelectTrigger>
            <SelectContent position="popper">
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
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-cluster-node">
            {t('mmp.cluster.scheduler.targetNodeLabel', 'Target node')}
          </label>
          <Select value={preferredNodeId} onValueChange={onPreferredNodeIdChange}>
            <SelectTrigger id="mmp-cluster-node" size="sm" density="compact" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="auto">
                {t('mmp.cluster.scheduler.autoTarget', 'Auto-select best node (cache & capacity)')}
              </SelectItem>
              {nodes.map((node) => (
                <SelectItem key={node.id} value={node.id} disabled={node.status !== 'online'}>
                  {node.name} ·{' '}
                  {node.status === 'online'
                    ? t('mmp.cluster.status.online', 'Online')
                    : node.status === 'updating'
                      ? t('mmp.cluster.status.updating', 'Updating')
                      : t('mmp.cluster.status.offline', 'Offline')}
                  {node.cordoned ? ` (${t('mmp.cluster.status.cordoned', 'Cordoned')})` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            className="text-xs font-medium text-muted-foreground"
            htmlFor="mmp-cluster-base-branch"
          >
            {t('mmp.cluster.scheduler.baseBranchLabel', 'Base branch')}
          </label>
          <Input
            id="mmp-cluster-base-branch"
            density="compact"
            value={baseBranch}
            onChange={(e) => onBaseBranchChange(e.target.value)}
            placeholder={t('mmp.cluster.scheduler.baseBranchPlaceholder', 'main')}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-cluster-branch">
            {t('mmp.cluster.scheduler.branchLabel', 'Worktree branch (optional)')}
          </label>
          <Input
            id="mmp-cluster-branch"
            density="compact"
            value={branchName}
            onChange={(e) => onBranchNameChange(e.target.value)}
            placeholder={t(
              'mmp.cluster.scheduler.branchPlaceholder',
              'Leave empty to auto-generate'
            )}
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Checkbox
          id="mmp-cluster-auto-install-cli"
          checked={autoInstallMissingCli}
          onCheckedChange={(checked) => onAutoInstallMissingCliChange(checked === true)}
        />
        <label
          htmlFor="mmp-cluster-auto-install-cli"
          className="cursor-pointer text-xs text-muted-foreground"
        >
          {t(
            'mmp.cluster.scheduler.autoInstallCli',
            'Automatically install the selected CLI if missing on the target node'
          )}
        </label>
      </div>
    </>
  )
}
