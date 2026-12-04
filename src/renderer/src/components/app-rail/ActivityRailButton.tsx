import React, { Suspense, useId } from 'react'
import { Bell } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { useActivityInboxAttention } from '@/components/activity/inbox/use-activity-inbox-dot'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  AppRailButton,
  RailItem
} from './AppRailButton'

const ActivityInboxUnreadMarkPruner = lazyWithRetry(
  () => import('@/components/activity/inbox/ActivityInboxUnreadMarkPruner'),
  { reloadKey: 'activity-unread-mark-pruner', canRecover: () => false }
)
const renderNothing = (): null => null

/** Activity's rail button, right under Workspaces: a bell, with the unread dot when the inbox has something. */
export function ActivityRailButton({
  active,
  expanded,
  controls,
  tabStop,
  onClick
}: {
  active: boolean
  expanded: boolean | undefined
  controls: string | undefined
  tabStop: boolean
  onClick: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('appRail.activity', 'Activity')
  const dotId = useId()
  return (
    <RailItem tooltip={label}>
      <AppRailButton
        itemId="activity"
        className="relative"
        icon={
          <>
            <Bell size={APP_RAIL_ICON_SIZE} strokeWidth={APP_RAIL_ICON_STROKE_WIDTH} aria-hidden />
            <ActivityRailDot id={dotId} />
          </>
        }
        label={label}
        active={active}
        aria-expanded={expanded}
        aria-controls={controls}
        aria-describedby={dotId}
        tabStop={tabStop}
        onClick={onClick}
      />
    </RailItem>
  )
}

const ActivityRailDot = React.memo(function ActivityRailDot({
  id
}: {
  id: string
}): React.JSX.Element {
  const t = useTranslate()
  const { agents, bots, unreadMarkBotKeys } = useActivityInboxAttention()
  const hasActivity = agents || bots
  return (
    <>
      {unreadMarkBotKeys ? (
        <RecoverableRenderErrorBoundary
          boundaryId="activity-unread-mark-pruner"
          surface="sidebar"
          fallback={renderNothing}
        >
          <Suspense fallback={null}>
            <ActivityInboxUnreadMarkPruner botKeys={unreadMarkBotKeys} />
          </Suspense>
        </RecoverableRenderErrorBoundary>
      ) : null}
      <span id={id} className="sr-only">
        {hasActivity ? t('appRail.activityNew', 'New activity') : ''}
      </span>
      {hasActivity ? (
        <span
          aria-hidden
          className="pointer-events-none absolute top-[5px] right-[5px] size-[7px] rounded-full bg-status-success ring-2 ring-worktree-sidebar"
        />
      ) : null}
    </>
  )
})
