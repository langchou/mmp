import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { AlertTriangle, ExternalLink, FolderPlus, GitBranchPlus, Server, X } from 'lucide-react'
import { ClusterJoinNodeDialog } from '@/components/cluster/ClusterJoinNodeDialog'
import { isServerFirstWebClient } from '@/web/server-first/cluster-client'
import { useAppStore } from '../../../store/index'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../shared/repository/repo-types'
import {
  dismissPreflightIssue,
  githubProjectKeys,
  isPreflightIssueDismissed
} from './landing-preflight-dismissal'
import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'
import { useTranslate } from '@/i18n/use-translate'
import type { PreflightIssue } from './landing-preflight-issues'
import { useLandingPreflightRuntime } from './landing-preflight-runtime'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import {
  LANDING_ACTION_BUTTON_CLASS,
  LANDING_PRIMARY_ACTION_BUTTON_CLASS,
  LandingBrand,
  LandingShortcutList,
  type LandingShortcutItem
} from './landing-layout'

function dismissedPreflightIssueIds(issues: PreflightIssue[], repos: readonly Repo[]): Set<string> {
  return new Set(
    issues
      .filter((issue) => issue.dismissible && isPreflightIssueDismissed(issue.id, repos))
      .map((issue) => issue.id)
  )
}

