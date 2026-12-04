import React from 'react'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { getStatusBarUsageSections } from '../composition/status-bar-usage-sections'

export function usageChipShowsPercentage(
  p: ProviderRateLimits | null,
  mode: StatusBarUsageMode,
  t?: Translate
): boolean {
  return getStatusBarUsageSections(p, mode, t).length > 0
}

export function UsageUnitLabel({
  display
}: {
  display: UsagePercentageDisplay
  /** Compact bar: shares the emerald vitality ring + label without legacy pipe separators. */
  compact?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const label =
    display === 'used'
      ? t('auto.components.status.bar.usageUnitLabel.used', 'Used')
      : t('auto.components.status.bar.usageUnitLabel.remaining', 'Remaining')
  return (
    <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-muted-foreground">
      <span
        aria-hidden="true"
        className="size-2.5 shrink-0 rounded-full border-2 border-status-success bg-status-success/15"
      />
      <span>{label}</span>
    </span>
  )
}
