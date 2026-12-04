import { ShortcutKeyCombo } from '../../ui/ShortcutKeyCombo'
import type { ShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { useTranslate } from '@/i18n/use-translate'

export type LandingShortcutItem = {
  id: string
  shortcut: ShortcutKeyComboDetails
  action: string
}

export const LANDING_ACTION_BUTTON_CLASS =
  'inline-flex cursor-pointer items-center gap-2 rounded-full border border-border bg-secondary/70 px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent'

export const LANDING_PRIMARY_ACTION_BUTTON_CLASS =
  'inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90'

export function LandingBrand(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="mmp-silver-emblem flex size-16 items-center justify-center rounded-2xl border border-border">
        <MmpBrandMark className="size-9" />
      </div>
      <div className="flex flex-col items-center gap-1.5">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">
          {t('mmp.brand.name', 'MMP')}
        </h1>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3 py-0.5 text-2xs font-medium text-muted-foreground">
          <span
            aria-hidden="true"
            className="size-2 rounded-full border border-status-success bg-status-success"
          />
          <span>{t('mmp.landing.tagline', 'Server-First Multi-Node IDE')}</span>
        </span>
      </div>
    </div>
  )
}

export function LandingShortcutList({
  shortcuts
}: {
  shortcuts: readonly LandingShortcutItem[]
}): React.JSX.Element {
  return (
    <div className="mt-2 w-full max-w-xs space-y-2.5 border-t border-border/60 pt-5">
      {shortcuts.map((shortcut) => (
        <div key={shortcut.id} className="grid grid-cols-[1fr_auto] items-center gap-3">
          <span className="text-xs text-muted-foreground">{shortcut.action}</span>
          <ShortcutKeyCombo keys={shortcut.shortcut.keys} doubleTap={shortcut.shortcut.doubleTap} />
        </div>
      ))}
    </div>
  )
}