function PreflightBanner({
  issues,
  repos
}: {
  issues: PreflightIssue[]
  repos: readonly Repo[]
}): React.JSX.Element | null {
  const t = useTranslate()
  const githubKey = githubProjectKeys(repos).join('|')
  const [dismissed, setDismissed] = useState<Set<string>>(() =>
    dismissedPreflightIssueIds(issues, repos)
  )

  const reseedDismissed = useEffectEvent(() =>
    setDismissed(dismissedPreflightIssueIds(issues, repos))
  )
  useEffect(() => {
    reseedDismissed()
  }, [githubKey])

  const visibleIssues = issues.filter((issue) => !dismissed.has(issue.id))
  if (visibleIssues.length === 0) {
    return null
  }

  const dismiss = (issue: PreflightIssue): void => {
    dismissPreflightIssue(issue.id, repos)
    setDismissed((prev) => new Set(prev).add(issue.id))
  }

  return (
    <div className="w-full max-w-sm space-y-1.5 rounded-xl border border-border bg-secondary/40 p-3">
      {visibleIssues.map((issue) => (
        <div
          key={issue.id}
          className="flex items-start gap-3 rounded-lg px-1 py-1.5 first:pt-0 last:pb-0"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-warning" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-[13px] leading-snug font-medium text-foreground">{issue.title}</p>
            <p className="text-xs leading-snug text-muted-foreground">{issue.description}</p>
            <button
              type="button"
              className="mt-1 inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
              onClick={(event) => openAppHttpLink(issue.fixUrl, { event })}
            >
              <span>{issue.fixLabel}</span>
              <ExternalLink className="size-3" />
            </button>
          </div>
          {issue.dismissible ? (
            <button
              type="button"
              className="-mt-0.5 -mr-1 shrink-0 cursor-pointer rounded-full p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              onClick={() => dismiss(issue)}
              aria-label={t('auto.components.Landing.preflightDismiss', 'Dismiss')}
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      ))}
    </div>
  )
}

export default function Landing(): React.JSX.Element {
  const t = useTranslate()
  const repos = useAppStore((s) => s.repos)
  const openModal = useAppStore((s) => s.openModal)
  const openClusterPage = useAppStore((s) => s.openClusterPage)
  const isClusterWebMode = isServerFirstWebClient()
  const [joinNodeOpen, setJoinNodeOpen] = useState(false)

  const createActionLabel =
    repos.length > 0 && repos.every((repo) => isGitRepoKind(repo))
      ? t('auto.components.NewWorkspaceComposerModal.createWorktree', 'Create worktree')
      : t('auto.components.NewWorkspaceComposerModal.createWorkspace', 'Create workspace')
  const moveUpLabel = t('auto.components.Landing.moveUpWorkspace', 'Move up workspace')
  const moveDownLabel = t('auto.components.Landing.moveDownWorkspace', 'Move down workspace')
  const hasProjects = repos.length > 0

  const { preflightIssues } = useLandingPreflightRuntime()

  const createWorktreeShortcut = useShortcutKeyDetails('workspace.create')
  const previousWorktreeShortcut = useShortcutKeyDetails('worktree.navigateUp')
  const nextWorktreeShortcut = useShortcutKeyDetails('worktree.navigateDown')
  const shortcuts = useMemo<LandingShortcutItem[]>(() => {
    return [
      { id: 'create', shortcut: createWorktreeShortcut, action: createActionLabel },
      { id: 'up', shortcut: previousWorktreeShortcut, action: moveUpLabel },
      { id: 'down', shortcut: nextWorktreeShortcut, action: moveDownLabel }
    ]
  }, [
    createActionLabel,
    moveUpLabel,
    moveDownLabel,
    createWorktreeShortcut,
    nextWorktreeShortcut,
    previousWorktreeShortcut
  ])

  return (
    <div className="mmp-glass-shell scrollbar-sleek absolute inset-0 flex items-center justify-center overflow-y-auto bg-background px-6 py-8">
      <div className="mmp-bento-card flex w-full max-w-lg flex-col items-center gap-5 rounded-2xl border border-border bg-card px-8 py-9">
        <LandingBrand />

        {preflightIssues.length > 0 ? (
          <PreflightBanner issues={preflightIssues} repos={repos} />
        ) : null}

        <p className="max-w-md text-center text-xs leading-relaxed text-muted-foreground">
          {isClusterWebMode && !hasProjects
            ? t(
                'mmp.landing.clusterFirstStep',
                'Step 1: Join a remote host with one command or Docker, or create an auto-scheduled cluster workspace.'
              )
            : hasProjects
              ? t(
                  'auto.components.Landing.9c00bd4adf',
                  'Select a workspace from the sidebar to begin.'
                )
              : t('auto.components.Landing.cd21242762', 'Add a project to get started.')}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {isClusterWebMode ? (
            <>
              <button
                type="button"
                className={LANDING_PRIMARY_ACTION_BUTTON_CLASS}
                onClick={() => setJoinNodeOpen(true)}
              >
                <Server className="size-3.5" />
                <span>{t('mmp.landing.joinRemoteHost', 'Join Remote Host')}</span>
              </button>
              <button
                type="button"
                className={LANDING_ACTION_BUTTON_CLASS}
                onClick={() => openModal('new-workspace-composer', { telemetrySource: 'unknown' })}
              >
                <GitBranchPlus className="size-3.5" />
                <span>{createActionLabel}</span>
              </button>
              <button
                type="button"
                className={LANDING_ACTION_BUTTON_CLASS}
                onClick={openClusterPage}
              >
                <FolderPlus className="size-3.5" />
                <span>{t('mmp.landing.manageClusterNodes', 'Manage Cluster Nodes')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={LANDING_PRIMARY_ACTION_BUTTON_CLASS}
                onClick={() => openModal('add-repo')}
              >
                <FolderPlus className="size-3.5" />
                <span>{t('auto.components.Landing.f9eaa9e12d', 'Add project')}</span>
              </button>

              <button
                type="button"
                className={LANDING_ACTION_BUTTON_CLASS}
                onClick={() => openModal('new-workspace-composer', { telemetrySource: 'unknown' })}
              >
                <GitBranchPlus className="size-3.5" />
                <span>{createActionLabel}</span>
              </button>
            </>
          )}
        </div>

        <LandingShortcutList shortcuts={shortcuts} />
      </div>

      {isClusterWebMode ? (
        <ClusterJoinNodeDialog open={joinNodeOpen} onOpenChange={setJoinNodeOpen} />
      ) : null}
    </div>
  )
}
