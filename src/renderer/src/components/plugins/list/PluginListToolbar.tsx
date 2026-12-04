import { RefreshCw } from 'lucide-react'
import type { PluginMarketplaceHostSourceState } from '../../../../../preload/api/plugins/plugin-host-api'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip'
import type { PluginListFilter } from './plugin-list-filter'
import { PluginFilterPopover } from './PluginFilterPopover'

/** Tools beside the search: Update all (on the Updates filter), catalog filter, and refresh. */
export function PluginListToolbar({
  updateCount,
  onUpdateAll,
  filter,
  sources,
  onFilterChange,
  refreshBusy,
  onRefresh
}: {
  /** Pending updates when the Updates tab is showing; 0 hides Update all. */
  updateCount: number
  onUpdateAll: () => void
  filter: PluginListFilter
  sources: readonly PluginMarketplaceHostSourceState[]
  onFilterChange: (filter: PluginListFilter) => void
  refreshBusy: boolean
  onRefresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const refreshLabel = t('auto.components.settings.PluginManager.refreshLabel', 'Refresh catalogs')
  return (
    <>
      {updateCount > 0 ? (
        <button
          type="button"
          onClick={onUpdateAll}
          className="inline-flex h-8 cursor-pointer items-center rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90"
        >
          {t('auto.components.settings.PluginManager.updateAll', 'Update all…')}
        </button>
      ) : null}
      {sources.length > 0 ? (
        <PluginFilterPopover filter={filter} sources={sources} onChange={onFilterChange} />
      ) : null}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            disabled={refreshBusy}
            aria-label={refreshLabel}
            onClick={onRefresh}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            <RefreshCw className={cn('size-3.5', refreshBusy && 'animate-spin')} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {refreshLabel}
        </TooltipContent>
      </Tooltip>
    </>
  )
}
