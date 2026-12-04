import { X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function SortableTabCloseButton({
  tabTitle,
  isActive,
  onClose
}: {
  tabTitle: string
  isActive: boolean
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      className={cn(
        'relative z-10 flex size-4 shrink-0 items-center justify-center rounded-full transition-colors',
        isActive
          ? 'text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:bg-secondary focus-visible:text-foreground'
          : 'text-transparent group-hover:text-muted-foreground hover:!bg-secondary hover:!text-foreground focus-visible:!bg-secondary focus-visible:!text-foreground'
      )}
      // Why: stable accessible name lets E2E drive the real close path instead of calling the store.
      aria-label={t('auto.components.tab.bar.SortableTab.6df69d9388', 'Close tab {{value0}}', {
        value0: tabTitle
      })}
      type="button"
      data-tab-close-button="true"
      onPointerDown={(e) => {
        if (e.button === 0) {
          e.stopPropagation()
        }
      }}
      onMouseDown={(e) => {
        if (e.button === 0) {
          e.stopPropagation()
        }
      }}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
    >
      <X className="w-3 h-3" />
    </button>
  )
}
