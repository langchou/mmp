import type { TaskPageComposerActionsModel } from '../use-task-page-composer-actions'
import LinearIssueWorkspace from '@/components/task-page/linear/issue-workspace/LinearIssueWorkspace'
import { LoaderCircle } from 'lucide-react'
import { LinearIcon } from '@/components/task-page/task-page-localized-options'
import { useTranslate } from '@/i18n/use-translate'
import { TaskPageLinearProjectOverview } from './projects/ProjectOverview'
import { TaskPageLinearProjectList } from './projects/ProjectList'
import { TaskPageLinearCustomViewList } from './views/CustomViewList'
import { TaskPageLinearCustomViewProjects } from './views/CustomViewProjects'
import { TaskPageLinearIssueList } from './issues/IssueList'
export function TaskPageLinearContent({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element | null {
  const t = useTranslate()
  const {
    linearStatusReady,
    linearConnected,
    taskSource,
    selectedLinearIssue,
    linearDetailSourceContext,
    openRelatedLinearIssue,
    closeTaskDetailPage,
    linearMode,
    selectedLinearProject,
    linearProjectTab,
    selectedLinearCustomView,
    activeLinearIssueContextLabel,
    setLinearConnectOpen,
    handleUseLinearItem
  } = model
  return taskSource === 'linear' && selectedLinearIssue ? (
    <LinearIssueWorkspace
      issue={selectedLinearIssue}
      variant="page"
      backLabel={
        activeLinearIssueContextLabel ?? t('taskProviders.linear.listLabel', 'Linear list')
      }
      onUse={handleUseLinearItem}
      onOpenIssue={openRelatedLinearIssue}
      onClose={closeTaskDetailPage}
      sourceContext={linearDetailSourceContext}
    />
  ) : !linearStatusReady ? (
    <div className="mt-4 flex items-center justify-center py-14">
      <LoaderCircle className="size-5 animate-spin text-muted-foreground" />
    </div>
  ) : !linearConnected ? (
    <div className="mmp-bento-card mx-(--rail-page-gutter) mt-6 flex flex-col items-center justify-center rounded-2xl border border-border bg-card px-6 py-14 text-center">
      <div className="mmp-silver-emblem mb-4 flex size-12 items-center justify-center rounded-xl">
        <LinearIcon className="size-5" />
      </div>
      <p className="text-base font-semibold tracking-tight text-foreground">
        {t('auto.components.TaskPage.6d56559467', 'Connect your Linear account')}
      </p>
      <p className="mt-2 max-w-sm text-xs leading-5 text-muted-foreground">
        {t(
          'auto.components.TaskPage.228b25028f',
          'Browse and start work on your assigned Linear issues directly from here.'
        )}
      </p>
      <button
        type="button"
        onClick={() => {
          setLinearConnectOpen(true)
        }}
        className="mt-5 inline-flex h-8 cursor-pointer items-center justify-center rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90"
      >
        {t('auto.components.TaskPage.851017590d', 'Add Linear access')}
      </button>
    </div>
  ) : selectedLinearProject && linearProjectTab === 'overview' ? (
    <TaskPageLinearProjectOverview model={model} />
  ) : linearMode === 'projects' && !selectedLinearProject ? (
    <TaskPageLinearProjectList model={model} />
  ) : linearMode === 'views' && !selectedLinearCustomView ? (
    <TaskPageLinearCustomViewList model={model} />
  ) : selectedLinearCustomView?.model === 'project' && !selectedLinearProject ? (
    <TaskPageLinearCustomViewProjects model={model} />
  ) : (
    <TaskPageLinearIssueList model={model} />
  )
}
