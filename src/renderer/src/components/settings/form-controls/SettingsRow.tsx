import type React from 'react'
import { Label } from '../../ui/label'
import { cn } from '@/lib/class-names'

export type SettingsRowProps = {
  label: React.ReactNode
  description?: React.ReactNode
  control: React.ReactNode
  className?: string
  labelId?: string
  htmlFor?: string
  labelAccessory?: React.ReactNode
  alignTop?: boolean
  id?: string
}

export function SettingsRow({
  label,
  description,
  control,
  className,
  labelId,
  htmlFor,
  labelAccessory,
  alignTop,
  id
}: SettingsRowProps): React.JSX.Element {
  const labelElement = (
    <Label id={labelId} htmlFor={htmlFor} className="select-text">
      {label}
    </Label>
  )
  return (
    <div
      id={id}
      data-settings-row=""
      className={cn(
        // A narrow host (a bot's right panel) puts the control under the label.
        'flex flex-wrap gap-x-4 gap-y-2',
        description ? 'py-3.5' : 'py-3',
        alignTop ? 'items-start' : 'items-center justify-between',
        className
      )}
    >
      <div className={cn('min-w-0 grow basis-32', description ? 'space-y-1' : 'space-y-0.5')}>
        {labelAccessory ? (
          <div className="flex items-center gap-1.5">
            {labelElement}
            {labelAccessory}
          </div>
        ) : (
          labelElement
        )}
        {description ? (
          <p className="select-text text-xs leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="max-w-full shrink-0">{control}</div>
    </div>
  )
}
