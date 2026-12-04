import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

type ClusterComposerModeToggleProps = {
  mode: 'cluster' | 'classic'
  onModeChange: (mode: 'cluster' | 'classic') => void
}

export function ClusterComposerModeToggle({
  mode,
  onModeChange
}: ClusterComposerModeToggleProps): React.JSX.Element {
  const t = useTranslate()

  return (
    <div className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/70 p-1 text-2xs">
      <button
        type="button"
        onClick={() => onModeChange('cluster')}
        className={cn(
          'cursor-pointer rounded-full border px-3 py-1 transition-colors',
          mode === 'cluster'
            ? 'border-border bg-accent font-medium text-foreground'
            : 'border-transparent text-muted-foreground hover:text-foreground'
        )}
      >
        {t('mmp.cluster.composer.modeCluster', 'Cluster auto-schedule')}
      </button>
      <button
        type="button"
        onClick={() => onModeChange('classic')}
        className={cn(
          'cursor-pointer rounded-full border px-3 py-1 transition-colors',
          mode === 'classic'
            ? 'border-border bg-accent font-medium text-foreground'
            : 'border-transparent text-muted-foreground hover:text-foreground'
        )}
      >
        {t('mmp.cluster.composer.modeClassic', 'Classic create')}
      </button>
    </div>
  )
}
