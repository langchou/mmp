import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import * as ProgressPrimitive from 'radix-ui/progress'

import { cn } from '@/lib/class-names'

const progressIndicatorVariants = cva(
  'h-full w-full flex-1 rounded-full transition-all duration-300 ease-out motion-reduce:transition-none',
  {
    variants: {
      variant: {
        default: 'bg-primary',
        vitality: 'mmp-vitality-bar bg-status-success',
        warning: 'bg-status-warning',
        destructive: 'bg-destructive'
      }
    },
    defaultVariants: {
      variant: 'default'
    }
  }
)

function Progress({
  className,
  value,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> &
  VariantProps<typeof progressIndicatorVariants>) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      data-variant={variant}
      value={value}
      className={cn('relative h-2 w-full overflow-hidden rounded-full bg-secondary', className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={progressIndicatorVariants({ variant })}
        style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
