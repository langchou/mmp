import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'

type ClaudeUsageLoadingStateProps = {
  title?: string
  summaryCardCount?: number
  summaryGridClassName?: string
}

export function ClaudeUsageLoadingState({
  title,
  summaryCardCount = 6,
  summaryGridClassName = 'md:grid-cols-3'
}: ClaudeUsageLoadingStateProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="@container w-full space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <h3 className="text-base font-semibold tracking-tight text-foreground">
            {title ??
              t('auto.components.stats.ClaudeUsagePane.6afacbee37', 'Claude Usage Tracking')}
          </h3>
          <div className="h-3 w-44 animate-pulse rounded-full bg-muted/70" />
        </div>
        <div className="flex shrink-0 items-center gap-2 self-start">
          <div className="flex size-8 items-center justify-center rounded-full border border-border bg-secondary/70">
            <RefreshCw className="size-3.5 animate-spin text-muted-foreground" />
          </div>
          <div className="h-5 w-9 animate-pulse rounded-full bg-muted/80" />
        </div>
      </div>

      <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.9fr)] lg:gap-8">
        <div className="space-y-4">
          <div className="h-3 w-28 animate-pulse rounded-full bg-muted/70" />
          <div className="h-10 w-32 animate-pulse rounded-lg bg-muted/70" />
          <div className="h-2.5 w-full animate-pulse rounded-full bg-muted/70" />
          <div className="grid grid-cols-3 gap-4 pt-3">
            {Array.from({ length: 3 }, (_, idx) => (
              <div key={idx} className="space-y-2">
                <div className="h-3 w-20 animate-pulse rounded-full bg-muted/60" />
                <div className="h-6 w-16 animate-pulse rounded-md bg-muted/70" />
              </div>
            ))}
          </div>
        </div>
        <div className="mmp-bento-card h-44 animate-pulse rounded-2xl border border-border bg-card p-5" />
      </div>

      <div className={cn('grid gap-3', summaryGridClassName)}>
        {Array.from({ length: summaryCardCount }, (_, index) => (
          <div
            key={index}
            className="mmp-bento-card space-y-2.5 rounded-2xl border border-border bg-card p-4"
          >
            <div className="h-3 w-24 animate-pulse rounded-full bg-muted/70" />
            <div className="h-6 w-20 animate-pulse rounded-md bg-muted/60" />
          </div>
        ))}
      </div>
    </div>
  )
}
