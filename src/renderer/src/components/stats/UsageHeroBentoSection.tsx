import type { ReactNode } from 'react'
import { cn } from '@/lib/class-names'

export type UsageHeroTokenTriplet = {
  label: string
  value: string
}

export type UsageHeroBentoSectionProps = {
  icon: ReactNode
  heading: ReactNode
  subtitle?: ReactNode
  headerTrailing?: ReactNode
  quotaTitle: string
  quotaCountdown?: string | null
  heroPercent: number | null
  heroPrimaryText: string
  heroPrimaryUnit: string
  heroSecondaryText: string
  triplets: readonly [UsageHeroTokenTriplet, UsageHeroTokenTriplet, UsageHeroTokenTriplet]
  accountLabel: string
  accountTitle: string
  accountMiddleLabel: string
  accountMiddleValue: string
  accountBottomLabel: string
  accountBottomValue: string
  emblemIcon: ReactNode
}

export function UsageHeroBentoSection({
  icon,
  heading,
  subtitle,
  headerTrailing,
  quotaTitle,
  quotaCountdown,
  heroPercent,
  heroPrimaryText,
  heroPrimaryUnit,
  heroSecondaryText,
  triplets,
  accountLabel,
  accountTitle,
  accountMiddleLabel,
  accountMiddleValue,
  accountBottomLabel,
  accountBottomValue,
  emblemIcon
}: UsageHeroBentoSectionProps): React.JSX.Element {
  const clampedPercent =
    heroPercent === null ? 0 : Math.min(100, Math.max(heroPercent > 0 ? 3 : 0, heroPercent))

  return (
    <section className="w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-foreground shadow-xs">
            {icon}
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-lg font-semibold tracking-tight text-foreground">
              {heading}
            </h3>
            {subtitle ? <p className="truncate text-xs text-muted-foreground">{subtitle}</p> : null}
          </div>
        </div>
        {headerTrailing ? (
          <div className="flex shrink-0 items-center gap-2">{headerTrailing}</div>
        ) : null}
      </div>

      <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.9fr)] lg:items-stretch lg:gap-8">
        <div className="flex min-w-0 flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-foreground">{quotaTitle}</span>
              {quotaCountdown ? (
                <span className="text-xs tabular-nums text-muted-foreground">{quotaCountdown}</span>
              ) : null}
            </div>

            <div className="mt-2 flex items-baseline justify-between gap-4">
              <div className="flex items-baseline gap-1.5">
                <span className="text-4xl font-semibold tracking-tight tabular-nums text-foreground">
                  {heroPrimaryText}
                </span>
                <span className="text-xs font-medium text-muted-foreground">{heroPrimaryUnit}</span>
              </div>
              <span className="text-xs tabular-nums text-muted-foreground">
                {heroSecondaryText}
              </span>
            </div>

            <div className="mt-3.5 flex items-center gap-1.5">
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    'mmp-vitality-bar h-full rounded-full bg-status-success transition-all duration-300 motion-reduce:transition-none'
                  )}
                  style={{ width: `${clampedPercent}%` }}
                />
              </div>
              {clampedPercent < 99 ? (
                <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-muted" />
              ) : null}
            </div>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-4 pt-1 sm:gap-6 lg:gap-8">
            {triplets.map((triplet) => (
              <div key={triplet.label} className="min-w-0 space-y-1">
                <p className="truncate text-xs text-muted-foreground">{triplet.label}</p>
                <p className="truncate text-xl font-semibold tracking-tight tabular-nums text-foreground">
                  {triplet.value}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="mmp-bento-card flex flex-col justify-between rounded-2xl border border-border bg-card p-5 lg:p-6">
          <div>
            <p className="text-xs text-muted-foreground">{accountLabel}</p>
            <p className="mt-1 truncate text-xl font-semibold tracking-tight text-foreground">
              {accountTitle}
            </p>
          </div>

          <div className="mt-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-muted-foreground">{accountMiddleLabel}</span>
              <span className="font-semibold tabular-nums text-foreground">
                {accountMiddleValue}
              </span>
            </div>

            <div className="flex items-end justify-between gap-3">
              <div
                aria-hidden
                className="mmp-silver-emblem flex h-11 w-[4.5rem] shrink-0 items-center justify-center rounded-lg border border-border/70 shadow-xs"
              >
                {emblemIcon}
              </div>
              <div className="min-w-0 text-right">
                <p className="truncate text-xs text-muted-foreground">{accountBottomLabel}</p>
                <p className="mt-0.5 truncate text-lg font-semibold tracking-tight tabular-nums text-foreground">
                  {accountBottomValue}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
