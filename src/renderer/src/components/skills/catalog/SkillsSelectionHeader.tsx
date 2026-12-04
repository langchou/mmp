import { X } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { RailPageBand } from '@/components/rail-page/RailPageHeader'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { selectedCountLabel } from '../presentation/skill-display-labels'

/** Keep submit in the header’s action slot; close and Escape leave selection mode before leaving the page. */
export function SkillsSelectionHeader({
  refresh,
  title,
  icon,
  actionIcon,
  actionLabel,
  destructive = false,
  busy = false,
  selectedCount,
  eligibleCount,
  onSelectAll,
  onClear,
  onCancel,
  onSubmit
}: {
  /** Callers supply translated mode-specific copy instead of sharing this header’s namespace. */
  refresh: React.ReactNode
  title: string
  icon: React.JSX.Element
  actionIcon: React.JSX.Element
  actionLabel: string
  destructive?: boolean
  /** Keeps a slow remote submit from being fired twice. */
  busy?: boolean
  selectedCount: number
  eligibleCount: number
  onSelectAll: () => void
  onClear: () => void
  onCancel: () => void
  onSubmit: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <RailPageBand className="gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('auto.components.skills.SkillsSelectionHeader.exit', 'Exit selection')}
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {t('auto.components.skills.SkillsSelectionHeader.exitTooltip', 'Exit selection · Esc')}
        </TooltipContent>
      </Tooltip>
      <div className="mx-1 h-5 w-px bg-border/50" aria-hidden />
      {icon}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-sm font-semibold">{title}</h1>
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="shrink-0" role="status" aria-live="polite">
            {selectedCountLabel(selectedCount, t)}
          </span>
          <span aria-hidden>·</span>
          <button
            type="button"
            disabled={eligibleCount === 0}
            onClick={onSelectAll}
            className="cursor-pointer text-xs text-foreground underline-offset-4 hover:underline disabled:pointer-events-none disabled:opacity-50"
          >
            {t(
              'auto.components.skills.SkillsSelectionHeader.selectAll',
              'Select all {{count}} eligible',
              { count: eligibleCount }
            )}
          </button>
          <span aria-hidden>·</span>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={onClear}
            className="cursor-pointer text-xs text-foreground underline-offset-4 hover:underline disabled:pointer-events-none disabled:opacity-50"
          >
            {t('auto.components.skills.SkillsSelectionHeader.clear', 'Clear')}
          </button>
        </div>
      </div>
      {refresh}
      <button
        type="button"
        aria-label={actionLabel}
        disabled={selectedCount === 0 || busy}
        onClick={onSubmit}
        className={cn(
          'inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-medium shadow-xs transition-colors disabled:pointer-events-none disabled:opacity-50 @max-[40rem]/rail-page:w-8 @max-[40rem]/rail-page:px-0',
          destructive
            ? 'bg-destructive text-primary-foreground hover:bg-destructive/90'
            : 'bg-primary text-primary-foreground hover:bg-primary/90'
        )}
      >
        {actionIcon}
        <span className="@max-[40rem]/rail-page:hidden">{actionLabel}</span>
      </button>
    </RailPageBand>
  )
}
