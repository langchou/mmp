import React from 'react'
import * as TabsPrimitive from 'radix-ui/tabs'
import { FileText, ListChecks, MessageSquare, RefreshCw } from 'lucide-react'
import { TabsContent } from '@/components/ui/tabs'
import {
  RAIL_CAPSULE_PILL_ACTIVE_CLASS,
  RAIL_CAPSULE_PILL_BASE_CLASS,
  RAIL_CAPSULE_PILL_IDLE_CLASS
} from '@/components/rail-page/RailPageFilterPill'
import { cn } from '@/lib/class-names'
import {
  resolvePullRequestRepo,
  type ItemDialogTab
} from '@/components/github/github-work-item-identity'
import { useTranslate } from '@/i18n/use-translate'
import type {
  GitHubAssignableUser,
  GitHubPRFile
} from '../../../../../shared/github/pull-requests/pull-request-types'
import type {
  GitHubWorkItem,
  GitHubWorkItemDetails
} from '../../../../../shared/github/work-items/work-item-types'
import type { PRCheckDetail } from '../../../../../shared/github/checks/check-types'
import type { PRComment } from '../../../../../shared/github/comments/comment-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { PullRequestPageProjectOrigin } from '../page-types'
import {
  patchCachedPRChecks,
  patchCachedPRReviewRequests,
  patchCachedWorkItemBody
} from '@/components/github-item-dialog/load-item-details/work-item-details-cache'
import { ChecksPanelLoadingAnnouncement } from '@/components/right-sidebar/checks-panel/presentation/checks-panel-loading-announcement'
import { ConversationTab } from '../conversation/tab'
import { ChecksTab } from '../checks/tab'
import { PRFilesCombinedDiffViewer } from '../files/combined-diff-viewer'
import { PRFilesLoading } from '../files/files-loading'
import { getBrokenChecks } from '../../../../../shared/source-control/checks/pr-checks-fix-prompt'

