import React from 'react'
import * as ToggleGroupPrimitive from 'radix-ui/toggle-group'
import { ListFilter } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { RAIL_PAGE_GUTTER_X } from './RailPage'
import { RAIL_PAGE_HIDE_NARROW } from './RailPageHeader'
import {
  RAIL_CAPSULE_PILL_ACTIVE_CLASS,
  RAIL_CAPSULE_PILL_BASE_CLASS,
  RAIL_CAPSULE_PILL_IDLE_CLASS
} from './RailPageFilterPill'

/** The capsule filter & search band under the header: views on the left, Filter and Search on the right. */
export function RailPageToolbar({
  start,
  end,
  endRef,
  endProps,
  fadeOverflow = false,
  className
}: {
  start?: React.ReactNode
  end?: React.ReactNode
  /** Automations' list focus recovery falls back to the controls that produced its rows. */
  endRef?: React.Ref<HTMLDivElement>
  endProps?: React.HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string>
  fadeOverflow?: boolean
  className?: string
}): React.JSX.Element {
  const viewRef = React.useRef<HTMLDivElement>(null)
  const [overflowEnd, setOverflowEnd] = React.useState(false)
  const hasViews = Boolean(start)
  const updateOverflow = React.useCallback(() => {
    const view = viewRef.current
    if (view) {
      setOverflowEnd(view.scrollWidth - view.clientWidth - view.scrollLeft > 1)
    }
  }, [])
  React.useEffect(() => {
    const view = viewRef.current
    if (!fadeOverflow || !view) {
      return
    }
    const observer = new ResizeObserver(updateOverflow)
    observer.observe(view)
    if (view.firstElementChild) {
      observer.observe(view.firstElementChild)
    }
    return () => observer.disconnect()
  }, [fadeOverflow, hasViews, updateOverflow])

  return (
    <div
      data-rail-page-toolbar=""
      className={cn(
        'relative flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-border/60 py-2',
        RAIL_PAGE_GUTTER_X,
        className
      )}
    >
      <div
        ref={viewRef}
        onScroll={fadeOverflow ? updateOverflow : undefined}
        data-rail-page-views=""
        className={cn(
          'scrollbar-none flex min-w-0 flex-1 items-center overflow-x-auto',
          fadeOverflow &&
            overflowEnd &&
            '[mask-image:linear-gradient(to_right,black_calc(100%_-_1rem),transparent)]'
        )}
      >
        {start}
      </div>
      {end ? (
        <div
          ref={endRef}
          {...endProps}
          className={cn('flex shrink-0 items-center gap-2', endProps?.className)}
        >
          {end}
        </div>
      ) : null}
    </div>
  )
}

export type RailPageViewItem<T extends string> = {
  value: T
  label: React.ReactNode
  icon?: React.ReactNode
  /** Counts show only when every item has a true total (UX-D #5). */
  count?: number | null
  tooltip?: React.ReactNode
  disabled?: boolean
  /** Draws a divider before this item (Skills: before Shared links). */
  separatorBefore?: boolean
  onContextMenu?: React.MouseEventHandler<HTMLButtonElement>
  itemProps?: Record<`data-${string}`, string>
}

function ViewLabel({
  icon,
  label,
  count,
  hideCountWhenNarrow
}: {
  icon?: React.ReactNode
  label: React.ReactNode
  count?: number | null
  hideCountWhenNarrow?: boolean
}) {
  return (
    <>
      {icon}
      <span>{label}</span>
      {typeof count === 'number' ? (
        <span
          className={cn(
            'font-mono text-3xs opacity-75 tabular-nums',
            hideCountWhenNarrow && '@max-[40rem]/rail-page:sr-only'
          )}
        >
          {count}
        </span>
      ) : null}
    </>
  )
}

/**
 * Capsule view pills (radio semantics, Radix ToggleGroup). Arrows move focus only; Enter/Space/click selects, so
 * arrowing never fires a provider fetch. Radix emits '' when the active item is pressed again; that is a re-press.
 */
