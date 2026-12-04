import React from 'react'
import { Files } from 'lucide-react'
import type { ArtifactListItem } from '../../../../shared/artifacts/artifacts'
import { formatBytesOneDecimal } from '../../../../shared/text/format-bytes'
import { RAIL_PAGE_GUTTER_X } from '@/components/rail-page/RailPage'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function ArtifactsHeroSummary({
  artifacts
}: {
  artifacts: readonly ArtifactListItem[]
}): React.JSX.Element {
  const t = useTranslate()
  const totalCount = artifacts.length
  const totalBytes = artifacts.reduce((sum, item) => sum + item.artifact.byteSize, 0)
  const htmlCount = artifacts.filter(
    (item) =>
      item.artifact.sourceContentType === 'text/html' ||
      item.artifact.sourceContentType.includes('markdown')
  ).length
  const mediaCount = Math.max(0, totalCount - htmlCount)
  const vitalityPct = totalCount > 0 ? 100 : 0

  return (
    <section
      className={cn(
        'shrink-0 border-b border-border/60 py-4 @max-[40rem]/rail-page:hidden',
        RAIL_PAGE_GUTTER_X
      )}
    >
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-3.5 lg:col-span-7">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span className="font-medium text-foreground/90">
                {t('auto.components.artifacts.ArtifactsPage.title', 'Artifacts')}
              </span>
              <span className="tabular-nums">
                {t('mmp.artifacts.hero.totalSize', '{{size}} total', {
                  size: formatBytesOneDecimal(totalBytes)
                })}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                  {totalCount}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('mmp.artifacts.hero.published', 'Published')}
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {formatBytesOneDecimal(totalBytes)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className={cn(
                  'h-full rounded-full transition-[width] duration-300',
                  totalCount > 0 ? 'mmp-vitality-bar bg-status-success' : 'bg-muted-foreground/30'
                )}
                style={{ width: `${vitalityPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-5 pt-0.5">
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {t('mmp.artifacts.hero.total', 'Total')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {totalCount}
              </div>
            </div>
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {t('mmp.artifacts.hero.docsAndHtml', 'Docs & HTML')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {htmlCount}
              </div>
            </div>
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {t('mmp.artifacts.hero.mediaAndFiles', 'Media & Files')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {mediaCount}
              </div>
            </div>
          </div>
        </div>

        <div className="mmp-bento-card flex flex-col justify-between gap-3.5 rounded-2xl border border-border bg-card p-4 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-2xs text-muted-foreground">
                {t('mmp.artifacts.hero.gallery', 'Artifact Gallery')}
              </div>
              <div className="mt-0.5 truncate text-base font-semibold tracking-tight text-foreground">
                {t('mmp.artifacts.hero.sharedPreviews', 'Shared Previews')}
              </div>
            </div>
            <span className="inline-flex size-2.5 shrink-0 rounded-full border-2 border-status-success bg-status-success-background" />
          </div>

          <div className="flex items-end justify-between gap-3">
            <div className="mmp-silver-emblem flex h-10 w-14 shrink-0 items-center justify-center rounded-xl">
              <Files className="size-4" />
            </div>
            <div className="min-w-0 text-right">
              <div className="text-2xs text-muted-foreground">
                {t('mmp.artifacts.hero.storage', 'Storage')}
              </div>
              <div className="mt-0.5 text-sm font-semibold tracking-tight text-foreground tabular-nums">
                {formatBytesOneDecimal(totalBytes)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
