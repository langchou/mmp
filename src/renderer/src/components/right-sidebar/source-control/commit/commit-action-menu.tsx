import React from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import type { PrimaryAction } from '../review/source-control-primary-action-types'
import { PrimaryActionTooltip } from '../review/source-control-primary-action-tooltip'

export function CommitActionMenu({
  showComposer,
  primaryAction,
  PrimaryIcon,
  showSpinner,
  showChevronSpinner,
  moreCommitAndRemoteActionsLabel,
  dropdownMenuContent,
  onPrimaryAction
}: {
  showComposer: boolean
  primaryAction: PrimaryAction
  PrimaryIcon?: React.ComponentType<{
    className?: string
    'aria-hidden'?: boolean | 'true' | 'false'
  }>
  showSpinner: boolean
  showChevronSpinner: boolean
  moreCommitAndRemoteActionsLabel: string
  dropdownMenuContent: React.ReactNode
  onPrimaryAction: () => void
}): React.JSX.Element {
  return (
    // Keep action and chevron together in one smoked capsule split-button.
    <div className={cn('flex min-w-0 items-stretch', showComposer && 'mt-2')}>
      <div className="flex h-7 min-w-0 flex-1 items-stretch overflow-hidden rounded-full border border-border bg-secondary/80">
        <PrimaryActionTooltip action={primaryAction} side="top">
          <span className="flex min-w-0 flex-1" tabIndex={primaryAction.disabled ? 0 : undefined}>
            <button
              type="button"
              disabled={primaryAction.disabled}
              onClick={() => onPrimaryAction()}
              className="inline-flex h-full w-full cursor-pointer items-center justify-center gap-1.5 px-3 text-2xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50"
            >
              {showSpinner ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin" />
              ) : PrimaryIcon ? (
                <PrimaryIcon className="size-3.5 shrink-0" aria-hidden="true" />
              ) : null}
              <span className="truncate">{primaryAction.label}</span>
            </button>
          </span>
        </PrimaryActionTooltip>
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    'inline-flex h-full shrink-0 cursor-pointer items-center justify-center border-l border-border/70 px-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                    // Dim with the primary but keep the chevron clickable because remote actions may remain valid.
                    primaryAction.disabled && 'opacity-60'
                  )}
                  aria-label={moreCommitAndRemoteActionsLabel}
                >
                  {showChevronSpinner ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <ChevronDown className="size-3.5" />
                  )}
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>
              {moreCommitAndRemoteActionsLabel}
            </TooltipContent>
          </Tooltip>
          {dropdownMenuContent}
        </DropdownMenu>
      </div>
    </div>
  )
}
