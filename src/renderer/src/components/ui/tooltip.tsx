import * as React from 'react'
import * as TooltipPrimitive from 'radix-ui/tooltip'

import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/class-names'
import { isKeyboardOrVirtualFocus } from '@/lib/keyboard/keyboard-input-modality'
import { PortalContainerContext, usePortalContainer } from './portal-container-context'

function TooltipProvider({
  delayDuration = 600,
  skipDelayDuration = 0,
  disableHoverableContent = true,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  // Labels must not stay open through pointer hover and block the controls they describe.
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
      disableHoverableContent={disableHoverableContent}
      {...props}
    />
  )
}

function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger({
  onFocus,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onFocus={(event) => {
        onFocus?.(event)
        // Why: focus restored to the trigger after a mouse-closed dialog/menu/panel must not pop the
        // label; preventDefault skips Radix's open-on-focus unless keyboard or assistive tech moved focus.
        if (!isKeyboardOrVirtualFocus()) {
          event.preventDefault()
        }
      }}
      {...props}
    />
  )
}

const TAB_PREVIEW_CLASSES =
  'mmp-bento-card w-64 max-w-[calc(100vw-1rem)] rounded-2xl border border-floating-border bg-floating-surface p-3 text-popover-foreground shadow-floating backdrop-blur-2xl motion-safe:animate-in motion-safe:fade-in-0 data-[state=closed]:animate-none'

const tooltipContentVariants = cva('z-[90] rounded-xl text-xs', {
  variants: {
    variant: {
      default:
        'pointer-events-none w-fit origin-(--radix-tooltip-content-transform-origin) animate-in rounded-full border border-floating-border bg-popover px-3 py-1.5 font-medium text-balance text-popover-foreground shadow-floating fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
      'tab-preview': ['pointer-events-none', TAB_PREVIEW_CLASSES],
      // Why: a preview with its own controls takes the pointer; pair it with hoverable content.
      'tab-preview-interactive': TAB_PREVIEW_CLASSES,
      // An interactive card that must stand out from a lifted surface such as the sidebar: the notice lift.
      'notice-card':
        'w-64 max-w-[calc(100vw-1rem)] rounded-2xl border border-(--notice-border) bg-(--notice-surface) p-3 text-popover-foreground shadow-notice [--accent:var(--notice-accent)] [--muted-foreground:var(--notice-muted-foreground)] motion-safe:animate-in motion-safe:fade-in-0 data-[state=closed]:animate-none'
    },
    wrap: {
      default: '',
      // Why: balanced lines in a capped box leave it part-empty; normal wrap fills each line.
      normal: 'rounded-xl text-wrap'
    }
  },
  defaultVariants: { variant: 'default', wrap: 'default' }
})

const BORDERED_ARROW_CLASSES =
  'translate-y-[calc(-50%_+_1px)] rounded-br-[2px] border-r border-b border-floating-border bg-popover fill-transparent'

// Each tooltip variant's arrow matches its bordered smoked/ceramic surface cleanly.
const tooltipArrowVariants = cva('size-2.5 rotate-45', {
  variants: {
    variant: {
      default: BORDERED_ARROW_CLASSES,
      'tab-preview': BORDERED_ARROW_CLASSES,
      'tab-preview-interactive': BORDERED_ARROW_CLASSES,
      'notice-card':
        'translate-y-[calc(-50%_+_1px)] rounded-br-[2px] border-r border-b border-(--notice-border) bg-(--notice-surface) fill-transparent'
    }
  },
  defaultVariants: { variant: 'default' }
})

function TooltipContent({
  className,
  sideOffset = 0,
  showArrow = true,
  portalContainer,
  variant,
  wrap,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content> &
  VariantProps<typeof tooltipContentVariants> & {
    showArrow?: boolean
    onPlaced?: () => void
    portalContainer?: HTMLElement | null
  }) {
  const container = usePortalContainer(portalContainer)
  return (
    <PortalContainerContext value={container}>
      <TooltipPrimitive.Portal container={container ?? undefined}>
        <TooltipPrimitive.Content
          data-slot="tooltip-content"
          sideOffset={sideOffset}
          // Tooltip portals must layer above the menus/popovers that trigger them.
          className={cn(tooltipContentVariants({ variant, wrap }), className)}
          {...props}
        >
          {children}
          {showArrow ? (
            <TooltipPrimitive.Arrow
              className={tooltipArrowVariants({ variant: variant ?? 'default' })}
            />
          ) : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </PortalContainerContext>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
