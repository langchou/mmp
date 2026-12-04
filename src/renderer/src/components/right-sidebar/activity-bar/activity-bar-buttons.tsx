import React, { Suspense, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import type {
  ActivityBarPosition,
  ActiveRightSidebarTab
} from '../../../../../shared/ui-chrome/ui-chrome-types'
import type { CheckStatus as CoarseCheckStatus } from '../../../../../shared/github/pull-requests/pull-request-types'
type CheckStatus = CoarseCheckStatus | 'cancelled'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME } from '../layout/right-sidebar-titlebar-drag-regions'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { activityItemAriaLabel, activityItemTooltip } from './activity-bar-item-names'

const LazyTopActivityOverflowMenuContent = lazyWithRetry(
  () =>
    import('./top-activity-overflow-menu-content').then((module) => ({
      default: module.TopActivityOverflowMenuContent
    })),
  { reloadKey: 'top-activity-overflow-menu-content' }
)

export type ActivityBarItem = {
  id: ActiveRightSidebarTab
  pluginKey?: string
  icon: React.ComponentType<{ size?: number; className?: string }>
  title: string
  accessibleTitle?: string
  shortcut: string
  /** When true, hidden for non-git (folder-mode) repos. */
  gitOnly?: boolean
  /** When true, shown only for folder workspaces. */
  folderOnly?: boolean
  /** When true, shown only for workspaces on an SSH host or a paired server. */
  remoteHostOnly?: boolean
  /** When true, shown on a bot's page, and for a chat whose workers it lists. */
  botOnly?: boolean
  /** When true, shown only on a bot's page. */
  botPageOnly?: boolean
  /** When true, also shown on a bot's page, which hides every other panel. */
  onBotPage?: boolean
  /** Host-owned health indicator; plugin content cannot style this chrome. */
  statusIndicator?: CheckStatus
  /** Something new inside, such as a bot's new Up next suggestions; shown while the tab isn't open. */
  count?: number
  /** What the count means, for its label; "{{count}} new" when absent. */
  countLabel?: string
  /** In the top bar, a pill with its icon, title and count (shown even while open), as on a bot's page. */
  labeledTab?: boolean
}

export const ACTIVITY_BAR_STATUS_DOT_COLOR: Record<CheckStatus, string> = {
  success: 'bg-status-success',
  failure: 'bg-destructive',
  pending: 'bg-status-warning',
  neutral: 'bg-muted-foreground',
  cancelled: 'bg-muted-foreground'
}

export function openKeyboardContextMenu(event: React.KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) {
    return
  }
  event.preventDefault()
  const rect = event.currentTarget.getBoundingClientRect()
  event.currentTarget.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: rect.left,
      clientY: rect.bottom
    })
  )
}

