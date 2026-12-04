import type { KeyboardEvent, RefObject } from 'react'
import { Search, X } from 'lucide-react'
import type { RepoIcon } from '../../../../../shared/repository/appearance/repo-icon'
import { useShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { ShortcutKeyCombo } from '../../ui/ShortcutKeyCombo'
import { cn } from '@/lib/class-names'
import { RepoIconGlyph } from '../../repo/repo-icon'
import { useTranslate } from '@/i18n/use-translate'
import { HighlightedText } from '../../worktree-jump/rows/worktree-jump-palette-row-content'
import {
  getSettingsSearchTitleMatchRanges,
  type SettingsSearchResult
} from './settings-search-results'

type SettingsSearchFieldProps = {
  searchInputRef?: RefObject<HTMLInputElement | null>
  searchAutoFocus?: boolean
  query: string
  listboxId: string
  expanded: boolean
  activeOptionId: string | undefined
  onQueryChange: (query: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}

export function SettingsSearchField({
  searchInputRef,
  searchAutoFocus = false,
  query,
  listboxId,
  expanded,
  activeOptionId,
  onQueryChange,
  onKeyDown
}: SettingsSearchFieldProps): React.JSX.Element {
  const t = useTranslate()
  const searchShortcutCombos = useShortcutKeyComboDetails('settings.search')

  return (
    <div className="px-3.5 py-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={searchInputRef}
          autoFocus={searchAutoFocus}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('auto.components.settings.SettingsSidebar.dbceaa8840', 'Search settings')}
          aria-label={t('auto.components.settings.SettingsSidebar.dbceaa8840', 'Search settings')}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listboxId : undefined}
          aria-activedescendant={activeOptionId}
          className="h-9 w-full rounded-full border border-border bg-secondary/65 pr-14 pl-9 text-[13px] text-foreground placeholder:text-muted-foreground outline-none transition-colors hover:bg-secondary/85 focus:border-ring/50 focus:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        {query === '' ? (
          <span className="pointer-events-none absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center">
            {searchShortcutCombos.map((combo) => (
              <ShortcutKeyCombo
                key={combo.keys.join('-')}
                keys={combo.keys}
                doubleTap={combo.doubleTap}
                size="compact"
              />
            ))}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => {
              onQueryChange('')
              searchInputRef?.current?.focus()
            }}
            aria-label={t('settings.search.clear', 'Clear search')}
            className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}

type SettingsSearchResultsListProps = {
  results: readonly SettingsSearchResult[]
  selectedIndex: number
  query: string
  listboxId: string
  getOptionId: (index: number) => string
  repoSectionById: ReadonlyMap<string, { repoIcon?: RepoIcon | null; badgeColor?: string }>
  groupTitleById: ReadonlyMap<string, string>
  hiddenResultCount: number
  pending: boolean
  onSelect: (result: SettingsSearchResult) => void
}

export function SettingsSearchResultsList({
  results: searchResults,
  selectedIndex: selectedResultIndex,
  query: searchQuery,
  listboxId,
  getOptionId,
  repoSectionById,
  groupTitleById,
  hiddenResultCount,
  pending,
  onSelect
}: SettingsSearchResultsListProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3.5 pt-2 pb-4 scrollbar-sleek">
      {searchResults.length > 0 ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label={t('settings.search.results', 'Settings search results')}
          className="space-y-1"
        >
          {searchResults.map((result, index) => {
            const isSelected = index === selectedResultIndex
            const repoSection = repoSectionById.get(result.section.id)
            const Icon = result.section.icon
            return (
              <button
                key={result.key}
                id={getOptionId(index)}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                data-current={isSelected ? 'true' : undefined}
                // Keep focus in the search field so arrows keep moving through results.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onSelect(result)}
                className={cn(
                  'flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-2xl border px-3.5 py-1.5 text-left outline-none transition-colors duration-150',
                  isSelected
                    ? 'border-border bg-accent text-foreground shadow-xs'
                    : 'border-transparent hover:bg-secondary/60'
                )}
              >
                {repoSection ? (
                  <RepoIconGlyph
                    repoIcon={repoSection.repoIcon}
                    color={repoSection.badgeColor}
                    className="size-4 shrink-0 text-muted-foreground"
                    iconClassName="size-3.5"
                  />
                ) : (
                  <Icon
                    className={cn(
                      'size-4 shrink-0',
                      isSelected ? 'text-foreground' : 'text-muted-foreground'
                    )}
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[13px] leading-[18px] text-foreground">
                    <HighlightedText
                      text={result.entry.title}
                      matchRanges={getSettingsSearchTitleMatchRanges(
                        result.entry.title,
                        searchQuery
                      )}
                    />
                  </span>
                  <span className="block break-words text-xs leading-4 text-muted-foreground">
                    {result.isPane
                      ? repoSection
                        ? t('auto.components.settings.SettingsSidebar.5c9669ff9c', 'Projects')
                        : (groupTitleById.get(result.section.group) ?? result.section.title)
                      : result.section.title}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      ) : null}
      {searchResults.length > 0 && hiddenResultCount > 0 ? (
        <p className="px-3.5 pt-3 text-xs text-muted-foreground">
          {t('settings.search.moreResults', '{{value0}} more · keep typing to narrow', {
            value0: hiddenResultCount
          })}
        </p>
      ) : null}
      {searchResults.length === 0 && !pending ? (
        <p role="status" className="px-3.5 py-6 text-center text-xs text-muted-foreground">
          {t('settings.search.noResults', 'No settings match “{{value0}}”', {
            value0: searchQuery.trim()
          })}
        </p>
      ) : null}
    </div>
  )
}
