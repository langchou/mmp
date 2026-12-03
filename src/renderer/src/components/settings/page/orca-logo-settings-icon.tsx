import { createElement } from 'react'
import type { LucideProps } from 'lucide-react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { cn } from '@/lib/class-names'

export function OrcaLogoSettingsIcon({ className }: LucideProps): React.JSX.Element {
  return createElement(MmpBrandMark, {
    className: cn('size-4', className)
  })
}
