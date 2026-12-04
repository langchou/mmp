// The person's own message bubble, for their prompts and anything else they said in the chat.
import { cn } from '@/lib/class-names'

export function NativeChatUserBubble({
  className,
  children
}: {
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'min-w-0 max-w-[80%] rounded-2xl border border-chat-user-border bg-chat-user-surface px-4 py-2.5 text-sm text-chat-foreground-strong shadow-xs',
        className
      )}
    >
      {children}
    </div>
  )
}
