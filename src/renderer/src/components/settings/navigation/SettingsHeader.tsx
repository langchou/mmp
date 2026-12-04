import type { ReactNode } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { BreadcrumbButton } from '../../ui/breadcrumb-button'

type SettingsHeaderProps = {
  title: string
  subPageTitle?: string
  hostPicker?: ReactNode
  compact?: boolean
  /** The middle crumb: back from a sub-page to its section. */
  onParent: () => void
  onClose: () => void
}

export function SettingsHeader({
  title,
  subPageTitle,
  hostPicker,
  compact = false,
  onParent,
  onClose
}: SettingsHeaderProps): React.JSX.Element {
  const t = useTranslate()
  const settingsCrumbLabel = t('settings.breadcrumb.settings', 'Settings')
  const breadcrumbAriaLabel = t('settings.breadcrumb.label', 'Settings breadcrumb')

  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-3 px-8 pt-3 pb-1 text-xs">
      {compact ? (
        <div className="min-w-0 flex-1" />
      ) : (
        <nav aria-label={breadcrumbAriaLabel} className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center rounded-full border border-border/70 bg-secondary/65 px-2.5 py-0.5 text-2xs font-medium text-muted-foreground">
            {settingsCrumbLabel}
          </span>
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/60" />
          {subPageTitle ? (
            <>
              <BreadcrumbButton onClick={onParent}>{title}</BreadcrumbButton>
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground/60"
              />
              <span aria-current="page" className="truncate text-sm font-medium text-foreground">
                {subPageTitle}
              </span>
            </>
          ) : (
            <span aria-current="page" className="truncate text-sm font-medium text-foreground">
              {title}
            </span>
          )}
        </nav>
      )}
      <div className={cn('flex shrink-0 items-center gap-2.5', compact && 'ml-auto')}>
        {hostPicker ? <div className="min-w-0">{hostPicker}</div> : null}
        <button
          type="button"
          onClick={onClose}
          aria-label={t('settings.breadcrumb.close', 'Close settings')}
          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/80 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </header>
  )
}
