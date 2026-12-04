import React from 'react'
import { ExternalLink, KanbanSquare, Map as MapIcon, Table as TableIcon } from 'lucide-react'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import {
  RAIL_CAPSULE_PILL_ACTIVE_CLASS,
  RAIL_CAPSULE_PILL_BASE_CLASS,
  RAIL_CAPSULE_PILL_IDLE_CLASS
} from '@/components/rail-page/RailPageFilterPill'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { GhAuthErrorHelp } from '../auth-errors/GhAuthErrorHelp'
import { projectViewErrorMessage } from '../auth-errors/project-view-error-copy'
import {
  isRenderableProjectViewLayout,
  type GitHubProjectViewSummary
} from '../../../../../shared/github/projects/project-types'

import type { GitHubProjectViewError } from '../../../../../shared/github/projects/project-result-types'

export function ProjectViewTabStrip({
  views,
  activeViewId,
  onPick
}: {
  views: GitHubProjectViewSummary[]
  activeViewId: string | null
  onPick: (viewId: string) => void
}): React.JSX.Element {
  return (
    <div className="project-view-tab-strip flex min-h-12 min-w-0 flex-none items-center gap-1.5 overflow-x-auto overflow-y-hidden border-b border-border/60 px-4 py-2">
      {views.map((view) => (
        <ProjectViewTab
          key={view.id}
          view={view}
          active={view.id === activeViewId}
          onPick={onPick}
        />
      ))}
    </div>
  )
}

function ProjectViewTab({
  view,
  active,
  onPick
}: {
  view: GitHubProjectViewSummary
  active: boolean
  onPick: (viewId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const supported = isRenderableProjectViewLayout(view.layout)
  const layoutLabel =
    view.layout === 'BOARD_LAYOUT'
      ? t('projectViews.layout.board', 'Board')
      : view.layout === 'ROADMAP_LAYOUT'
        ? t('projectViews.layout.roadmap', 'Roadmap')
        : view.layout === 'TABLE_LAYOUT'
          ? t('projectViews.layout.table', 'Table')
          : formatUnknownLayout(view.layout)
  const Icon =
    view.layout === 'BOARD_LAYOUT'
      ? KanbanSquare
      : view.layout === 'ROADMAP_LAYOUT'
        ? MapIcon
        : TableIcon
  const tab = (
    <button
      type="button"
      disabled={!supported}
      onClick={() => onPick(view.id)}
      title={
        supported
          ? view.name
          : t(
              'projectViews.unsupported.layoutNotSupported',
              "MMP doesn't support {{layout}} project views yet.",
              { layout: layoutLabel }
            )
      }
      className={cn(
        RAIL_CAPSULE_PILL_BASE_CLASS,
        active ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS,
        !supported && 'pointer-events-none cursor-not-allowed opacity-50'
      )}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className={cn(active && 'font-medium')}>{view.name}</span>
    </button>
  )
  if (supported) {
    return tab
  }
  const message = t(
    'projectViews.unsupported.layoutNotSupported',
    "Orca doesn't support {{layout}} project views yet.",
    { layout: layoutLabel }
  )
  return (
    <HoverCard openDelay={200} closeDelay={100}>
      <HoverCardTrigger asChild>
        <span
          tabIndex={0}
          aria-label={`${view.name}. ${message}`}
          className="inline-flex shrink-0 cursor-not-allowed rounded-t-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {tab}
        </span>
      </HoverCardTrigger>
      <HoverCardContent side="bottom" align="start" sideOffset={8} className="w-72">
        <div className="space-y-2">
          <p className="text-xs leading-5 text-muted-foreground">
            {message}{' '}
            {t(
              'projectViews.unsupported.switchLayout',
              'Switch to a Table, Board, or Roadmap view to work with this project in MMP.'
            )}
          </p>
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}

export function ProjectViewErrorState({
  error,
  totalCount,
  host,
  onOpenInGitHub
}: {
  error: GitHubProjectViewError
  totalCount?: number
  host?: string
  onOpenInGitHub: () => void
}): React.JSX.Element {
  const t = useTranslate()
  if (error.type === 'auth_required' || error.type === 'scope_missing') {
    return (
      <div className="flex flex-1 flex-col items-start gap-3 p-6 text-sm">
        <GhAuthErrorHelp
          error={error as GitHubProjectViewError & { type: 'auth_required' | 'scope_missing' }}
          host={host}
        />
        <OpenInGitHubButton onClick={onOpenInGitHub} />
      </div>
    )
  }
  const copy =
    error.type === 'not_found'
      ? t('projectViews.error.notFoundState', 'Could not find this project or view.')
      : error.type === 'schema_drift'
        ? t('projectViews.error.schemaDrift', 'Could not read this project view.')
        : projectViewErrorMessage(error, { host, totalCount }, t)
  return (
    <div className="flex flex-1 flex-col items-start gap-3 p-6 text-sm">
      <div className="text-muted-foreground">{copy}</div>
      <OpenInGitHubButton onClick={onOpenInGitHub} />
    </div>
  )
}

function formatUnknownLayout(layout: string): string {
  const base = layout
    .replace(/_LAYOUT$/, '')
    .replaceAll('_', ' ')
    .toLowerCase()
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : layout
}

function OpenInGitHubButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
    >
      <ExternalLink className="size-3.5" />
      {t('auto.components.github.project.ProjectViewWrapper.23b87ba9f7', 'Open in GitHub')}
    </button>
  )
}

export function ProjectTableSkeleton(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      aria-busy="true"
      aria-label={t(
        'auto.components.github.project.ProjectViewWrapper.463f1205c0',
        'Loading project view'
      )}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <div className="grid items-center gap-3 border-b border-border/60 bg-background/95 px-3 py-2">
        <div className="grid grid-cols-6 items-center gap-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-3 w-20 animate-pulse rounded bg-muted/70" />
          ))}
        </div>
      </div>
      <div className="divide-y divide-border/30">
        {Array.from({ length: 12 }).map((_, index) => (
          <div key={index} className="grid min-h-10 grid-cols-5 items-center gap-3 px-3 py-2">
            <div className="h-4 w-3/5 animate-pulse rounded bg-muted/70" />
            <div className="h-4 w-4/5 animate-pulse rounded bg-muted/70" />
            <div className="h-4 w-2/5 animate-pulse rounded-full bg-muted/60" />
            <div className="h-4 w-3/5 animate-pulse rounded bg-muted/60" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-muted/60" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Unfiltered empty results may be transient; blaming a nonexistent filter would imply data loss. */
export function ProjectItemsEmptyState({ filter }: { filter: string }): React.JSX.Element {
  const t = useTranslate()
  if (filter.trim().length > 0) {
    return (
      <div className="flex min-h-[120px] items-center justify-center p-6 text-sm text-muted-foreground">
        {t(
          'auto.components.github.project.ProjectViewList.4f57d2e0b1',
          "No items match this view's filter."
        )}
      </div>
    )
  }
  return (
    <div className="flex min-h-[120px] flex-col items-center justify-center gap-1 p-6 text-center text-sm text-muted-foreground">
      <span>
        {t(
          'auto.components.github.project.ProjectViewStates.3b9c1d5e47',
          'This view has no items yet.'
        )}
      </span>
      <span className="text-xs">
        {t(
          'auto.components.github.project.ProjectViewStates.7e4a2f80c6',
          'Recently added items can take a while to appear.'
        )}
      </span>
    </div>
  )
}
