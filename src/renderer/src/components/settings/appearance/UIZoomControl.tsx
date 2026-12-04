import { useEffect, useState, useCallback } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { applyUIZoom } from '@/app-shell/chrome/ui-zoom'
import {
  UI_ZOOM_STEP as ZOOM_STEP,
  UI_ZOOM_MIN as ZOOM_MIN,
  UI_ZOOM_MAX as ZOOM_MAX,
  zoomLevelToPercent
} from '../../../../../shared/app-lifecycle/windows/ui-zoom-level'
import { useTranslate } from '@/i18n/use-translate'

export function UIZoomControl(): React.JSX.Element {
  const t = useTranslate()
  const [zoomLevel, setZoomLevel] = useState(() => window.api.ui.getZoomLevel())

  useEffect(() => {
    return window.api.ui.onTerminalZoom(() => {
      setZoomLevel(window.api.ui.getZoomLevel())
    })
  }, [])

  const applyZoom = useCallback((level: number) => {
    const clamped = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, level))
    applyUIZoom(clamped)
    setZoomLevel(clamped)
    window.api.ui.set({ uiZoomLevel: clamped })
  }, [])

  const percent = zoomLevelToPercent(zoomLevel)

  return (
    <div className="flex items-center gap-2">
      <div className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/65 p-1">
        <button
          type="button"
          onClick={() => applyZoom(zoomLevel - ZOOM_STEP)}
          disabled={zoomLevel <= ZOOM_MIN}
          aria-label={t('settings.appearance.uiZoom.zoomOut', 'Zoom out')}
          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
        >
          <Minus className="size-3.5" />
        </button>
        <span className="w-13 text-center text-xs font-medium tabular-nums text-foreground">
          {percent}%
        </span>
        <button
          type="button"
          onClick={() => applyZoom(zoomLevel + ZOOM_STEP)}
          disabled={zoomLevel >= ZOOM_MAX}
          aria-label={t('settings.appearance.uiZoom.zoomIn', 'Zoom in')}
          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
        >
          <Plus className="size-3.5" />
        </button>
      </div>
      <button
        type="button"
        onClick={() => applyZoom(0)}
        disabled={zoomLevel === 0}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/75 px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
      >
        <RotateCcw className="size-3 text-muted-foreground" />
        <span>{t('auto.components.settings.UIZoomControl.c2c64b24d0', 'Reset')}</span>
      </button>
    </div>
  )
}
