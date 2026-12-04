import { BookOpen, Download, RefreshCw } from 'lucide-react'
import { RailPageNotice } from '@/components/rail-page/RailPage'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { SKILLS_PAGE_COLUMN } from './skills-page-column'

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7]

export function SkillsListSkeleton(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div>
      <p
        className="px-(--rail-page-gutter) py-2 text-xs text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        {t('auto.components.skills.SkillsPage.cd7893fbc1', 'Scanning skills')}
      </p>
      <div className="mmp-bento-card mx-(--rail-page-gutter) overflow-hidden rounded-2xl border border-border bg-card">
        {SKELETON_ROWS.map((row) => (
          <div
            key={row}
            className="flex items-start gap-3 border-b border-border/50 px-4 py-3 last:border-b-0"
          >
            <div className="mt-0.5 size-4 shrink-0 animate-pulse rounded bg-muted/70" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3.5 w-48 animate-pulse rounded bg-muted/70" />
              <div className="h-3 w-full max-w-lg animate-pulse rounded bg-muted/50" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function SkillsNoMatchesState({
  onClearFilters
}: {
  onClearFilters: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mmp-bento-card mx-(--rail-page-gutter) my-6 flex flex-col items-center gap-2.5 rounded-2xl border border-border bg-card px-6 py-12 text-center">
      <p className="text-sm font-semibold text-foreground">
        {t('auto.components.skills.SkillsPage.6a62a0168c', 'No matches')}
      </p>
      <p className="max-w-sm text-xs leading-5 text-muted-foreground">
        {t(
          'auto.components.skills.SkillsPage.08a321a984',
          'No skill matches the current search and filters.'
        )}
      </p>
      <button
        type="button"
        onClick={onClearFilters}
        className="mt-1 inline-flex h-8 cursor-pointer items-center rounded-full border border-border bg-secondary/70 px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent"
      >
        {t('auto.components.skills.SkillsPage.clearFilters', 'Clear filters')}
      </button>
    </div>
  )
}

export function SkillsEmptyState({
  onRefresh,
  onInstallFromLink
}: {
  onRefresh: () => void
  onInstallFromLink: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mmp-bento-card mx-(--rail-page-gutter) my-6 flex flex-col items-center gap-3.5 rounded-2xl border border-border bg-card px-6 py-12 text-center">
      <div className="mmp-silver-emblem flex size-12 items-center justify-center rounded-xl">
        <BookOpen className="size-5" />
      </div>
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-foreground">
          {t('auto.components.skills.SkillsPage.4acd6d68ec', 'No skills found')}
        </h2>
        <p className="max-w-sm text-xs leading-5 text-muted-foreground">
          {t(
            'auto.components.skills.SkillsPage.emptyCopy',
            'The scanned skill folders are empty. Install a shared bundle, or refresh after adding a skill.'
          )}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onInstallFromLink}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90"
        >
          <Download className="size-3.5" />
          {t('auto.components.skills.SkillsPage.aee7b99cc6', 'Install from link')}
        </button>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent"
        >
          <RefreshCw className="size-3.5" />
          {t('auto.components.skills.SkillsPage.cb142070b4', 'Refresh')}
        </button>
      </div>
    </div>
  )
}

export function SkillsScanErrorBand({
  detail,
  disabled,
  onRetry
}: {
  detail?: string
  disabled: boolean
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="border-b border-destructive/30 bg-destructive/10">
      <div
        className={cn(SKILLS_PAGE_COLUMN, 'flex flex-wrap items-center justify-between gap-3 py-2')}
      >
        <div className="min-w-0 flex-1" role="alert">
          <p className={cn('text-xs text-destructive', detail && 'font-medium')}>
            {t('auto.components.skills.SkillsPage.ea72d6185b', 'Could not scan skills')}
          </p>
          {detail ? (
            <p className="break-words whitespace-pre-line text-xs leading-snug text-destructive">
              {detail}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onRetry}
          className="inline-flex h-7 cursor-pointer items-center rounded-full border border-border bg-secondary/70 px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
        >
          {t('auto.components.skills.SkillsPage.retry', 'Retry')}
        </button>
      </div>
    </div>
  )
}

/** One page-level sentence instead of the same reason repeated on every row. */
export function SkillsRemoteShareNotice({ hostLabel }: { hostLabel: string }): React.JSX.Element {
  const t = useTranslate()
  return (
    <RailPageNotice>
      <p className="text-xs text-muted-foreground">
        {t(
          'auto.components.skills.SkillsPage.remoteShareNotice',
          'These skills live on {{host}}. Open Skills on that machine to share them.',
          { host: hostLabel }
        )}
      </p>
    </RailPageNotice>
  )
}
