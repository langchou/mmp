import React from 'react'
import { getPageNumbers } from '@/components/task-page/task-page-pagination-page-numbers'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { ChevronLeft, LoaderCircle, ChevronRight } from 'lucide-react'
export function PaginationBar({
  currentPage,
  totalPages,
  loadingTarget,
  disabled = false,
  onPageChange
}: {
  currentPage: number
  totalPages: number
  loadingTarget: number | null
  disabled?: boolean
  onPageChange: (page: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  const pageNumbers = getPageNumbers(currentPage, totalPages)
  const btnClass =
    'inline-flex h-8 w-24 cursor-pointer items-center justify-center gap-1 rounded-full border border-border bg-secondary/60 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-40'
  const numClass = (page: number): string =>
    cn(
      'inline-flex size-8 cursor-pointer items-center justify-center rounded-full border text-xs font-medium tabular-nums transition-colors',
      page === currentPage
        ? 'border-border bg-accent text-foreground shadow-xs'
        : 'border-transparent bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'
    )
  return (
    <nav
      aria-label={t('auto.components.TaskPage.e65757a338', 'Pagination')}
      className="flex items-center justify-center gap-1 border-t border-border/50 px-4 py-3"
    >
      <button
        type="button"
        disabled={disabled || currentPage === 0 || loadingTarget !== null}
        onClick={() => onPageChange(currentPage - 1)}
        aria-label={t('auto.components.TaskPage.6cd6b3ae6a', 'Previous page')}
        className={btnClass}
      >
        <ChevronLeft className="size-4" />
        {t('auto.components.TaskPage.297a805b64', 'Previous')}
      </button>

      {pageNumbers.map((entry, idx) =>
        entry === 'ellipsis' ? (
          <span
            key={`ellipsis-${idx}`}
            aria-hidden
            className="inline-flex size-8 items-center justify-center text-sm text-muted-foreground"
          >
            {t('auto.components.TaskPage.cd171f3391', '...')}
          </span>
        ) : (
          <button
            key={entry}
            type="button"
            disabled={disabled || (loadingTarget !== null && loadingTarget !== entry)}
            onClick={() => onPageChange(entry)}
            aria-label={t('auto.components.TaskPage.ae859c816b', 'Page {{value0}}', {
              value0: entry + 1
            })}
            aria-current={entry === currentPage ? 'page' : undefined}
            className={numClass(entry)}
          >
            {loadingTarget === entry ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              entry + 1
            )}
          </button>
        )
      )}

      <button
        type="button"
        disabled={disabled || currentPage >= totalPages - 1 || loadingTarget !== null}
        onClick={() => onPageChange(currentPage + 1)}
        aria-label={t('auto.components.TaskPage.0c8df28045', 'Next page')}
        className={btnClass}
      >
        {t('auto.components.TaskPage.b73717af92', 'Next')}
        <ChevronRight className="size-4" />
      </button>
    </nav>
  )
}
