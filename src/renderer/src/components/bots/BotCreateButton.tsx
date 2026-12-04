import React from 'react'
import { LoaderCircle } from 'lucide-react'
import { ButtonKeyHint } from '@/components/ui/ButtonKeyHint'
import { getScreenSubmitModifierLabel } from '@/lib/keyboard/screen-submit-shortcut'
import { cn } from '@/lib/class-names'

export function BotCreateButton({
  busy,
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
        className
      )}
      {...props}
    >
      {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : null}
      <span>{children}</span>
      <ButtonKeyHint modifierLabel={getScreenSubmitModifierLabel()} />
    </button>
  )
}
