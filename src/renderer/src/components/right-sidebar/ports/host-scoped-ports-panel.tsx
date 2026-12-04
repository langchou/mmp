import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Server } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  killWorkspacePortOnExecutionHost,
  scanWorkspacePortsOnExecutionHost,
  type HostScopedPortHost
} from '@/lib/workspace-ports/workspace-port-scan-client'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type {
  WorkspacePort,
  WorkspacePortHostScanResult
} from '../../../../../shared/workspace/ports/workspace-ports'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { LocalPortSection } from './local-port-section'
import { LocalPortDetailsDialog } from './local-port-details-dialog'

const HOST_SCOPED_PORT_SCAN_INTERVAL_MS = 30_000

function hostScopedPortHostKey(host: HostScopedPortHost): string {
  return JSON.stringify([host.route.target, host.executionHostId, host.worktreeId])
}

/** Scan/stop SSH ports through their owner; opening URLs here would reach the client instead of that host. */
export function HostScopedPortsPanel({
  host,
  isVisible
}: {
  /** Must keep its identity while the host is unchanged; each new identity starts a scan. */
  host: HostScopedPortHost
  isVisible: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const hostKey = hostScopedPortHostKey(host)
  // Key scan results so a late response cannot appear under a newly selected host.
  const [scanned, setScanned] = useState<{ key: string; scan: WorkspacePortHostScanResult } | null>(
    null
  )
  const [refreshing, setRefreshing] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [detailsPort, setDetailsPort] = useState<WorkspacePort | null>(null)
  const scan = scanned?.key === hostKey ? scanned.scan : null

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      const next = await scanWorkspacePortsOnExecutionHost(host)
      setScanned({ key: hostKey, scan: next })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setScanned({
        key: hostKey,
        scan: {
          executionHostId: host.executionHostId,
          platform: 'unknown',
          scannedAt: Date.now(),
          ports: [],
          unavailableReason:
            message ||
            translate(
              'auto.components.right.sidebar.PortsPanel.740aca88ab',
              'Workspace port scan failed.'
            )
        }
      })
    } finally {
      setRefreshing(false)
    }
  }, [host, hostKey])

  useEffect(() => {
    if (!isVisible) {
      return
    }
    return installWindowVisibilityInterval({
      run: () => void refresh(),
      slowWhileUnfocused: true,
      intervalMs: HOST_SCOPED_PORT_SCAN_INTERVAL_MS
    })
  }, [isVisible, refresh])

  const handleStopPort = useCallback(
    async (port: WorkspacePort) => {
      if (!scan || !port.pid) {
        return
      }
      const result = await killWorkspacePortOnExecutionHost(host, {
        scannedHostId: scan.executionHostId,
        pid: port.pid,
        port: port.port
      }).catch((error: unknown) => ({
        ok: false as const,
        reason: error instanceof Error ? error.message : String(error)
      }))
      if (!result.ok) {
        toast.error(result.reason)
        return
      }
      toast.success(
        translate(
          'auto.components.right.sidebar.PortsPanel.97b562d21d',
          'Stopped process on :{{value0}}',
          { value0: port.port }
        )
      )
      void refresh()
    },
    [host, refresh, scan]
  )

  const ports = useMemo(() => scan?.ports ?? [], [scan])
  const parsedHost = parseExecutionHostId(host.executionHostId)
  const hostLabel = parsedHost?.kind === 'ssh' ? parsedHost.targetId : host.executionHostId

  return (
    <div className="scrollbar-sleek flex h-full flex-col overflow-y-auto">
      <div className="flex items-center justify-between px-3 pt-2 pb-1">
        <span className="text-xs font-medium text-muted-foreground">
          {t('auto.components.right.sidebar.PortsPanel.6bc058dbe1', 'Ports')}
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-xs-round"
              onClick={() => void refresh()}
              disabled={refreshing}
              aria-label={t('auto.components.right.sidebar.PortsPanel.7822e3edc6', 'Refresh Ports')}
            >
              <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {t('auto.components.right.sidebar.PortsPanel.7822e3edc6', 'Refresh Ports')}
          </TooltipContent>
        </Tooltip>
      </div>

      {scan?.unavailableReason ? (
        <div className="mx-2.5 my-2 rounded-xl border border-border/70 bg-card/65 px-3 py-2 text-xs text-muted-foreground">
          {t(
            'auto.components.right.sidebar.PortsPanel.f59c783b7a',
            'Port scan unavailable on {{value0}}: {{value1}}',
            { value0: hostLabel, value1: scan.unavailableReason }
          )}
        </div>
      ) : scan && ports.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-4">
          <div className="mmp-bento-card flex w-full max-w-68 flex-col items-center px-5 py-7 text-center text-muted-foreground">
            <span className="mb-2.5 flex size-9 items-center justify-center rounded-full border border-border bg-secondary/70">
              <Server size={16} />
            </span>
            <p className="text-xs">
              {t('auto.components.right.sidebar.PortsPanel.38b16cfbef', 'No ports detected')}
            </p>
          </div>
        </div>
      ) : (
        <LocalPortSection
          id="detected"
          title={t('auto.components.right.sidebar.PortsPanel.36b1b2984a', 'Detected')}
          ports={ports}
          emptyText={
            scan
              ? undefined
              : t('auto.components.right.sidebar.PortsPanel.0d63d94db3', 'Scanning...')
          }
          collapsed={collapsed}
          onToggle={() => setCollapsed((value) => !value)}
          onStopPort={(port) => void handleStopPort(port)}
          onShowDetails={setDetailsPort}
        />
      )}

      <LocalPortDetailsDialog port={detailsPort} onClose={() => setDetailsPort(null)} />
    </div>
  )
}
