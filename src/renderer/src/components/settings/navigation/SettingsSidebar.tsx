import type { KeyboardEvent, RefObject } from 'react'
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import type {
  SettingsNavIcon,
  SettingsNavInstallStatus
} from '@/components/settings/navigation/settings-navigation-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { cn } from '@/lib/class-names'
import { SetupGuideProgressRing } from '../../setup-guide/SetupGuideProgressRing'
import {
  useSettingsSetupGuideProgress,
  type SettingsSetupGuideProgress
} from '../setup-guide/settings-setup-guide-progress'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { resolveLeftSidebarStyleVariables } from '@/app-shell/appearance/left-sidebar-appearance'
import { useAppStore } from '@/store/index'
import { BotAvatar } from '../../bots/BotAvatar'
import type { Bot } from '../../../../../shared/bot-types'
import {
  rankSettingsSearchResults,
  SETTINGS_SEARCH_RESULT_LIMIT,
  type SettingsSearchResult
} from './settings-search-results'
import { WorkspaceCleanupNavProgress } from '../../workspace-cleanup/removal/run/WorkspaceCleanupNavProgress'
import { scrollActiveSettingsNavItemIntoView } from './settings-navigation-foundations'
import { SettingsSearchField, SettingsSearchResultsList } from './SettingsSidebarSearch'
import { SettingsSidebarProjectList, type RepoNavSectionItem } from './SettingsSidebarProjectList'
import { resolveBackToWorkbenchLabel } from './settings-mmp-copy'

type NavSection = {
  id: string
  title: string
  icon: SettingsNavIcon
  badge?: string
  installStatus?: SettingsNavInstallStatus
  bot?: Pick<Bot, 'id' | 'name' | 'avatar' | 'hostId'>
}

type NavGroup = {
  id: string
  title: string
  sections: NavSection[]
}

type SettingsSidebarProps = {
  activeSectionId: string
  settings: GlobalSettings | null
  generalGroups: NavGroup[]
  repoSections: RepoNavSectionItem[]
  searchCandidates: readonly SettingsSearchResult[]
  searchInputRef?: RefObject<HTMLInputElement | null>
  searchAutoFocus?: boolean
  onBack: () => void
  onSelectSection: (sectionId: string) => void
  onOpenSearchResult: (result: SettingsSearchResult) => void
}

type VisibleInstallStatus = Extract<
  SettingsNavInstallStatus,
  'update-available' | 'needs-attention'
>

function isVisibleInstallStatus(
  status: SettingsNavInstallStatus | undefined
): status is VisibleInstallStatus {
  return status === 'update-available' || status === 'needs-attention'
}

function SettingsSetupGuideNavRow({
  progress,
  setupActive,
  onSelect
}: {
  progress: SettingsSetupGuideProgress
  setupActive: boolean
  onSelect: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      aria-current={setupActive ? 'page' : undefined}
      aria-label={t(
        'auto.components.settings.SettingsSidebar.82db1b7de4',
        'Onboarding checklist, {{value0}} of {{value1}} done. Show setup guide.',
        { value0: progress.doneCount, value1: progress.total }
      )}
      onClick={() => onSelect()}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2.5 rounded-full border px-3.5 py-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
        setupActive
          ? 'border-border bg-accent font-medium text-foreground shadow-xs'
          : 'border-border/60 bg-secondary/45 text-muted-foreground hover:bg-secondary/75 hover:text-foreground'
      )}
    >
      <SetupGuideProgressRing
        done={progress.doneCount}
        total={progress.total}
        sizeClassName="size-4"
        tooltipLabel={t(
          'auto.components.settings.SettingsSidebar.progressComplete',
          '{{value0}}/{{value1}} complete',
          { value0: progress.doneCount, value1: progress.total }
        )}
      />
      <span className="truncate text-[13px] font-medium leading-4">
        {t('auto.components.settings.SettingsSidebar.6503182299', 'Onboarding checklist')}
      </span>
    </button>
  )
}

