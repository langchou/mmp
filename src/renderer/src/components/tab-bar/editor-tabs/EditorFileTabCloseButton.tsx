import { X } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'

export function EditorFileTabCloseButton({
  fileIsDirty,
  showsSelectionChrome,
  onClose
}: {
  fileIsDirty: boolean
  showsSelectionChrome: boolean
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      className={cn(
        'flex size-4 items-center justify-center rounded-full transition-colors',
        fileIsDirty
          ? 'hidden text-muted-foreground group-focus-within:flex group-hover:flex hover:bg-secondary hover:text-foreground'
          : showsSelectionChrome
            ? 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            : 'text-transparent group-hover:text-muted-foreground hover:!bg-secondary hover:!text-foreground'
      )}
      type="button"
      // Share the real close affordance with simulator tabs so E2E exercises their actual button.
      data-tab-close-button="true"
      aria-label={t('auto.components.tab.bar.EditorFileTabCloseButton.4655cf570e', 'Close tab')}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onClose()
      }}
    >
      <X className="size-3" />
    </button>
  )
}

/** The dirty dot and close button share one slot so autosave cannot change tab width. */
export function EditorFileTabStatusSlot({
  isDirty,
  isPinned,
  showsSelectionChrome,
  onClose
}: {
  isDirty: boolean
  isPinned: boolean
  showsSelectionChrome: boolean
  onClose: () => void
}): React.JSX.Element {
  return (
    <div className="relative flex size-4 shrink-0 items-center justify-center">
      {isDirty && (
        // Gives way to the close button on hover/focus; pinned tabs have none, so their dot stays.
        <span
          className={cn(
            'absolute size-1.5 rounded-full bg-foreground/70',
            !isPinned && 'group-focus-within:hidden group-hover:hidden'
          )}
        />
      )}
      {!isPinned && (
        <EditorFileTabCloseButton
          fileIsDirty={isDirty}
          showsSelectionChrome={showsSelectionChrome}
          onClose={onClose}
        />
      )}
    </div>
  )
}
