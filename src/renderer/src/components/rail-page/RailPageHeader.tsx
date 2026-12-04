import React from 'react'
import { ChevronLeft, LoaderCircle, MoreHorizontal, RefreshCw } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { selectAppRailVisible } from '@/components/app-rail/app-rail-layout'
import { RAIL_PAGE_GUTTER_X } from './RailPage'

/** Hidden when the page is narrow; the control keeps its accessible name through `aria-label`. */
export const RAIL_PAGE_HIDE_NARROW = '@max-[40rem]/rail-page:hidden'

type HeadingProps = React.HTMLAttributes<HTMLHeadingElement> & Record<`data-${string}`, string>

const ICON_PILL_CLASS =
  'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50'

/** The 52px band every rail page starts with. `children` replaces its content (Skills' selection header). */
export function RailPageBand({
  children,
  className,
  ...props
}: {
  children: React.ReactNode
  className?: string
} & Omit<React.HTMLAttributes<HTMLElement>, 'className' | 'children'>): React.JSX.Element {
  return (
    <header
      data-rail-page-header=""
      className={cn(
        'flex h-13 shrink-0 items-center gap-3 border-b border-border/70',
        RAIL_PAGE_GUTTER_X,
        className
      )}
      {...props}
    >
      {children}
    </header>
  )
}

export function RailPageBackButton({
  label,
  text,
  tooltip,
  onClick,
  ...props
}: {
  label: string
  text?: React.ReactNode
  tooltip?: string
  onClick: () => void
} & Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onClick' | 'aria-label' | 'children'
>): React.JSX.Element {
  const t = useTranslate()
  const button = (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-border bg-secondary/80 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      {...props}
    >
      <ChevronLeft className="size-3.5 text-muted-foreground" aria-hidden="true" />
      <span className={RAIL_PAGE_HIDE_NARROW}>
        {text ?? t('auto.components.settings.PluginDetailPage.backToPlugin', 'Back')}
      </span>
    </button>
  )
  if (!tooltip) {
    return button
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

export function RailPageHeader({
  title,
  icon,
  headingProps,
  count,
  badge,
  close,
  back,
  scope,
  meta,
  metaTitle,
  actions,
  className
}: {
  title: React.ReactNode
  icon?: React.ReactNode
  headingProps?: HeadingProps
  /** A true total only (D1 R6); null hides the badge. */
  count?: number | null
  /** Optional non-interactive tag after the count (e.g. Alpha). */
  badge?: React.ReactNode
  /** Shown only with the rail off: rail-on users leave through the rail, Esc or Back (UX-D Q1). */
  close?: { label: string; tooltip: string; onClose: () => void }
  /** Explicit step-back capsule pill for subpages. */
  back?: { label: string; text?: React.ReactNode; tooltip?: string; onBack: () => void }
  scope?: React.ReactNode
  /** Muted context text after the scope; hidden when narrow. */
  meta?: React.ReactNode
  metaTitle?: string
  actions?: React.ReactNode
  className?: string
}): React.JSX.Element {
  const railVisible = useAppStore(selectAppRailVisible)
  return (
    <RailPageBand className={className}>
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {back ? (
          <RailPageBackButton
            label={back.label}
            text={back.text}
            tooltip={back.tooltip}
            onClick={back.onBack}
          />
        ) : close && !railVisible ? (
          <RailPageBackButton
            label={close.label}
            tooltip={close.tooltip}
            onClick={close.onClose}
            data-rail-page-close=""
          />
        ) : null}
        {icon ? (
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-secondary/70 text-foreground [&_svg]:size-3.5">
            {icon}
          </span>
        ) : null}
        <h1
          {...headingProps}
          className={cn(
            'min-w-0 truncate text-sm font-semibold tracking-tight text-foreground outline-none',
            headingProps?.className
          )}
        >
          {title}
        </h1>
        {typeof count === 'number' || badge ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {typeof count === 'number' ? <RailPageCount value={count} /> : null}
            {badge}
          </div>
        ) : null}
        {scope ? (
          <div className="flex min-w-0 max-w-max grow shrink-0 basis-[min(calc(var(--spacing)*64),70%)] items-center gap-1.5">
            {scope}
          </div>
        ) : null}
        {meta ? (
          <span
            className={cn(
              'min-w-0 truncate text-xs text-muted-foreground tabular-nums',
              RAIL_PAGE_HIDE_NARROW
            )}
            title={metaTitle}
          >
            {meta}
          </span>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </RailPageBand>
  )
}

export function RailPageCount({ value }: { value: number }): React.JSX.Element {
  return (
    <span
      data-rail-page-count=""
      className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-border bg-secondary/70 px-2 font-mono text-2xs font-medium text-muted-foreground tabular-nums"
    >
      {value}
    </span>
  )
}

/** One-click refresh on every rail page: circular Obsidian icon pill. */
export function RailPageRefreshButton({
  label,
  tooltip,
  busy,
  disabled,
  onRefresh,
  busyCursor = false
}: {
  label: string
  tooltip?: string
  busy: boolean
  disabled?: boolean
  onRefresh: () => void
  busyCursor?: boolean
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onRefresh}
          disabled={disabled ?? busy}
          aria-busy={busy || undefined}
          aria-label={label}
          data-rail-page-refresh=""
          className={cn(
            ICON_PILL_CLASS,
            busyCursor && 'disabled:pointer-events-auto disabled:cursor-wait'
          )}
        >
          {busy ? (
            <LoaderCircle className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {tooltip ?? label}
      </TooltipContent>
    </Tooltip>
  )
}

/** The page's single filled capsule action. Narrow drops the visible label; `aria-label` keeps the full name. */
export const RailPagePrimaryButton = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
    icon: React.ReactNode
    label: string
    'aria-label': string
  }
>(function RailPagePrimaryButton({ icon, label, className, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      data-rail-page-primary=""
      className={cn(
        'inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 @max-[40rem]/rail-page:w-8 @max-[40rem]/rail-page:px-0 [&_svg]:size-3.5 [&_svg]:shrink-0',
        className
      )}
      {...props}
    >
      {icon}
      <span className={RAIL_PAGE_HIDE_NARROW}>{label}</span>
    </button>
  )
})

/** A secondary header action: smoked capsule pill, label hidden when narrow. */
export const RailPageSecondaryButton = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
    icon: React.ReactNode
    label: string
    'aria-label': string
  }
>(function RailPageSecondaryButton({ icon, label, className, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-secondary/60 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 @max-[40rem]/rail-page:w-8 @max-[40rem]/rail-page:px-0 [&_svg]:size-3.5 [&_svg]:shrink-0',
        className
      )}
      {...props}
    >
      {icon}
      <span className={RAIL_PAGE_HIDE_NARROW}>{label}</span>
    </button>
  )
})

/** ⋯ secondary actions in a circular Obsidian icon pill. */
export function RailPageMoreMenu({
  children,
  label
}: {
  children: React.ReactNode
  label?: string
}): React.JSX.Element {
  const t = useTranslate()
  const name = label ?? t('auto.components.skills.SkillsPage.moreActions', 'More actions')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={name} data-rail-page-more="" className={ICON_PILL_CLASS}>
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}
