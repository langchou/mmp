import React, { useCallback } from 'react'
import { Box, Copy, ExternalLink, Info, Plug, Server, Trash2 } from 'lucide-react'
import { getPortOpenBrowserTooltipLabel } from '@/lib/workspace-ports/workspace-port-browser-open'
import { addressForPort } from '@/lib/workspace-ports/workspace-port-urls'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import type { WorkspacePort } from '../../../../../shared/workspace/ports/workspace-ports'
import { useTranslate } from '@/i18n/use-translate'

export function LocalPortRow({
  port,
  onStop,
  onShowDetails,
  onOpenInBrowser,
  onForward
}: {
  port: WorkspacePort
  onStop: (port: WorkspacePort) => void
  onShowDetails: (port: WorkspacePort) => void
  /** Absent when this client has no route to the port's host. */
  onOpenInBrowser?: (port: WorkspacePort, event?: React.MouseEvent<HTMLButtonElement>) => void
  /** Present only when this client can forward the port over SSH and it isn't forwarded yet. */
  onForward?: (port: WorkspacePort) => void
}): React.JSX.Element {
  const t = useTranslate()
  const handleCopy = useCallback(() => {
    void window.api.ui.writeClipboardText(addressForPort(port))
  }, [port])

  const handleOpenBrowser = useCallback(
    (event?: React.MouseEvent<HTMLButtonElement>) => {
      void onOpenInBrowser?.(port, event)
    },
    [onOpenInBrowser, port]
  )

  const handleCopyButtonClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      handleCopy()
      if (event.detail > 0) {
        event.currentTarget.blur()
      }
    },
    [handleCopy]
  )

  const handleOpenBrowserButtonClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      // Keyboard clicks have detail=0; only pointer clicks carry the system-browser modifier intent.
      handleOpenBrowser(event.detail > 0 ? event : undefined)
      if (event.detail > 0) {
        event.currentTarget.blur()
      }
    },
    [handleOpenBrowser]
  )

  const handleForwardButtonClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      onForward?.(port)
      if (event.detail > 0) {
        event.currentTarget.blur()
      }
    },
    [onForward, port]
  )

  const handleStopButtonClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      onStop(port)
      if (event.detail > 0) {
        event.currentTarget.blur()
      }
    },
    [onStop, port]
  )

  const processLabel =
    port.processName ??
    (port.pid
      ? `PID ${port.pid}`
      : t('auto.components.right.sidebar.PortsPanel.unknownProcess', 'Unknown process'))
  const address = addressForPort(port)
  const ownerLabel =
    port.kind === 'workspace'
      ? port.owner.displayName
      : port.kind === 'container'
        ? t(
            'auto.components.right.sidebar.PortsPanel.containerOrForwardedService',
            'Container or forwarded service'
          )
        : t('auto.components.right.sidebar.PortsPanel.unassigned', 'Unassigned')
  const openBrowserLabel = t(
    'auto.components.right.sidebar.PortsPanel.b22b128b2a',
    'Open in Browser'
  )
  const forwardLabel = t('auto.components.right.sidebar.PortsPanel.c9d106547a', 'Forward')
  const confidenceLabel =
    port.kind === 'workspace' ? (port.owner.confidence === 'cwd' ? 'cwd' : 'command') : null
  const canStopProcess =
    port.kind === 'workspace' && Boolean(port.pid) && port.processName !== 'Electron'

  return (
    <ContextMenu>
      <div className="group mb-1.5 flex items-center gap-2 rounded-xl border border-border/70 bg-card/75 px-2.5 py-2 transition-colors hover:border-border hover:bg-card">
        <ContextMenuTrigger asChild>
          <div
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            tabIndex={0}
            aria-label={t(
              'auto.components.right.sidebar.PortsPanel.5be4f7f727',
              'Port {{value0}} menu',
              { value0: port.port }
            )}
          >
            <div className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-secondary/70 text-muted-foreground">
              {port.kind === 'container' ? <Box size={12} /> : <Server size={12} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                  :{port.port}
                </span>
                <span className="truncate text-xs text-muted-foreground">{processLabel}</span>
              </div>
              <div className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
                <span className="truncate font-mono">{address}</span>
              </div>
              <div className="flex min-w-0 items-center gap-1.5 text-3xs text-muted-foreground/70">
                <span className="truncate">{ownerLabel}</span>
                {confidenceLabel && (
                  <span className="shrink-0 text-muted-foreground/70">{confidenceLabel}</span>
                )}
              </div>
            </div>
          </div>
        </ContextMenuTrigger>
        <TooltipProvider>
          <div className="flex items-center gap-0.5 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 can-hover:opacity-0">
            {onOpenInBrowser && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost-muted"
                    size="icon-xs-round"
                    onClick={handleOpenBrowserButtonClick}
                    aria-label={openBrowserLabel}
                  >
                    <ExternalLink size={13} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={4}>
                  {getPortOpenBrowserTooltipLabel(openBrowserLabel)}
                </TooltipContent>
              </Tooltip>
            )}
            {onForward && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost-muted"
                    size="icon-xs-round"
                    onClick={handleForwardButtonClick}
                    aria-label={forwardLabel}
                  >
                    <Plug size={13} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={4}>
                  {forwardLabel}
                </TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="icon-xs-round"
                  onClick={handleCopyButtonClick}
                  aria-label={t(
                    'auto.components.right.sidebar.PortsPanel.fe2730d050',
                    'Copy {{value0}}',
                    { value0: address }
                  )}
                >
                  <Copy size={13} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {t('auto.components.right.sidebar.PortsPanel.1004af16ab', 'Copy {{value0}}', {
                  value0: address
                })}
              </TooltipContent>
            </Tooltip>
            {canStopProcess && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost-muted-destructive"
                    size="icon-xs-round"
                    onClick={handleStopButtonClick}
                    aria-label={t(
                      'auto.components.right.sidebar.PortsPanel.f9528da632',
                      'Stop Process'
                    )}
                  >
                    <Trash2 size={13} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={4}>
                  {t('auto.components.right.sidebar.PortsPanel.f9528da632', 'Stop Process')}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </TooltipProvider>
      </div>
      <ContextMenuContent>
        <ContextMenuLabel>{`:${port.port}`}</ContextMenuLabel>
        {onOpenInBrowser && (
          <ContextMenuItem onSelect={() => handleOpenBrowser()}>
            <ExternalLink size={13} />
            {openBrowserLabel}
          </ContextMenuItem>
        )}
        {onForward && (
          <ContextMenuItem onSelect={() => onForward(port)}>
            <Plug size={13} />
            {forwardLabel}
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={handleCopy}>
          <Copy size={13} />
          {t('auto.components.right.sidebar.PortsPanel.792baeb7ed', 'Copy Address')}
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            void window.api.ui.writeClipboardText(JSON.stringify(port, null, 2))
          }}
        >
          <Copy size={13} />
          {t('auto.components.right.sidebar.PortsPanel.bdac206faf', 'Copy Details')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onShowDetails(port)}>
          <Info size={13} />
          {t('auto.components.right.sidebar.PortsPanel.a223459512', 'Show Details')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          disabled={!canStopProcess}
          onSelect={() => onStop(port)}
        >
          <Trash2 size={13} />
          {t('auto.components.right.sidebar.PortsPanel.f9528da632', 'Stop Process')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
