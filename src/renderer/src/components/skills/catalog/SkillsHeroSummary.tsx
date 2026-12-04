import React from 'react'
import { BookOpen } from 'lucide-react'
import { RAIL_PAGE_GUTTER_X } from '@/components/rail-page/RailPage'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  DiscoveredSkill,
  SkillSourceKind
} from '../../../../../shared/skills/discovery/skills'

export function SkillsHeroSummary({
  skills,
  sourceCounts,
  scannedSourceCount,
  sharedLinkCount,
  hostLabel
}: {
  skills: readonly DiscoveredSkill[]
  sourceCounts: Record<SkillSourceKind, number>
  scannedSourceCount: number
  sharedLinkCount: number
  hostLabel: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const totalCount = skills.length
  const installedCount = skills.filter((skill) => skill.installed).length
  const installedPct =
    totalCount > 0 ? Math.max(8, Math.min(100, Math.round((installedCount / totalCount) * 100))) : 0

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
                {t('auto.components.skills.SkillsPage.f43ad6edf3', 'Skills')}
              </span>
              <span className="tabular-nums">
                {t('mmp.skills.hero.sourcesScanned', '{{count}} sources scanned', {
                  count: scannedSourceCount
                })}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                  {installedCount}
                </span>
                <span className="text-xs text-muted-foreground">
                  / {totalCount} {t('auto.components.skills.SkillsPage.allSources', 'All')}
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {totalCount > 0 ? `${installedPct}%` : '—'}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className={cn(
                  'h-full rounded-full transition-[width] duration-300',
                  totalCount > 0 ? 'mmp-vitality-bar bg-status-success' : 'bg-muted-foreground/30'
                )}
                style={{ width: `${installedPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-5 pt-0.5">
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {t('mmp.skills.hero.home', 'Home')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {sourceCounts.home}
              </div>
            </div>
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {t('mmp.skills.hero.project', 'Project')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {sourceCounts.repo}
              </div>
            </div>
            <div className="min-w-0">
              <div className="truncate text-2xs text-muted-foreground">
                {t('mmp.skills.hero.bundledAndPlugin', 'Bundled · Plugin')}
              </div>
              <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {sourceCounts.bundled + sourceCounts.plugin}
              </div>
            </div>
          </div>
        </div>

        <div className="mmp-bento-card flex flex-col justify-between gap-3.5 rounded-2xl border border-border bg-card p-4 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-2xs text-muted-foreground">
                {t('mmp.skills.hero.registry', 'Skill Registry')}
              </div>
              <div className="mt-0.5 truncate text-base font-semibold tracking-tight text-foreground">
                {hostLabel ?? t('mmp.skills.hero.localRuntime', 'Local Runtime')}
              </div>
            </div>
            <span className="inline-flex size-2.5 shrink-0 rounded-full border-2 border-status-success bg-status-success-background" />
          </div>

          <div className="flex items-end justify-between gap-3">
            <div className="mmp-silver-emblem flex h-10 w-14 shrink-0 items-center justify-center rounded-xl">
              <BookOpen className="size-4" />
            </div>
            <div className="min-w-0 text-right">
              <div className="text-2xs text-muted-foreground">
                {t('auto.components.skills.SkillsPage.sharedLinks', 'Shared links')}
              </div>
              <div className="mt-0.5 text-sm font-semibold tracking-tight text-foreground tabular-nums">
                {t('mmp.skills.hero.linksAndRoots', '{{links}} links · {{roots}} roots', {
                  links: sharedLinkCount,
                  roots: scannedSourceCount
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
