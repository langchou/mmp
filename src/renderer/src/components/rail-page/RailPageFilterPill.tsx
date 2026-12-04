import React from 'react'
import { X } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export const RAIL_CAPSULE_PILL_BASE_CLASS =
  'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors select-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0'

export const RAIL_CAPSULE_PILL_ACTIVE_CLASS = 'border-border bg-accent text-foreground shadow-xs'

export const RAIL_CAPSULE_PILL_IDLE_CLASS =
  'border-transparent bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'

/** Universal selectable capsule pill matching the Obsidian Glass template (`= 全部` / `[icon] Codex`). */
export const RailPageCapsulePill = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean
    icon?: React.ReactNode
    count?: number | null
  }
>(function RailPageCapsulePill(
  { active = false, icon, count, children, className, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={active}
      className={cn(
        RAIL_CAPSULE_PILL_BASE_CLASS,
        active ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS,
        className
      )}
      {...props}
    >
      {icon}
      <span>{children}</span>
      {typeof count === 'number' ? (
        <span className="font-mono text-3xs opacity-75 tabular-nums">{count}</span>
      ) : null}
    </button>
  )
})

/** One active filter on a rail page ("Status: Paused ×"); shown next to the Filter button or in the notice band. */
export function RailPageFilterPill({
  label,
  value,
  onClear,
  removeLabel
}: {
  label: string
  value: string
  onClear: () => void
  /** Overrides "Remove <label> filter" when the value names what is removed. */
  removeLabel?: string
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-accent py-1 pr-1.5 pl-3 text-xs text-foreground shadow-xs">
      <span className="text-muted-foreground">{label}:</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="max-w-36 truncate font-medium">{value}</span>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6} className="max-w-72 break-words">
          {value}
        </TooltipContent>
      </Tooltip>
      <button
        type="button"
        aria-label={
          removeLabel ??
          t(
            'auto.components.automations.AutomationListFilterMenu.removeFilter',
            'Remove {{value0}} filter',
            { value0: label }
          )
        }
        onClick={onClear}
        className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  )
}