export function PullRequestPageTabs({
  tab,
  onTabChange,
  workItem,
  displayWorkItem,
  repoPath,
  effectiveRepoId,
  sourceContext,
  projectOrigin,
  body,
  bodyImageUrls,
  comments,
  files,
  filesUnavailable,
  checks,
  loading,
  detailsLoaded,
  details,
  detailsCacheKey,
  pendingViewedPaths,
  invalidateCurrentDetailsCache,
  appendOptimisticComment,
  handlePRFileViewedChange,
  onReviewRequestsChange,
  statusStrip,
  fixChecksRequested,
  onFixChecksRequestHandled,
  onFixingChecksChange
}: {
  tab: ItemDialogTab
  onTabChange: (value: ItemDialogTab) => void
  workItem: GitHubWorkItem
  displayWorkItem: GitHubWorkItem | null
  repoPath: string | null
  effectiveRepoId: string | null
  sourceContext?: TaskSourceContext | null
  projectOrigin: PullRequestPageProjectOrigin | undefined
  body: string
  bodyImageUrls?: Record<string, string>
  comments: PRComment[]
  files: GitHubPRFile[]
  filesUnavailable: boolean
  checks: PRCheckDetail[]
  loading: boolean
  detailsLoaded: boolean
  details: GitHubWorkItemDetails | null
  detailsCacheKey: string | null
  pendingViewedPaths: ReadonlySet<string>
  invalidateCurrentDetailsCache: () => void
  appendOptimisticComment: (comment: PRComment) => void
  handlePRFileViewedChange: (path: string, viewed: boolean) => Promise<boolean>
  onReviewRequestsChange?: (
    itemKey: { id: string; repoId: string },
    reviewRequests: GitHubAssignableUser[]
  ) => void
  /** Sits between the tab list and the scrolling content, so it stays put on every tab. */
  statusStrip: React.ReactNode
  fixChecksRequested: boolean
  onFixChecksRequestHandled: () => void
  onFixingChecksChange: (fixing: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const brokenChecksCount = getBrokenChecks(checks).length
  return (
    <TabsPrimitive.Root
      value={tab}
      onValueChange={(value) => onTabChange(value as ItemDialogTab)}
      className="flex h-full min-h-0 flex-col"
    >
      {/* Why: stays mounted across tabs so one polite status covers a sustained cold read. */}
      <ChecksPanelLoadingAnnouncement
        loading={loading && !detailsLoaded}
        reviewKey={detailsCacheKey ?? ''}
      />
      <div className="flex min-h-12 shrink-0 items-center border-b border-border/60 px-6 py-2">
        <TabsPrimitive.List className="flex items-center gap-1.5">
          <TabsPrimitive.Trigger
            value="conversation"
            className={cn(
              RAIL_CAPSULE_PILL_BASE_CLASS,
              tab === 'conversation' ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS
            )}
          >
            <MessageSquare className="size-3.5" />
            {t('auto.components.PullRequestPage.9e8d45700e', 'Conversation')}
          </TabsPrimitive.Trigger>
          <TabsPrimitive.Trigger
            value="checks"
            className={cn(
              RAIL_CAPSULE_PILL_BASE_CLASS,
              tab === 'checks' ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS
            )}
          >
            <ListChecks className="size-3.5" />
            {t('auto.components.PullRequestPage.94d95cf1f7', 'Checks')}
            {brokenChecksCount > 0 ? (
              <span className="ml-0.5 rounded-full bg-destructive/15 px-1.5 font-mono text-3xs text-destructive tabular-nums">
                <span aria-hidden="true">{brokenChecksCount}</span>
                <span className="sr-only">
                  {t(
                    'auto.components.PullRequestPage.statusChecksFailing',
                    '{{count}} checks failing',
                    { count: brokenChecksCount, defaultValue_one: '{{count}} check failing' }
                  )}
                </span>
              </span>
            ) : checks.length > 0 ? (
              <span className="font-mono text-3xs opacity-75 tabular-nums">{checks.length}</span>
            ) : null}
          </TabsPrimitive.Trigger>
          <TabsPrimitive.Trigger
            value="files"
            className={cn(
              RAIL_CAPSULE_PILL_BASE_CLASS,
              tab === 'files' ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS
            )}
          >
            <FileText className="size-3.5" />
            {t('auto.components.PullRequestPage.filesTab', 'Files')}
            {files.length > 0 && (
              <span className="font-mono text-3xs opacity-75 tabular-nums">
                {files.length > 999 ? '999+' : files.length}
              </span>
            )}
          </TabsPrimitive.Trigger>
        </TabsPrimitive.List>
      </div>
      {statusStrip}

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek">
        <TabsContent value="conversation" className="mt-0">
          <ConversationTab
            key={detailsCacheKey}
            item={displayWorkItem ?? workItem}
            repoPath={repoPath}
            repoId={effectiveRepoId}
            sourceContext={sourceContext}
            body={body}
            bodyImageUrls={bodyImageUrls}
            comments={comments}
            files={files}
            headSha={details?.headSha}
            baseSha={details?.baseSha}
            loading={loading}
            detailsLoaded={detailsLoaded}
            checks={checks}
            participants={details?.participants ?? []}
            projectOrigin={projectOrigin}
            onMutated={invalidateCurrentDetailsCache}
            onChecksUpdated={(nextChecks) => {
              if (detailsCacheKey) {
                patchCachedPRChecks(detailsCacheKey, nextChecks)
              }
            }}
            onBodyUpdated={(nextBody, representation) => {
              if (detailsCacheKey) {
                patchCachedWorkItemBody(detailsCacheKey, nextBody, representation)
              }
            }}
            onCommentAdded={appendOptimisticComment}
            onReviewersRequested={(nextReviewRequests) => {
              if (detailsCacheKey) {
                patchCachedPRReviewRequests(detailsCacheKey, nextReviewRequests)
              }
              onReviewRequestsChange?.(
                { id: workItem.id, repoId: workItem.repoId },
                nextReviewRequests
              )
            }}
          />
        </TabsContent>

        {/* Why: stay mounted so a Fix checks launch keeps its setup/fallback dialog when the user switches tabs. */}
        <TabsContent value="checks" forceMount className="mt-0 data-[state=inactive]:hidden">
          <ChecksTab
            item={workItem}
            repoPath={repoPath}
            repoId={effectiveRepoId}
            sourceContext={sourceContext}
            headSha={details?.headSha}
            checks={checks}
            loading={loading || !detailsLoaded}
            variant="page"
            fixRequested={fixChecksRequested && tab === 'checks'}
            onFixRequestHandled={onFixChecksRequestHandled}
            onFixingChange={onFixingChecksChange}
            onChecksUpdated={(nextChecks) => {
              if (detailsCacheKey) {
                patchCachedPRChecks(detailsCacheKey, nextChecks)
              }
            }}
          />
        </TabsContent>

        <TabsContent value="files" className="mt-0 h-full min-h-0 overflow-hidden">
          {loading && files.length === 0 ? (
            <PRFilesLoading />
          ) : filesUnavailable && files.length === 0 ? (
            // Why: fetch failed (rate limit/auth/unresolved remote); offer retry instead of implying the PR is empty.
            <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
              <div className="text-[12px] text-muted-foreground">
                {t(
                  'auto.components.PullRequestPage.filesUnavailable',
                  "Couldn't load changed files."
                )}
              </div>
              <button
                type="button"
                onClick={invalidateCurrentDetailsCache}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                <RefreshCw className="size-3.5" />
                {t('auto.components.PullRequestPage.filesRetry', 'Retry')}
              </button>
            </div>
          ) : files.length === 0 && !detailsLoaded ? (
            // Why: no read is running or owed (e.g. no repo route), so nothing confirms the PR changed no files.
            <div className="px-6 py-10 text-center text-[12px] text-muted-foreground">
              {t(
                'auto.components.sidebar.worktreeCardPrDisplay.prDetailsUnavailable',
                'PR details unavailable'
              )}
            </div>
          ) : files.length === 0 ? (
            <div className="px-6 py-10 text-center text-[12px] text-muted-foreground">
              {t('auto.components.PullRequestPage.6ad2c1ab9c', 'No files changed.')}
            </div>
          ) : (
            <PRFilesCombinedDiffViewer
              files={files}
              comments={comments}
              repoPath={repoPath ?? ''}
              repoId={effectiveRepoId ?? ''}
              sourceContext={sourceContext}
              prNumber={workItem.number}
              prRepo={resolvePullRequestRepo(workItem, projectOrigin)}
              prUrl={workItem.url}
              headSha={details?.headSha}
              baseSha={details?.baseSha}
              pendingViewedPaths={pendingViewedPaths}
              onCommentAdded={appendOptimisticComment}
              onViewedChange={handlePRFileViewedChange}
            />
          )}
        </TabsContent>
      </div>
    </TabsPrimitive.Root>
  )
}
