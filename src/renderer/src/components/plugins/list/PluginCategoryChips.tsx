import * as ToggleGroupPrimitive from 'radix-ui/toggle-group'
import {
  RAIL_CAPSULE_PILL_ACTIVE_CLASS,
  RAIL_CAPSULE_PILL_BASE_CLASS,
  RAIL_CAPSULE_PILL_IDLE_CLASS
} from '@/components/rail-page/RailPageFilterPill'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { pluginCategoryLabel } from './plugin-category-label'
import { PluginCategoryIcon } from './PluginCategoryBadge'
import type { PluginListEntry } from './plugin-list-entries'
import { pluginFilterCategories, type PluginListFilter } from './plugin-list-filter'

/** One category at a time as always-visible capsule chips; clicking the active one returns to all. */
export function PluginCategoryChips({
  entries,
  filter,
  onChange
}: {
  entries: readonly PluginListEntry[]
  filter: PluginListFilter
  onChange: (filter: PluginListFilter) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const categories = pluginFilterCategories(entries).map(([category]) => category)
  if (categories.length === 0) {
    return null
  }
  const selected = [...filter.categories][0] ?? ''
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={selected}
      onValueChange={(next) => onChange({ ...filter, categories: new Set(next ? [next] : []) })}
      aria-label={t('auto.components.settings.PluginFilterPopover.kind', 'Category')}
      className="flex flex-wrap items-center gap-1.5"
    >
      {categories.map((category) => {
        const active = selected === category
        return (
          <ToggleGroupPrimitive.Item
            key={category}
            value={category}
            className={cn(
              RAIL_CAPSULE_PILL_BASE_CLASS,
              active ? RAIL_CAPSULE_PILL_ACTIVE_CLASS : RAIL_CAPSULE_PILL_IDLE_CLASS
            )}
          >
            <PluginCategoryIcon category={category} />
            {pluginCategoryLabel(category, t)}
          </ToggleGroupPrimitive.Item>
        )
      })}
    </ToggleGroupPrimitive.Root>
  )
}
