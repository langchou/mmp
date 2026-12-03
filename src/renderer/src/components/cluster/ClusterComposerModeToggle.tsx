import React from 'react'

type ClusterComposerModeToggleProps = {
  mode: 'cluster' | 'classic'
  onModeChange: (mode: 'cluster' | 'classic') => void
}

export function ClusterComposerModeToggle({
  mode,
  onModeChange
}: ClusterComposerModeToggleProps): React.JSX.Element {
  return (
    <div className="inline-flex rounded-md border border-border bg-muted/50 p-0.5 text-[11px]">
      <button
        type="button"
        onClick={() => onModeChange('cluster')}
        className={
          mode === 'cluster'
            ? 'rounded bg-background px-2 py-0.5 font-medium text-foreground shadow-xs'
            : 'rounded px-2 py-0.5 text-muted-foreground hover:text-foreground'
        }
      >
        集群自动调度
      </button>
      <button
        type="button"
        onClick={() => onModeChange('classic')}
        className={
          mode === 'classic'
            ? 'rounded bg-background px-2 py-0.5 font-medium text-foreground shadow-xs'
            : 'rounded px-2 py-0.5 text-muted-foreground hover:text-foreground'
        }
      >
        经典创建
      </button>
    </div>
  )
}
