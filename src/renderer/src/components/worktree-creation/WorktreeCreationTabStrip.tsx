import React from 'react'
import { AlertTriangle, GitBranch, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

/** Match real tab chrome for same-frame creation handoff; name/cancel live here, status in the body. */
export default function WorktreeCreationTabStrip({
  title,
  isError,
  reserveCollapsedSidebarHeaderSpace,
  onCancel
}: {
  title: string
  isError: boolean
  reserveCollapsedSidebarHeaderSpace: boolean
  onCancel: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex h-[32px] shrink-0 items-center border-b border-border/70 bg-background px-1.5">
      {reserveCollapsedSidebarHeaderSpace ? (
        // Reserve the real tab strip’s measured width; no app-region, so the floating header's drag area survives.
        <div className="shrink-0" style={{ width: 'var(--collapsed-sidebar-header-width)' }} />
      ) : null}
      <div className="flex h-7 max-w-[240px] items-center gap-1.5 rounded-full border border-border bg-accent px-2.5 text-xs text-foreground shadow-xs">
        {isError ? (
          <AlertTriangle className="size-3.5 shrink-0 text-destructive" />
        ) : (
          // Keep the tab glyph static; the body owns the single loading spinner.
          <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate font-medium text-foreground">{title}</span>
        <button
          type="button"
          title={t('auto.components.worktree.creation.WorktreeCreationPanel.532aea14ce', 'Cancel')}
          aria-label={t(
            'auto.components.worktree.creation.WorktreeCreationPanel.a3346fc6ed',
            'Cancel worktree creation'
          )}
          onClick={onCancel}
          className="flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
        >
          <X className="size-3" />
        </button>
      </div>
    </div>
  )
}