export function SettingsSidebar({
  activeSectionId,
  settings,
  generalGroups,
  repoSections,
  searchCandidates,
  searchInputRef,
  searchAutoFocus = false,
  onBack,
  onSelectSection,
  onOpenSearchResult
}: SettingsSidebarProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const isWebClient = isWebClientLocation()
  const searchQuery = useAppStore((state) => state.settingsSearchInputQuery)
  const setSearchQuery = useAppStore((state) => state.setSettingsSearchQuery)
  const navScrollRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const rankedResults = useMemo(
    () => rankSettingsSearchResults(deferredSearchQuery, searchCandidates),
    [searchCandidates, deferredSearchQuery]
  )
  const searchResults = rankedResults.slice(0, SETTINGS_SEARCH_RESULT_LIMIT)
  const hiddenResultCount = rankedResults.length - searchResults.length
  const isSearching = searchQuery.trim() !== ''
  const [selectedResultKey, setSelectedResultKey] = useState<string | null>(null)
  const selectedResultIndex = Math.max(
    0,
    searchResults.findIndex((result) => result.key === selectedResultKey)
  )
  const selectedResult = isSearching ? searchResults[selectedResultIndex] : undefined
  const repoSectionById = useMemo(
    () => new Map(repoSections.map((section) => [section.id, section] as const)),
    [repoSections]
  )
  const groupTitleById = useMemo(
    () => new Map(generalGroups.map((group) => [group.id, group.title] as const)),
    [generalGroups]
  )
  const getOptionId = (index: number): string => `${listboxId}-option-${index}`

  const pickResult = (result: SettingsSearchResult): void => {
    setSelectedResultKey(result.key)
    onOpenSearchResult(result)
  }
  const changeSearchQuery = (query: string): void => {
    setSearchQuery(query)
    setSelectedResultKey(null)
  }
  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) {
      return
    }
    if (event.key === 'Escape' && searchQuery !== '') {
      event.preventDefault()
      changeSearchQuery('')
      return
    }
    if (!selectedResult) {
      return
    }
    const count = searchResults.length
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const nextIndex = (selectedResultIndex + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
      setSelectedResultKey(searchResults[nextIndex].key)
      document.getElementById(getOptionId(nextIndex))?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      pickResult(selectedResult)
    }
  }

  const setupGuideProgress = useSettingsSetupGuideProgress(!isWebClient)
  const leftSidebarStyle = useMemo(() => resolveLeftSidebarStyleVariables(settings), [settings])
  const setupActive = activeSectionId === 'setup-guide'
  const showSetupGuideTopRow =
    !isWebClient &&
    setupGuideProgress.ready &&
    setupGuideProgress.doneCount < setupGuideProgress.total

  useEffect(() => {
    if (isSearching) {
      return
    }
    scrollActiveSettingsNavItemIntoView(navScrollRef.current)
    const frameId = requestAnimationFrame(() =>
      scrollActiveSettingsNavItemIntoView(navScrollRef.current)
    )
    return () => cancelAnimationFrame(frameId)
  }, [activeSectionId, isSearching, showSetupGuideTopRow, repoSections.length])

  const navItemClassName = (isActive: boolean): string =>
    cn(
      'flex w-full cursor-pointer items-center gap-2.5 rounded-full border px-3.5 py-1.5 text-left text-[13px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring',
      isActive
        ? 'border-border bg-accent font-medium text-foreground shadow-xs'
        : 'border-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
    )

  const installStatusLabel = (status: VisibleInstallStatus): string => {
    switch (status) {
      case 'update-available':
        return t(
          'auto.components.skills.SkillFreshnessStatusPill.updateAvailable',
          'Update available'
        )
      case 'needs-attention':
        return t('auto.components.skills.SkillFreshnessStatusPill.needsAttention', 'Review skill')
    }
  }

  const legacyBackLabel = t('auto.components.settings.SettingsSidebar.60f8a673a7', 'Back to app')
  const backLabel = resolveBackToWorkbenchLabel(intlLocale, legacyBackLabel)

  return (
    <aside
      className="flex w-[272px] shrink-0 flex-col border-r border-border/70 bg-worktree-sidebar"
      style={leftSidebarStyle}
    >
      <div className="flex shrink-0 items-center px-3.5 pt-3.5 pb-1.5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/80 px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronLeft className="size-3.5 text-muted-foreground" aria-hidden />
          <span>{backLabel}</span>
        </button>
      </div>

      <SettingsSearchField
        searchInputRef={searchInputRef}
        searchAutoFocus={searchAutoFocus}
        query={searchQuery}
        listboxId={listboxId}
        expanded={isSearching && searchResults.length > 0}
        activeOptionId={selectedResult ? getOptionId(selectedResultIndex) : undefined}
        onQueryChange={changeSearchQuery}
        onKeyDown={handleSearchKeyDown}
      />

      {isSearching ? (
        <SettingsSearchResultsList
          results={searchResults}
          selectedIndex={selectedResultIndex}
          query={searchQuery}
          listboxId={listboxId}
          getOptionId={getOptionId}
          repoSectionById={repoSectionById}
          groupTitleById={groupTitleById}
          hiddenResultCount={hiddenResultCount}
          pending={deferredSearchQuery !== searchQuery}
          onSelect={pickResult}
        />
      ) : null}

      {!isSearching && showSetupGuideTopRow ? (
        <div className="px-3.5 pt-1 pb-2">
          <SettingsSetupGuideNavRow
            progress={setupGuideProgress}
            setupActive={setupActive}
            onSelect={() => onSelectSection('setup-guide')}
          />
        </div>
      ) : null}

      {isSearching ? null : (
        <div
          ref={navScrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-3.5 pt-2 pb-5 scrollbar-sleek"
        >
          <div className="space-y-5">
            {generalGroups.map((group) => (
              <div key={group.id} className="space-y-1.5">
                <p className="px-3.5 text-[11px] font-medium tracking-wider text-muted-foreground/75 uppercase">
                  {group.title}
                </p>
                <div className="space-y-1">
                  {group.sections
                    .filter((section) => section.id !== 'setup-guide')
                    .map((section) => {
                      const Icon = section.icon
                      const isActive = activeSectionId === section.id

                      return (
                        <button
                          key={section.id}
                          type="button"
                          aria-current={isActive ? 'page' : undefined}
                          data-current={isActive ? 'true' : undefined}
                          onClick={() => onSelectSection(section.id)}
                          className={navItemClassName(isActive)}
                        >
                          {section.bot ? (
                            <BotAvatar bot={section.bot} className="size-4 rounded-sm text-3xs" />
                          ) : (
                            <Icon className="size-4 shrink-0" />
                          )}
                          <span className="truncate">{section.title}</span>
                          {section.id === 'workspace-cleanup' ? (
                            <WorkspaceCleanupNavProgress />
                          ) : null}
                          {isVisibleInstallStatus(section.installStatus) ? (
                            <span className="ml-auto shrink-0 rounded-full border border-status-warning/40 bg-status-warning/10 px-2 py-0.5 text-3xs font-medium leading-none text-status-warning">
                              {installStatusLabel(section.installStatus)}
                            </span>
                          ) : section.badge ? (
                            <span className="ml-auto shrink-0 rounded-full border border-border/70 bg-secondary/80 px-2 py-0.5 text-3xs font-medium tracking-wide text-muted-foreground">
                              {section.badge}
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                </div>
              </div>
            ))}

            <SettingsSidebarProjectList
              repoSections={repoSections}
              activeSectionId={activeSectionId}
              navItemClassName={navItemClassName}
              onSelectSection={onSelectSection}
            />
          </div>
        </div>
      )}
    </aside>
  )
}