export function RailPageViews<T extends string>({
  label,
  items,
  value,
  onValueChange,
  onReselect,
  groupProps,
  hideCountsWhenNarrow
}: {
  label: string
  items: readonly RailPageViewItem<T>[]
  value: T | null
  onValueChange: (next: T) => void
  /** A press on the already-active item. Omit for a no-op. */
  onReselect?: (current: T) => void
  groupProps?: Record<`data-${string}`, string>
  hideCountsWhenNarrow?: boolean
}): React.JSX.Element {
  const showCounts = items.length > 0 && items.every((item) => typeof item.count === 'number')
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value ?? ''}
      aria-label={label}
      className="flex shrink-0 items-center gap-1.5"
      {...groupProps}
      onValueChange={(next) => {
        if (next === '') {
          if (value !== null) {
            onReselect?.(value)
          }
          return
        }
        const item = items.find(({ value: option }) => option === next)
        if (item) {
          onValueChange(item.value)
        }
      }}
    >
      {items.map((item) => {
        const active = value === item.value
        const node = (
          <ToggleGroupPrimitive.Item
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            onContextMenu={item.onContextMenu}
            className={cn(
              RAIL_CAPSULE_PILL_BASE_CLASS,
              active ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS
            )}
            {...item.itemProps}
          >
            <ViewLabel
              icon={item.icon}
              label={item.label}
              count={showCounts ? item.count : null}
              hideCountWhenNarrow={hideCountsWhenNarrow}
            />
          </ToggleGroupPrimitive.Item>
        )
        const withTooltip = item.tooltip ? (
          <Tooltip key={item.value}>
            <TooltipTrigger asChild>{node}</TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {item.tooltip}
            </TooltipContent>
          </Tooltip>
        ) : (
          node
        )
        return item.separatorBefore ? (
          <React.Fragment key={item.value}>
            <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
            {withTooltip}
          </React.Fragment>
        ) : (
          withTooltip
        )
      })}
    </ToggleGroupPrimitive.Root>
  )
}

export type RailPageNavItem = {
  key: string
  label: React.ReactNode
  icon?: React.ReactNode
  count?: number | null
  current: boolean
  onSelect: () => void
  itemProps?: Record<`data-${string}`, string>
}

/** Page locations with history (Automations / Runs): capsule buttons with aria-current, no roving (D1 B2). */
export function RailPageNav({
  label,
  items
}: {
  label: string
  items: readonly RailPageNavItem[]
}): React.JSX.Element {
  const showCounts = items.length > 0 && items.every((item) => typeof item.count === 'number')
  return (
    <nav aria-label={label} className="flex shrink-0 items-center gap-1.5">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          aria-current={item.current ? 'page' : undefined}
          onClick={item.onSelect}
          className={cn(
            RAIL_CAPSULE_PILL_BASE_CLASS,
            item.current ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS
          )}
          {...item.itemProps}
        >
          <ViewLabel icon={item.icon} label={item.label} count={showCounts ? item.count : null} />
        </button>
      ))}
    </nav>
  )
}

/** The toolbar's Filter capsule trigger. Use as a Popover/DropdownMenu trigger (`asChild`). */
export const RailPageFilterButton = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
    activeCount: number
  }
>(function RailPageFilterButton({ activeCount, className, ...props }, ref) {
  const t = useTranslate()
  const label = t('auto.components.github.PRFilterDropdowns.79c54552f7', 'Filters')
  return (
    <button
      ref={ref}
      type="button"
      aria-label={activeCount > 0 ? `${label} (${activeCount})` : label}
      data-rail-page-filter=""
      className={cn(
        'inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 @max-[40rem]/rail-page:px-2.5',
        activeCount > 0
          ? 'border-border bg-accent text-foreground shadow-xs'
          : 'border-border bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground',
        className
      )}
      {...props}
    >
      <ListFilter className="size-3.5 shrink-0" />
      <span className={RAIL_PAGE_HIDE_NARROW}>{label}</span>
      {activeCount > 0 ? (
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-secondary px-1 font-mono text-3xs font-semibold text-foreground tabular-nums">
          {activeCount}
        </span>
      ) : null}
    </button>
  )
})
