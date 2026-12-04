import { useState } from 'react'
import type React from 'react'
import { Input } from '../../ui/input'
import { SettingsDisabledControlTooltip } from './SettingsDisabledControlTooltip'
import { SettingsRow } from './SettingsRow'
import { useTranslate } from '@/i18n/use-translate'

export type NumberFieldProps = {
  label: string
  description?: string
  /** undefined renders the field empty — pair it with `placeholder` and `onClear` for an unset state. */
  value: number | undefined
  defaultValue?: number
  min: number
  max?: number
  step?: number
  integer?: boolean
  onChange: (value: number) => void
  /** When set, emptying the field clears the setting instead of snapping back to the current value. */
  onClear?: () => void
  /** With `onClear`, a typed 0 clears the setting like an empty field (0 means "automatic"). */
  clearOnZero?: boolean
  placeholder?: string
  suffix?: string
  className?: string
  disabled?: boolean
  disabledReason?: string
}

export function NumberField({
  label,
  description,
  value,
  defaultValue,
  min,
  max,
  step = 1,
  integer = false,
  onChange,
  onClear,
  clearOnZero = false,
  placeholder,
  suffix,
  className,
  disabled = false,
  disabledReason
}: NumberFieldProps): React.JSX.Element {
  const t = useTranslate()
  const [draft, setDraft] = useState(Number.isFinite(value) ? String(value) : '')
  const [prevValue, setPrevValue] = useState(value)

  if (value !== prevValue) {
    setPrevValue(value)
    setDraft(Number.isFinite(value) ? String(value) : '')
  }

  const commit = (): void => {
    if (disabled) {
      return
    }
    const revert = (): void => setDraft(Number.isFinite(value) ? String(value) : '')
    const trimmed = draft.trim()
    const next = Number(trimmed)
    if (trimmed === '' || (clearOnZero && next === 0)) {
      if (!onClear) {
        revert()
        return
      }
      setDraft('')
      if (value !== undefined) {
        onClear()
      }
      return
    }
    if (Number.isFinite(next) && (!integer || Number.isSafeInteger(next))) {
      const clamped = max === undefined ? Math.max(min, next) : Math.min(max, Math.max(min, next))
      if (clamped !== value) {
        onChange(clamped)
      }
      setDraft(String(clamped))
    } else {
      revert()
    }
  }

  return (
    <SettingsRow
      className={className}
      label={label}
      description={
        description || defaultValue !== undefined ? (
          <>
            {description}
            {defaultValue !== undefined ? (
              <span className="ml-1 text-muted-foreground/70">
                {t('auto.components.settings.SettingsFormControls.b661b034ec', '· Default:')}{' '}
                {defaultValue}
              </span>
            ) : null}
          </>
        ) : undefined
      }
      control={
        <div className="flex items-center gap-2">
          <SettingsDisabledControlTooltip reason={disabled ? disabledReason : undefined}>
            <Input
              type="number"
              disabled={disabled}
              min={min}
              max={max}
              step={step}
              aria-label={label}
              placeholder={placeholder}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commit()
                }
              }}
              className="w-24"
            />
          </SettingsDisabledControlTooltip>
          {suffix ? <span className="shrink-0 text-xs text-muted-foreground">{suffix}</span> : null}
        </div>
      }
    />
  )
}
