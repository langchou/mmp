import { Fragment, type ReactElement, type ReactNode } from 'react'
import { RefreshCw, SlidersHorizontal } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../ui/dropdown-menu'
import { Switch } from '../ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'

type UsageFilterRadioGroupProps<Value extends string> = {
  label: ReactNode
  value: Value
  options: readonly { value: Value; label: ReactNode }[]
  onValueChange: (value: Value) => void | Promise<void>
}

export function UsageFilterRadioGroup<Value extends string>({
  label,
  value,
  options,
  onValueChange
}: UsageFilterRadioGroupProps<Value>): React.JSX.Element {
  return (
    <>
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={value}
        onValueChange={(nextValue) => void onValueChange(nextValue as Value)}
      >
        {options.map((option) => (
          <DropdownMenuRadioItem key={option.value} value={option.value}>
            {option.label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </>
  )
}

type UsageTrackingPaneShellProps = {
  title: ReactNode
  failure?: string | null
  stateKnown?: boolean
  retry?: { label: string; onRefresh: () => void | Promise<void> }
  enableLabel: string
  onEnabledChange: (enabled: boolean) => void
} & (
  | {
      enabled: false
      disabledDescription: ReactNode
    }
  | {
      enabled: true
      status: ReactNode
      isRefreshing: boolean
      hasData: boolean
      optionsLabel: string
      filtersLabel: ReactNode
      refreshAriaLabel: string
      refreshLabel: ReactNode
      filterSections: readonly ReactElement[]
      selectionSummary: ReactNode
      emptyMessage: ReactNode
      onRefresh: () => void | Promise<void>
      headerAction?: ReactNode
      children: ReactNode
    }
)

export function UsageTrackingPaneShell(props: UsageTrackingPaneShellProps): React.JSX.Element {
  if (!props.enabled) {
    return (
      <div className="mmp-bento-card w-full rounded-2xl border border-border bg-card p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <h3 className="text-base font-semibold tracking-tight text-foreground">
              {props.title}
            </h3>
            <p className="text-sm text-muted-foreground">{props.disabledDescription}</p>
            {props.failure ? (
              <p role="alert" className="text-xs text-destructive">
                {props.failure}
              </p>
            ) : null}
            {props.failure && props.retry ? (
              <Button variant="outline" size="sm" onClick={() => void props.retry?.onRefresh()}>
                {props.retry.label}
              </Button>
            ) : null}
          </div>
          <Switch
            checked={false}
            disabled={props.stateKnown === false}
            aria-label={props.enableLabel}
            onCheckedChange={props.onEnabledChange}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="@container w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded-full border border-border/70 bg-secondary/60 px-2.5 py-0.5 font-medium text-foreground/90">
              {props.selectionSummary}
            </span>
            <span className="truncate">{props.status}</span>
          </div>
          {props.failure ? (
            <p role="alert" className="text-xs text-destructive">
              {props.failure}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {props.headerAction}
          <DropdownMenu>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={props.optionsLabel}
                      className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-secondary/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <SlidersHorizontal className="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  {props.filtersLabel}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <DropdownMenuContent align="end" className="w-60">
              {props.filterSections.map((section, index) => (
                <Fragment key={section.key}>
                  {index > 0 ? <DropdownMenuSeparator /> : null}
                  {section}
                </Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => void props.onRefresh()}
                  disabled={props.isRefreshing}
                  aria-label={props.refreshAriaLabel}
                  className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-secondary/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45"
                >
                  <RefreshCw className={cn('size-3.5', props.isRefreshing && 'animate-spin')} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                {props.refreshLabel}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <Switch checked aria-label={props.enableLabel} onCheckedChange={props.onEnabledChange} />
        </div>
      </div>

      {!props.hasData ? (
        <div className="mmp-bento-card rounded-2xl border border-border bg-card px-5 py-8 text-center text-sm text-muted-foreground">
          {props.emptyMessage}
        </div>
      ) : (
        <div className="space-y-6">{props.children}</div>
      )}
    </div>
  )
}
