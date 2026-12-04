import React from 'react'
import { Search, X } from 'lucide-react'
import { isClipboardTextByteLengthOverLimit } from '../../../../../shared/clipboard/clipboard-text'
import { formatKeybindingList } from '../../../../../shared/keybindings/formatting'
import type { KeybindingDefinition } from '../../../../../shared/keybindings/types'
import { cn } from '../../../lib/class-names'
import type { ShortcutTerminalStatus } from './shortcut-terminal-status'
import { matchesSettingsSearch, type SettingsSearchEntry } from '../search/settings-search'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'

export type ShortcutFilter = 'all' | 'modified' | 'unassigned' | 'conflicts'

export type ShortcutRowModel = {
  item: KeybindingDefinition
  groupTitle: string
  effective: readonly string[]
  modified: boolean
  clearOnly: boolean
  warnings: readonly string[]
  terminalStatus?: ShortcutTerminalStatus
}

export type ShortcutRowsByGroup = {
  title: string
  rows: ShortcutRowModel[]
}

const SHORTCUT_FILTER_LABELS: Record<ShortcutFilter, () => string> = {
  all: () => translate('auto.components.settings.ShortcutFilterRail.filterAll', 'All'),
  modified: () => translate('auto.components.settings.ShortcutCommandBlock.287e07ddde', 'Modified'),
  unassigned: () =>
    translate('auto.components.settings.ShortcutFilterRail.filterUnassigned', 'Unassigned'),
  conflicts: () =>
    translate('auto.components.settings.ShortcutFilterRail.filterConflicts', 'Conflicts')
}

export const SHORTCUT_LOCAL_SEARCH_QUERY_MAX_BYTES = 2 * 1024

export function isShortcutLocalSearchQueryTooLarge(
  query: string,
  maxBytes = SHORTCUT_LOCAL_SEARCH_QUERY_MAX_BYTES
): boolean {
  return isClipboardTextByteLengthOverLimit(query, maxBytes)
}

export function normalizeShortcutLocalSearchQuery(query: string): string | null {
  if (isShortcutLocalSearchQueryTooLarge(query)) {
    return null
  }
  return query.trim().toLowerCase()
}

export function getShortcutSearchEntry(row: ShortcutRowModel): SettingsSearchEntry {
  return {
    title: row.item.title,
    description: translate(
      'auto.components.settings.ShortcutFilterRail.1d5634ba31',
      '{{value0}} shortcut',
      { value0: row.groupTitle }
    ),
    keywords: [...row.item.searchKeywords]
  }
}

export function buildShortcutGlobalSearchMatcher(
  rows: readonly ShortcutRowModel[],
  searchQuery: string
): (row: ShortcutRowModel) => boolean {
  const rowMatches = (row: ShortcutRowModel): boolean =>
    matchesSettingsSearch(searchQuery, getShortcutSearchEntry(row))
  return rows.some(rowMatches) ? rowMatches : () => true
}

export function matchesShortcutFilter(row: ShortcutRowModel, filter: ShortcutFilter): boolean {
  switch (filter) {
    case 'modified':
      return row.modified
    case 'unassigned':
      return row.effective.length === 0
    case 'conflicts':
      return row.warnings.length > 0
    case 'all':
      return true
  }
}

export function matchesShortcutLocalSearch(
  row: ShortcutRowModel,
  query: string,
  platform: NodeJS.Platform
): boolean {
  if (!query) {
    return true
  }
  if (isShortcutLocalSearchQueryTooLarge(query)) {
    return false
  }
  const searchableText = [
    row.item.title,
    row.item.id,
    row.groupTitle,
    ...row.item.searchKeywords,
    formatKeybindingList(row.effective, platform)
  ]
  return searchableText.some((value) => value.toLowerCase().includes(query))
}

export function ShortcutFilterRail({
  searchInputRef,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  filterCounts,
  visibleCount,
  totalCount
}: {
  searchInputRef: React.Ref<HTMLInputElement>
  query: string
  onQueryChange: (value: string) => void
  filter: ShortcutFilter
  onFilterChange: (value: ShortcutFilter) => void
  filterCounts: Record<ShortcutFilter, number>
  visibleCount: number
  totalCount: number
}): React.JSX.Element {
  const t = useTranslate()
  const filters = (Object.keys(SHORTCUT_FILTER_LABELS) as ShortcutFilter[]).map((id) => ({
    id,
    label: SHORTCUT_FILTER_LABELS[id](),
    count: filterCounts[id]
  }))

  return (
    <aside className="flex min-h-0 flex-col gap-5 xl:h-full">
      <div className="shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-3 px-1">
          <label htmlFor="shortcut-filter-search" className="text-xs font-medium text-foreground">
            {t('auto.components.settings.ShortcutFilterRail.02dc7d4251', 'Find shortcuts')}
          </label>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {visibleCount}/{totalCount}
          </span>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchInputRef}
            id="shortcut-filter-search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t(
              'auto.components.settings.ShortcutFilterRail.f733c4b89f',
              'Search command or keys'
            )}
            className="h-9 w-full rounded-full border border-border bg-secondary/65 pr-8 pl-9 text-[13px] text-foreground placeholder:text-muted-foreground outline-none transition-colors hover:bg-secondary/85 focus:border-ring/50 focus:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          {query ? (
            <button
              type="button"
              aria-label={t(
                'auto.components.settings.ShortcutFilterRail.df8466f3fc',
                'Clear shortcut search'
              )}
              onClick={() => onQueryChange('')}
              className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <nav
        aria-label={t(
          'auto.components.settings.ShortcutFilterRail.8a1e78c14b',
          'Shortcut status filters'
        )}
        className="shrink-0 space-y-2"
      >
        <p className="px-2 text-[11px] font-medium tracking-wider text-muted-foreground/75 uppercase">
          {t('auto.components.settings.ShortcutFilterRail.28b63545bf', 'Status')}
        </p>
        <div className="grid gap-1">
          {filters.map((option) => {
            const isActive = filter === option.id
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onFilterChange(option.id)}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-2 rounded-full border px-3.5 py-1.5 text-left text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  isActive
                    ? 'border-border bg-accent font-medium text-foreground shadow-xs'
                    : 'border-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                )}
              >
                <span className="truncate">{option.label}</span>
                <span className="rounded-full bg-background/60 px-2 py-0.5 text-2xs tabular-nums text-muted-foreground">
                  {option.count}
                </span>
              </button>
            )
          })}
        </div>
      </nav>
    </aside>
  )
}
