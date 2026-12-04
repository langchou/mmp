import * as TabsPrimitive from 'radix-ui/tabs'
import { Search, X } from 'lucide-react'
import {
  RAIL_CAPSULE_PILL_ACTIVE_CLASS,
  RAIL_CAPSULE_PILL_BASE_CLASS,
  RAIL_CAPSULE_PILL_IDLE_CLASS
} from '@/components/rail-page/RailPageFilterPill'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { Input } from '../../ui/input'
import { PluginsHeroSummary } from './PluginsHeroSummary'

export type PluginCatalogFilter = 'all' | 'installed' | 'available' | 'updates'

type PluginCatalogLayoutProps = {
  filter: PluginCatalogFilter
  onFilterChange: (filter: PluginCatalogFilter) => void
  search: string
  onSearchChange: (search: string) => void
  installedCount: number
  updateCount: number
  toolbar?: React.ReactNode
  /** A row under the search, e.g. the category chips. */
  filters?: React.ReactNode
  children: React.ReactNode
}

function isPluginCatalogFilter(value: string): value is PluginCatalogFilter {
  return value === 'all' || value === 'installed' || value === 'available' || value === 'updates'
}

/** Install-state filter, search and tools above the one plugin list. */
export function PluginCatalogLayout({
  filter,
  onFilterChange,
  search,
  onSearchChange,
  installedCount,
  updateCount,
  toolbar,
  filters,
  children
}: PluginCatalogLayoutProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <section
      aria-label={t('auto.components.pluginCatalog.PluginCatalogLayout.title', 'Plugins')}
      className="@container/plugin-list space-y-5"
    >
      <PluginsHeroSummary installedCount={installedCount} updateCount={updateCount} />
      <div className="flex flex-wrap items-center gap-2.5">
        <TabsPrimitive.Root
          value={filter}
          onValueChange={(value) => {
            if (isPluginCatalogFilter(value)) {
              onFilterChange(value)
            }
          }}
        >
          <TabsPrimitive.List
            aria-label={t(
              'auto.components.pluginCatalog.PluginCatalogLayout.filter',
              'Plugin filter'
            )}
            className="flex flex-wrap items-center gap-1.5"
          >
            <TabsPrimitive.Trigger
              value="all"
              className={cn(
                RAIL_CAPSULE_PILL_BASE_CLASS,
                filter === 'all' ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS
              )}
            >
              {t('auto.components.pluginCatalog.PluginCatalogLayout.all', 'All')}
            </TabsPrimitive.Trigger>
            <TabsPrimitive.Trigger
              value="installed"
              className={cn(
                RAIL_CAPSULE_PILL_BASE_CLASS,
                filter === 'installed'
                  ? RAIL_CAPSULE_PILL_ACTIVE_CLASS
                  : RAIL_CAPSULE_PILL_IDLE_CLASS
              )}
            >
              {t('auto.components.pluginCatalog.PluginCatalogLayout.installed', 'Installed')}
              <span className="font-mono text-3xs opacity-75 tabular-nums">{installedCount}</span>
            </TabsPrimitive.Trigger>
            <TabsPrimitive.Trigger
              value="available"
              className={cn(
                RAIL_CAPSULE_PILL_BASE_CLASS,
                filter === 'available'
                  ? RAIL_CAPSULE_PILL_ACTIVE_CLASS
                  : RAIL_CAPSULE_PILL_IDLE_CLASS
              )}
            >
              {t('auto.components.pluginCatalog.PluginCatalogLayout.notInstalled', 'Not installed')}
            </TabsPrimitive.Trigger>
            {updateCount > 0 ? (
              <TabsPrimitive.Trigger
                value="updates"
                className={cn(
                  RAIL_CAPSULE_PILL_BASE_CLASS,
                  filter === 'updates'
                    ? RAIL_CAPSULE_PILL_ACTIVE_CLASS
                    : RAIL_CAPSULE_PILL_IDLE_CLASS
                )}
              >
                {t('auto.components.pluginCatalog.PluginCatalogLayout.updates', 'Updates')}
                <span className="font-mono text-3xs opacity-75 tabular-nums">{updateCount}</span>
              </TabsPrimitive.Trigger>
            ) : null}
          </TabsPrimitive.List>
        </TabsPrimitive.Root>
        <div className="relative min-w-56 grow [&_input]:h-9 [&_input]:rounded-full [&_input]:border-border [&_input]:bg-secondary/60 [&_input]:shadow-none [&_input:focus-visible]:bg-secondary @max-xl/plugin-list:order-last @max-xl/plugin-list:basis-full">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            inset="leadingIcon"
            adornment={search ? 'trailing' : 'none'}
            aria-label={t(
              'auto.components.pluginCatalog.PluginCatalogLayout.searchLabel',
              'Search plugins'
            )}
            placeholder={t(
              'auto.components.pluginCatalog.PluginCatalogLayout.searchPlaceholder',
              'Search plugins'
            )}
            onChange={(event) => onSearchChange(event.target.value)}
          />
          {search ? (
            <button
              type="button"
              className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              aria-label={t(
                'auto.components.pluginCatalog.PluginCatalogLayout.clearSearch',
                'Clear search'
              )}
              onClick={() => onSearchChange('')}
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
        {toolbar ? <div className="ml-auto flex items-center gap-1.5">{toolbar}</div> : null}
      </div>
      {filters}

      {children}
    </section>
  )
}
