import { Loader2, Trash2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

/** The toolbar's left side while rows are checked: count, the bulk action, and the way back out. */
export function ArtifactListSelectionBar({
  ref,
  count,
  deleteDisabled,
  onDelete,
  onClear
}: {
  ref?: React.Ref<HTMLDivElement>
  count: number
  deleteDisabled: boolean
  onDelete: () => void
  onClear: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div ref={ref} className="flex min-w-0 items-center gap-1.5">
      <span className="me-1 shrink-0 text-xs font-medium tabular-nums">
        {t('auto.components.artifacts.ArtifactListSelectionBar.selected', '{{count}} selected', {
          count,
          defaultValue_one: '{{count}} selected'
        })}
      </span>
      <button
        type="button"
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-destructive/15 hover:text-destructive aria-disabled:pointer-events-none aria-disabled:opacity-50"
        aria-disabled={deleteDisabled || undefined}
        aria-busy={deleteDisabled || undefined}
        onClick={() => {
          if (!deleteDisabled) {
            onDelete()
          }
        }}
      >
        {deleteDisabled ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Trash2 className="size-3.5" />
        )}
        {t('auto.components.artifacts.ArtifactListSelectionBar.delete', 'Delete')}
      </button>
      <button
        type="button"
        onClick={onClear}
        className="inline-flex h-8 cursor-pointer items-center rounded-full border border-border bg-secondary/60 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      >
        {t('auto.components.artifacts.ArtifactListSelectionBar.clear', 'Clear')}
      </button>
    </div>
  )
}
