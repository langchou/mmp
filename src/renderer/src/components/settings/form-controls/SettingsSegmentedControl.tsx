import { useRef } from 'react'
import type React from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip'
import { cn } from '@/lib/class-names'

type SegmentedOption<T extends string | number> = {
  value: T
  label: React.ReactNode
  disabled?: boolean
  ariaLabel?: string
  tooltip?: React.ReactNode
}

type SettingsSegmentedControlProps<T extends string | number> = {
  value: T
  onChange: (value: T) => void
  options: readonly SegmentedOption<T>[]
  ariaLabel?: string
  ariaLabelledBy?: string
  ariaDescribedBy?: string
  size?: 'icon' | 'sm' | 'md'
  equalWidth?: boolean
  wrap?: boolean
  overlayTooltip?: boolean
}

function findNextEnabledIndex<T extends string | number>(
  options: readonly SegmentedOption<T>[],
  startIndex: number,
  step: 1 | -1 | 'first' | 'last'
): number {
  const count = options.length
  if (count === 0) {
    return -1
  }
  if (step === 'first') {
    return options.findIndex((opt) => !opt.disabled)
  }
  if (step === 'last') {
    for (let i = count - 1; i >= 0; i -= 1) {
      if (!options[i].disabled) {
        return i
      }
    }
    return -1
  }
  for (let offset = 1; offset <= count; offset += 1) {
    const candidate = (startIndex + step * offset + count) % count
    if (!options[candidate].disabled) {
      return candidate
    }
  }
  return -1
}

export function SettingsSegmentedControl<T extends string | number>({
  value,
  onChange,
  options,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  size = 'md',
  equalWidth = false,
  wrap = false,
  overlayTooltip = false
}: SettingsSegmentedControlProps<T>): React.JSX.Element {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])
  const activeIndex = options.findIndex((opt) => opt.value === value && !opt.disabled)
  const firstEnabledIndex = options.findIndex((opt) => !opt.disabled)
  const tabStopIndex = activeIndex !== -1 ? activeIndex : firstEnabledIndex

  const moveSelection = (startIndex: number, step: 1 | -1 | 'first' | 'last'): void => {
    const nextIndex = findNextEnabledIndex(options, startIndex, step)
    if (nextIndex !== -1) {
      if (options[nextIndex].value !== value) {
        onChange(options[nextIndex].value)
      }
      buttonRefs.current[nextIndex]?.focus()
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border border-border bg-secondary/65 p-1',
        equalWidth && 'w-full',
        wrap && 'flex-wrap rounded-2xl'
      )}
    >
      {options.map((opt, index) => {
        const active = opt.value === value
        const tabIndex = index === tabStopIndex || (opt.disabled && opt.tooltip != null) ? 0 : -1
        const button = (
          <button
            key={String(opt.value)}
            ref={(el) => {
              buttonRefs.current[index] = el
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={opt.ariaLabel}
            tabIndex={tabIndex}
            aria-disabled={opt.disabled}
            onClick={() => {
              if (!opt.disabled) {
                onChange(opt.value)
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                event.preventDefault()
                moveSelection(index, 1)
              } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                event.preventDefault()
                moveSelection(index, -1)
              } else if (event.key === 'Home') {
                event.preventDefault()
                moveSelection(index, 'first')
              } else if (event.key === 'End') {
                event.preventDefault()
                moveSelection(index, 'last')
              }
            }}
            className={cn(
              'rounded-full text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              size === 'icon'
                ? 'grid h-7 w-8 place-items-center'
                : size === 'sm'
                  ? 'px-3 py-1 text-xs'
                  : 'px-3.5 py-1 text-xs font-medium',
              equalWidth && 'flex-1',
              active
                ? 'cursor-pointer bg-accent font-medium text-foreground shadow-2xs ring-1 ring-border/80'
                : opt.disabled
                  ? 'cursor-not-allowed text-muted-foreground/50'
                  : 'cursor-pointer text-muted-foreground hover:bg-secondary/80 hover:text-foreground'
            )}
          >
            {opt.label}
          </button>
        )
        if (opt.tooltip == null) {
          return button
        }
        return (
          <Tooltip key={String(opt.value)}>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent
              side="top"
              sideOffset={4}
              style={overlayTooltip ? { zIndex: 110 } : undefined}
            >
              {opt.tooltip}
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