export function TopActivityOverflowMenu({
  items,
  activeTab,
  onSelect,
  checksStatus,
  arrangementItems,
  activityBarPosition,
  onChangeActivityBarPosition,
  isBotPage,
  stripItemIds
}: {
  arrangementItems: ActivityBarItem[]
  activityBarPosition: ActivityBarPosition
  onChangeActivityBarPosition: (position: ActivityBarPosition) => void
  isBotPage?: boolean
  stripItemIds?: ReadonlySet<string>
  items: ActivityBarItem[]
  activeTab: ActiveRightSidebarTab
  onSelect: (tab: ActiveRightSidebarTab, fromKeyboard: boolean) => void
  checksStatus?: CheckStatus | null
}): React.JSX.Element {
  const t = useTranslate()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const focusBeforeOpenRef = useRef<Element | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const hasOpenedMenu = useLatchedOpen(menuOpen)
  const holdsActiveTab = items.some((item) => item.id === activeTab)
  // A steady green "all checks passed" is not a flag; failing or running checks are.
  const hiddenChecksStatus =
    checksStatus &&
    checksStatus !== 'neutral' &&
    checksStatus !== 'success' &&
    items.some((item) => item.id === 'checks')
      ? checksStatus
      : null
  const hiddenItemStatus = items.some((item) => item.statusIndicator === 'failure')
    ? 'failure'
    : hiddenChecksStatus
  const moreTabsLabel = t(
    'auto.components.right.sidebar.activity.bar.buttons.1fd284e931',
    'More sidebar tabs'
  )

  return (
    <DropdownMenu
      open={menuOpen}
      onOpenChange={(open) => {
        if (open) {
          focusBeforeOpenRef.current = document.activeElement
        }
        setMenuOpen(open)
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          {...keepPaneFocusPressProps}
          data-activity-overflow-trigger=""
          data-holds-active-tab={holdsActiveTab ? '' : undefined}
          className={cn(
            'relative flex h-6.5 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none',
            holdsActiveTab
              ? 'border-border bg-accent text-foreground shadow-xs'
              : 'border-transparent text-muted-foreground/75 hover:bg-secondary/80 hover:text-foreground',
            RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME
          )}
          aria-label={
            hiddenItemStatus === 'failure'
              ? `${moreTabsLabel} — ${t('auto.components.right.sidebar.activityBar.error', 'Error')}`
              : hiddenItemStatus === 'cancelled'
                ? `${moreTabsLabel} — ${t('auto.components.editor.CheckRunDetailsPanel.91a4c7e2b0', 'Cancelled')}`
                : moreTabsLabel
          }
        >
          <MoreHorizontal size={14} />
          {hiddenItemStatus && (
            <div
              className={cn(
                'absolute top-1 right-1 size-[6px] rounded-full ring-1 ring-sidebar',
                ACTIVITY_BAR_STATUS_DOT_COLOR[hiddenItemStatus]
              )}
            />
          )}
        </button>
      </DropdownMenuTrigger>
      {hasOpenedMenu ? (
        <Suspense fallback={null}>
          <LazyTopActivityOverflowMenuContent
            items={items}
            activeTab={activeTab}
            onSelect={onSelect}
            checksStatus={checksStatus}
            arrangementItems={arrangementItems}
            activityBarPosition={activityBarPosition}
            onChangeActivityBarPosition={onChangeActivityBarPosition}
            isBotPage={isBotPage}
            stripItemIds={stripItemIds}
            triggerRef={triggerRef}
            focusBeforeOpenRef={focusBeforeOpenRef}
          />
        </Suspense>
      ) : null}
    </DropdownMenu>
  )
}

function ActivityCount({ count }: { count: number }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-foreground px-1 text-3xs font-semibold leading-none text-background tabular-nums"
    >
      {count}
    </span>
  )
}

export function ActivityBarButton({
  item,
  active,
  onClick,
  layout,
  statusIndicator,
  compact = false,
  buttonProps
}: {
  item: ActivityBarItem
  active: boolean
  onClick: (fromKeyboard: boolean) => void
  layout: 'top' | 'side'
  statusIndicator?: CheckStatus | null
  /** A labeled tab that isn't open shows its icon alone, for a bar too narrow for every title. */
  compact?: boolean
  buttonProps?: React.ComponentPropsWithRef<'button'>
}): React.JSX.Element {
  const t = useTranslate()
  const [tooltipOpen, setTooltipOpen] = React.useState(false)
  React.useEffect(() => {
    const close = (): void => setTooltipOpen(false)
    document.addEventListener('contextmenu', close)
    return () => document.removeEventListener('contextmenu', close)
  }, [])
  const Icon = item.icon
  const isTop = layout === 'top'
  const effectiveStatus = item.statusIndicator ?? statusIndicator
  const isPill = isTop && item.labeledTab === true
  const showLabel = isPill && (active || !compact)

  const button = (
    <button
      {...buttonProps}
      type="button"
      onKeyDown={(event) => {
        buttonProps?.onKeyDown?.(event)
        openKeyboardContextMenu(event)
      }}
      className={cn(
        'relative flex cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none',
        RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME,
        isTop
          ? cn(
              'h-6.5 text-xs font-medium',
              showLabel ? 'min-w-0 shrink gap-1.5 px-2.5' : 'w-7 shrink-0',
              active
                ? 'border-border bg-accent text-foreground shadow-xs'
                : 'border-transparent text-muted-foreground hover:bg-secondary/75 hover:text-foreground'
            )
          : cn(
              'my-0.5 size-8 shrink-0 [&>svg]:transition-opacity',
              active
                ? 'border-border bg-accent text-foreground shadow-xs'
                : 'border-transparent text-muted-foreground hover:bg-secondary/75 hover:text-foreground [&>svg]:opacity-75 hover:[&>svg]:opacity-100 forced-colors:[&>svg]:opacity-100'
            )
      )}
      // Enter and Space fire click with detail 0.
      onClick={(event) => onClick(event.detail === 0)}
      {...keepPaneFocusPressProps}
      data-workspace-board-dismiss=""
      data-activity-plugin-key={item.pluginKey}
      aria-label={activityItemAriaLabel(item, effectiveStatus, t)}
      aria-current={active ? 'page' : undefined}
      data-activity-item-id={item.id}
    >
      {showLabel ? (
        <>
          <Icon size={13} className="shrink-0" />
          <span className="min-w-0 truncate">{item.title}</span>
          {item.count ? <ActivityCount count={item.count} /> : null}
        </>
      ) : (
        <Icon size={isTop ? 14 : 16} />
      )}

      {effectiveStatus && effectiveStatus !== 'neutral' && (
        <div
          className={cn(
            'absolute size-[6px] rounded-full ring-1 ring-sidebar',
            isTop ? 'top-0.5 right-0.5' : 'top-1 right-1',
            ACTIVITY_BAR_STATUS_DOT_COLOR[effectiveStatus]
          )}
        />
      )}

      {item.count && !active && !showLabel ? (
        <span
          aria-hidden="true"
          className={cn(
            'absolute flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-border bg-background px-0.5 text-3xs leading-none text-foreground tabular-nums',
            isTop ? '-right-0.5 -top-0.5' : 'top-0.5 right-0.5'
          )}
        >
          {item.count}
        </span>
      ) : null}
    </button>
  )

  // A visible title names the tab; only icon-only tabs need a tooltip.
  if (showLabel) {
    return button
  }
  return (
    <Tooltip open={tooltipOpen} onOpenChange={setTooltipOpen}>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side={isTop ? 'bottom' : 'left'} sideOffset={6}>
        {activityItemTooltip(item)}
      </TooltipContent>
    </Tooltip>
  )
}
