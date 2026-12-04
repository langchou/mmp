import { ChevronDown, Filter, Search, X } from 'lucide-react'
import { useMemo } from 'react'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { getWorkspaceStatusVisualMeta } from '../../sidebar/workspace-status/presentation/workspace-status'
import type {
  DashboardCard,
  DashboardFilterOptions
} from '../../../../../shared/agent-status/presentation/dashboard-snapshot'
import {
  activeDashboardFilterCount,
  type DashboardFilters,
  type DashboardReviewFilter,
  toggleDashboardFilter
} from './agent-board-filtering'
import {
  projectOptions,
  REVIEW_OPTIONS,
  reviewCountsByState,
  reviewStateLabel,
  workspaceStatusOptions
} from './agent-dashboard-filter-options'
import { AgentDashboardFilterChips } from './AgentDashboardFilterChips'
import { FilterOptionCount } from './FilterOptionCount'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'

type AgentDashboardToolbarProps = {
  cards: DashboardCard[]
  filterOptions?: DashboardFilterOptions
  filteredCount: number
  query: string
  onQueryChange: (query: string) => void
  filters: DashboardFilters
  onFiltersChange: (filters: DashboardFilters) => void
  searchInputRef: React.RefObject<HTMLInputElement | null>
  /** Use a popover for range sliders; Radix menus consume their arrow keys. */
  filterControl?: React.ReactNode
}

export function AgentDashboardToolbar({
  cards,
  filterOptions,
  filteredCount,
  query,
  onQueryChange,
  filters,
  onFiltersChange,
  searchInputRef,
  filterControl
}: AgentDashboardToolbarProps): React.JSX.Element {
  const t = useTranslate()
  const isMac = navigator.userAgent.includes('Mac')
  const projects = useMemo(
    () => projectOptions(cards, filterOptions?.projects),
    [cards, filterOptions?.projects]
  )
  const statuses = useMemo(
    () => workspaceStatusOptions(cards, filterOptions?.workspaceStatuses, t),
    [cards, filterOptions?.workspaceStatuses, t]
  )
  const reviewCounts = useMemo(() => reviewCountsByState(cards), [cards])
  const activeCount = activeDashboardFilterCount(filters)
  const toggleProject = (id: string): void =>
    onFiltersChange({ ...filters, projects: toggleDashboardFilter(filters.projects, id) })
  const toggleStatus = (id: string): void =>
    onFiltersChange({
      ...filters,
      workspaceStatuses: toggleDashboardFilter(filters.workspaceStatuses, id)
    })
  const toggleReview = (id: DashboardReviewFilter): void =>
    onFiltersChange({
      ...filters,
      reviewStates: toggleDashboardFilter(filters.reviewStates, id)
    })
  const clearFilters = (): void => {
    onFiltersChange({ projects: [], workspaceStatuses: [], reviewStates: [] })
  }
  const reviewLabel = (id: DashboardReviewFilter): string =>
    t('dashboardPopout.filters.reviewChip', 'Review: {{state}}', {
      state: reviewStateLabel(id)
    })

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-5 py-2.5">
        <div className="relative min-w-0 flex-1 [&_input]:h-8 [&_input]:rounded-full [&_input]:border-border [&_input]:bg-secondary/60 [&_input]:text-xs [&_input]:shadow-none [&_input:focus-visible]:bg-secondary">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t(
              'dashboardPopout.search.placeholder',
              'Search worktree, project, or agent…'
            )}
            aria-label={t('dashboardPopout.search.label', 'Search agents')}
            density="compact"
            inset="leadingIcon"
            adornment="trailing"
          />
          {query ? (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label={t('dashboardPopout.search.clear', 'Clear search')}
              className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          ) : (
            <ShortcutKeyCombo
              keys={[isMac ? '⌘' : 'Ctrl', 'K']}
              size="compact"
              className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2"
            />
          )}
        </div>
        {!filterControl && (query || activeCount > 0) ? (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {t('dashboardPopout.search.results', '{{shown}} of {{total}} shown', {
              shown: filteredCount,
              total: cards.length
            })}
          </span>
        ) : null}
        {filterControl ?? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
                  activeCount > 0
                    ? 'border-border bg-accent text-foreground shadow-xs'
                    : 'border-border bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground'
                )}
              >
                <Filter className="size-3.5" />
                {t('dashboardPopout.filters.label', 'Filter')}
                {activeCount > 0 ? (
                  <span className="rounded-full bg-secondary px-1.5 py-px font-mono text-3xs leading-none font-semibold text-foreground tabular-nums">
                    {activeCount}
                  </span>
                ) : null}
                <ChevronDown className="size-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64" sideOffset={6}>
              <DropdownMenuLabel>
                {t('dashboardPopout.filters.project', 'Project')}
              </DropdownMenuLabel>
              {projects.map((option) => (
                <DropdownMenuCheckboxItem
                  key={option.id}
                  checked={filters.projects.includes(option.id)}
                  onCheckedChange={() => toggleProject(option.id)}
                  onSelect={(event) => event.preventDefault()}
                >
                  <span className="truncate">{option.label}</span>
                  <FilterOptionCount count={option.count} />
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>
                {t('dashboardPopout.filters.workspaceStatus', 'Workspace status')}
              </DropdownMenuLabel>
              {statuses.map((option) => {
                const meta = getWorkspaceStatusVisualMeta(
                  {
                    id: option.id,
                    label: option.label,
                    color: option.color
                  },
                  t
                )
                return (
                  <DropdownMenuCheckboxItem
                    key={option.id}
                    checked={filters.workspaceStatuses.includes(option.id)}
                    onCheckedChange={() => toggleStatus(option.id)}
                    onSelect={(event) => event.preventDefault()}
                  >
                    <span className={cn('size-2 rounded-full', meta.swatch)} />
                    <span className="truncate">{option.label}</span>
                    <FilterOptionCount count={option.count} />
                  </DropdownMenuCheckboxItem>
                )
              })}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>
                {t('dashboardPopout.filters.reviewStatus', 'PR / MR status')}
              </DropdownMenuLabel>
              {REVIEW_OPTIONS.map((option) => (
                <DropdownMenuCheckboxItem
                  key={option}
                  checked={filters.reviewStates.includes(option)}
                  onCheckedChange={() => toggleReview(option)}
                  onSelect={(event) => event.preventDefault()}
                >
                  <span>{reviewStateLabel(option, t)}</span>
                  <FilterOptionCount count={reviewCounts.get(option) ?? 0} />
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={activeCount === 0} onSelect={clearFilters}>
                <X className="size-3.5" />
                {t('dashboardPopout.filters.clearAll', 'Clear all filters')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {!filterControl && activeCount > 0 ? (
        <AgentDashboardFilterChips
          filters={filters}
          projects={projects}
          statuses={statuses}
          reviewLabel={reviewLabel}
          onProjectToggle={toggleProject}
          onStatusToggle={toggleStatus}
          onReviewToggle={toggleReview}
          onClear={clearFilters}
        />
      ) : null}
    </>
  )
}
