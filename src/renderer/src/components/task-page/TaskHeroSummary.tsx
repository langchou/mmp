import React from 'react'
import { FolderKanban, GitPullRequest, Layers } from 'lucide-react'
import { RAIL_PAGE_GUTTER_X } from '@/components/rail-page/RailPage'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { TaskPageComposerActionsModel } from './use-task-page-composer-actions'

export function TaskHeroSummary({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element {
  const t = useTranslate()
  const {
    taskSource,
    visibleSourceOptions,
    activeGithubTaskKind,
    githubMode,
    filteredWorkItems,
    selectedRepos,
    allWorktrees,
    linearConnected,
    linearIssues,
    linearTeamOptions,
    jiraConnected,
    displayedJiraIssues,
    sortedAvailableJiraProjects
  } = model

  const activeProvider =
    visibleSourceOptions.find((source) => source.id === taskSource) ?? visibleSourceOptions[0]
  const SourceIcon = activeProvider?.Icon ?? Layers

  let shownCount = 0
  let openCount = 0
  let scopeCount = 0
  let categoryLabel = t('worktreeJumpPalette.tasksHeader', 'Tasks')

  if (taskSource === 'github') {
    shownCount = filteredWorkItems.length
    openCount = filteredWorkItems.filter(
      (item) => item.state === 'open' || item.state === 'draft'
    ).length
    scopeCount = selectedRepos.length
    categoryLabel =
      githubMode === 'project'
        ? 'GitHub Projects'
        : activeGithubTaskKind === 'prs'
          ? 'GitHub Pull Requests'
          : 'GitHub Issues'
  } else if (taskSource === 'linear') {
    shownCount = linearIssues.length
    openCount = linearConnected ? linearIssues.length : 0
    scopeCount = linearTeamOptions.length
    categoryLabel = 'Linear Issues'
  } else if (taskSource === 'jira') {
    shownCount = displayedJiraIssues.length
    openCount = jiraConnected ? displayedJiraIssues.length : 0
    scopeCount = sortedAvailableJiraProjects.length
    categoryLabel = 'Jira Issues'
  } else {
    shownCount = 0
    openCount = 0
    scopeCount = selectedRepos.length
    categoryLabel = activeProvider?.label ?? 'GitLab'
  }

  const vitalityPct =
    shownCount > 0 ? Math.max(8, Math.min(100, Math.round((openCount / shownCount) * 100))) : 0

  return (
    <section
      className={cn(
        'shrink-0 border-b border-border/60 py-4 @max-[40rem]/rail-page:hidden',
        RAIL_PAGE_GUTTER_X
      )}
    >
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-3.5 lg:col-span-7">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span className="font-medium text-foreground/90">{categoryLabel}</span>
              <span className="tabular-nums">
                {t('auto.components.TaskPage.shownCount', '{{count}} shown', {
                  count: shownCount,
                  defaultValue_one: '{{count}} shown'
                })}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                  {openCount}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('auto.components.TaskPage.154b0fa623', 'Status')}
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {shownCount > 0 ? `${vitalityPct}%` : '—'}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className={cn(
                  'h-full rounded-full transition-[width] duration-300',
                  shownCount > 0 ? 'mmp-vitality-bar bg-status-success' : 'bg-muted-foreground/30'
                )}
                style={{ width: `${vitalityPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-5 pt-0.5">
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {t('worktreeJumpPalette.tasksHeader', 'Tasks')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {shownCount}
              </div>
            </div>
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {t('auto.components.TaskPage.linearWorktreesColumn', 'Workspaces')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {allWorktrees.length}
              </div>
            </div>
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {activeProvider?.label ?? t('mmp.tasks.hero.source', 'Source')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {scopeCount}
              </div>
            </div>
          </div>
        </div>

        <div className="mmp-bento-card flex flex-col justify-between gap-3.5 rounded-2xl border border-border bg-card p-4 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-2xs text-muted-foreground">
                {activeProvider?.label ?? t('mmp.tasks.hero.source', 'Source')}
              </div>
              <div className="mt-0.5 truncate text-base font-semibold tracking-tight text-foreground">
                {categoryLabel}
              </div>
            </div>
            <span className="inline-flex size-2.5 shrink-0 rounded-full border-2 border-status-success bg-status-success-background" />
          </div>

          <div className="flex items-end justify-between gap-3">
            <div className="mmp-silver-emblem flex h-10 w-14 shrink-0 items-center justify-center rounded-xl">
              {taskSource === 'github' && activeGithubTaskKind === 'prs' ? (
                <GitPullRequest className="size-4" />
              ) : SourceIcon ? (
                <SourceIcon className="size-4" />
              ) : (
                <FolderKanban className="size-4" />
              )}
            </div>
            <div className="min-w-0 text-right">
              <div className="text-2xs text-muted-foreground">
                {t('auto.components.TaskPage.linearWorktreesColumn', 'Workspaces')}
              </div>
              <div className="mt-0.5 text-sm font-semibold tracking-tight text-foreground tabular-nums">
                {t('mmp.tasks.hero.activeAndScopes', '{{active}} active · {{scopes}} scopes', {
                  active: allWorktrees.length,
                  scopes: scopeCount
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
