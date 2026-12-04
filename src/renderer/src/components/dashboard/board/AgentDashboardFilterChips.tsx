import { X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { DashboardFilters, DashboardReviewFilter } from './agent-board-filtering'

type FilterLabel = { id: string; label: string }

function ActiveChip({
  label,
  onRemove
}: {
  label: string
  onRemove: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border bg-accent pr-1.5 pl-3 text-xs text-foreground shadow-xs">
      <span className="font-medium">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={t('dashboardPopout.filters.remove', 'Remove {{label}} filter', {
          label
        })}
        className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <X className="size-3" />
      </button>
    </span>
  )
}

export function AgentDashboardFilterChips({
  filters,
  projects,
  statuses,
  reviewLabel,
  onProjectToggle,
  onStatusToggle,
  onReviewToggle,
  onClear
}: {
  filters: DashboardFilters
  projects: FilterLabel[]
  statuses: FilterLabel[]
  reviewLabel: (id: DashboardReviewFilter) => string
  onProjectToggle: (id: string) => void
  onStatusToggle: (id: string) => void
  onReviewToggle: (id: DashboardReviewFilter) => void
  onClear: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/60 px-5 py-2">
      <span className="mr-0.5 text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
        {t('dashboardPopout.filters.active', 'Filters')}
      </span>
      {filters.projects.map((id) => (
        <ActiveChip
          key={`project:${id}`}
          label={projects.find((option) => option.id === id)?.label ?? id}
          onRemove={() => onProjectToggle(id)}
        />
      ))}
      {filters.workspaceStatuses.map((id) => (
        <ActiveChip
          key={`status:${id}`}
          label={statuses.find((option) => option.id === id)?.label ?? id}
          onRemove={() => onStatusToggle(id)}
        />
      ))}
      {filters.reviewStates.map((id) => (
        <ActiveChip
          key={`review:${id}`}
          label={reviewLabel(id)}
          onRemove={() => onReviewToggle(id)}
        />
      ))}
      <button
        type="button"
        onClick={onClear}
        className="inline-flex h-6 cursor-pointer items-center rounded-full border border-border bg-secondary/60 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      >
        {t('dashboardPopout.filters.clear', 'Clear')}
      </button>
    </div>
  )
}
