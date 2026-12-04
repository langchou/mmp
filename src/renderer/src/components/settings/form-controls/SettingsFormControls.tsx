// @protected-copy: preserve copy used by security settings.
import type React from 'react'
import { Input } from '../../ui/input'
import { Switch } from '../../ui/switch'
import { normalizeColor } from '@/lib/terminal/appearance/terminal-theme'
import { cn } from '@/lib/class-names'
import { SettingsRow } from './SettingsRow'

export { SettingsRow, type SettingsRowProps } from './SettingsRow'
export { SettingsSegmentedControl } from './SettingsSegmentedControl'
export { NumberField } from './SettingsNumberField'

type SettingsSwitchRowProps = {
  label: React.ReactNode
  description?: React.ReactNode
  checked: boolean
  onChange: () => void
  className?: string
  ariaLabel?: string
  disabled?: boolean
}

export function SettingsSwitchRow({
  label,
  description,
  checked,
  onChange,
  className,
  ariaLabel,
  disabled
}: SettingsSwitchRowProps): React.JSX.Element {
  return (
    <SettingsRow
      label={label}
      description={description}
      className={className}
      control={
        <Switch
          checked={checked}
          onCheckedChange={onChange}
          disabled={disabled}
          aria-label={ariaLabel ?? (typeof label === 'string' ? label : undefined)}
        />
      }
    />
  )
}

type SettingsBadgeProps = {
  tone?: 'neutral' | 'accent' | 'muted'
  children: React.ReactNode
  className?: string
}

export function SettingsBadge({
  tone = 'neutral',
  children,
  className
}: SettingsBadgeProps): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-medium',
        tone === 'accent'
          ? 'border-status-success-border bg-status-success-background text-foreground'
          : tone === 'muted'
            ? 'border-border/60 bg-secondary/55 text-muted-foreground'
            : 'border-border/80 bg-secondary/80 text-foreground',
        className
      )}
    >
      {tone === 'accent' ? (
        <span aria-hidden className="mmp-vitality-bar size-1.5 shrink-0 rounded-full" />
      ) : null}
      {children}
    </span>
  )
}

type SettingsSubsectionHeaderProps = {
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}

export function SettingsSubsectionHeader({
  title,
  description,
  action,
  className
}: SettingsSubsectionHeaderProps): React.JSX.Element {
  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="space-y-1">
        <h3 data-settings-group-heading="" className="text-sm font-semibold tracking-tight">
          {title}
        </h3>
        {description ? (
          <p className="text-xs leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}

type ColorFieldProps = {
  label: string
  description: string
  value: string
  fallback: string
  onChange: (value: string) => void
}

export function ColorField({
  label,
  description,
  value,
  fallback,
  onChange
}: ColorFieldProps): React.JSX.Element {
  const normalized = normalizeColor(value, fallback)

  return (
    <SettingsRow
      label={label}
      description={description}
      control={
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={normalized}
            onChange={(e) => onChange(e.target.value)}
            className="h-8 w-10 cursor-pointer rounded-full border border-border bg-secondary/60 p-1"
          />
          <Input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={fallback}
            className="w-32"
          />
        </div>
      }
    />
  )
}
