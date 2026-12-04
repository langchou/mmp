import React from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import type { WorkspacePort } from '../../../../../shared/workspace/ports/workspace-ports'
import { LocalPortRow } from './local-port-row'

export function LocalPortSection({
  id,
  title,
  ports,
  emptyText,
  collapsed,
  onToggle,
  onStopPort,
  onShowDetails,
  onOpenInBrowser,
  onForwardPort,
  isPortForwarded
}: {
  id: string
  title: string
  ports: WorkspacePort[]
  emptyText?: string
  collapsed: boolean
  onToggle: () => void
  onStopPort: (port: WorkspacePort) => void
  onShowDetails: (port: WorkspacePort) => void
  onOpenInBrowser?: (port: WorkspacePort, event?: React.MouseEvent<HTMLButtonElement>) => void
  /** Absent when this client has no SSH forward route to the port's host. */
  onForwardPort?: (port: WorkspacePort) => void
  isPortForwarded?: (port: WorkspacePort) => boolean
}): React.JSX.Element | null {
  if (ports.length === 0 && !emptyText) {
    return null
  }

  return (
    <div className="px-2.5 pt-2">
      <button
        type="button"
        className="sticky top-0 z-10 mb-1.5 flex w-full cursor-pointer items-center gap-1.5 bg-sidebar/95 px-1 py-1 text-left text-muted-foreground transition-colors hover:text-foreground"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-controls={`local-port-section-${id}`}
      >
        <ChevronRight
          size={12}
          className={cn('shrink-0 transition-transform', !collapsed && 'rotate-90')}
        />
        <span className="text-xs font-medium text-muted-foreground">{title}</span>
        {ports.length > 0 && (
          <span className="rounded-full bg-secondary px-1.5 py-0.5 text-3xs leading-none text-foreground tabular-nums">
            {ports.length}
          </span>
        )}
      </button>
      {!collapsed && (
        <div id={`local-port-section-${id}`}>
          {ports.length > 0
            ? ports.map((port) => (
                <LocalPortRow
                  key={port.id}
                  port={port}
                  onStop={onStopPort}
                  onShowDetails={onShowDetails}
                  onOpenInBrowser={onOpenInBrowser}
                  onForward={isPortForwarded?.(port) ? undefined : onForwardPort}
                />
              ))
            : emptyText && <div className="py-1 text-xs text-muted-foreground">{emptyText}</div>}
        </div>
      )}
    </div>
  )
}
