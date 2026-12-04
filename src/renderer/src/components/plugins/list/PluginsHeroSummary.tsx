import React from 'react'
import { Blocks } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function PluginsHeroSummary({
  installedCount,
  updateCount
}: {
  installedCount: number
  updateCount: number
}): React.JSX.Element {
  const t = useTranslate()
  const healthyCount = Math.max(0, installedCount - updateCount)
  const vitalityPct =
    installedCount > 0
      ? Math.max(12, Math.min(100, Math.round((healthyCount / installedCount) * 100)))
      : 100

  return (
    <div className="grid items-stretch gap-5 border-b border-border/60 pb-5 lg:grid-cols-12">
      <div className="flex flex-col justify-between gap-3.5 lg:col-span-7">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span className="font-medium text-foreground/90">
              {t('auto.components.pluginCatalog.PluginCatalogLayout.title', 'Plugins')}
            </span>
            <span className="tabular-nums">
              {updateCount > 0
                ? t('mmp.plugins.hero.updatesAvailable', '{{count}} updates available', {
                    count: updateCount
                  })
                : t('mmp.plugins.hero.upToDate', 'Up to date')}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                {installedCount}
              </span>
              <span className="text-xs text-muted-foreground">
                {t('auto.components.pluginCatalog.PluginCatalogLayout.installed', 'Installed')}
              </span>
            </div>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {vitalityPct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className={cn(
                'h-full rounded-full transition-[width] duration-300',
                'mmp-vitality-bar bg-status-success'
              )}
              style={{ width: `${vitalityPct}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-5 pt-0.5">
          <div className="min-w-0">
            <div className="truncate text-2xs text-muted-foreground">
              {t('auto.components.pluginCatalog.PluginCatalogLayout.installed', 'Installed')}
            </div>
            <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
              {installedCount}
            </div>
          </div>
          <div className="min-w-0">
            <div className="truncate text-2xs text-muted-foreground">
              {t('auto.components.pluginCatalog.PluginCatalogLayout.updates', 'Updates')}
            </div>
            <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground tabular-nums">
              {updateCount}
            </div>
          </div>
          <div className="min-w-0">
            <div className="truncate text-2xs text-muted-foreground">
              {t('mmp.plugins.hero.sandbox', 'Sandbox')}
            </div>
            <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground">
              {t('mmp.plugins.hero.isolated', 'Isolated')}
            </div>
          </div>
        </div>
      </div>

      <div className="mmp-bento-card flex flex-col justify-between gap-3.5 rounded-2xl border border-border bg-card p-4 lg:col-span-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-2xs text-muted-foreground">
              {t('mmp.plugins.hero.marketplace', 'Plugin Marketplace')}
            </div>
            <div className="mt-0.5 truncate text-base font-semibold tracking-tight text-foreground">
              {t('mmp.plugins.hero.extensionHost', 'Obsidian Extension Host')}
            </div>
          </div>
          <span className="inline-flex size-2.5 shrink-0 rounded-full border-2 border-status-success bg-status-success-background" />
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="mmp-silver-emblem flex h-10 w-14 shrink-0 items-center justify-center rounded-xl">
            <Blocks className="size-4" />
          </div>
          <div className="min-w-0 text-right">
            <div className="text-2xs text-muted-foreground">
              {t('mmp.plugins.hero.status', 'Status')}
            </div>
            <div className="mt-0.5 text-sm font-semibold tracking-tight text-foreground tabular-nums">
              {t('mmp.plugins.hero.healthyCount', '{{healthy}}/{{total}} healthy', {
                healthy: healthyCount,
                total: installedCount
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
