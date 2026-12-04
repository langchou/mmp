import React, { useMemo } from 'react'
import { Server } from 'lucide-react'
import { useAppStore } from '@/store/index'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import { useTranslate } from '@/i18n/use-translate'
import { LocalWorkspacePortsPanel } from './local-workspace-ports-panel'
import { SshPortsPanel } from './ssh-ports-panel'
import { HostScopedPortsPanel } from './host-scoped-ports-panel'
import {
  getPortsPanelOwnerKey,
  portsPanelForwardEnvironmentId,
  portsPanelForwardTargetId,
  portsPanelHostForOwnerKey
} from './ports-panel-host'

export default function PortsPanel({ isVisible }: { isVisible: boolean }): React.JSX.Element {
  const t = useTranslate()
  const activeWorktree = useActiveWorktree()
  const workspaceId = activeWorktree?.id ?? null
  const ownerKey = useAppStore((state) => getPortsPanelOwnerKey(state, workspaceId))
  const host = useMemo(() => portsPanelHostForOwnerKey(ownerKey), [ownerKey])
  const sshForwardTargetId = useAppStore((state) =>
    portsPanelForwardTargetId(host, state.runtimeEnvironments)
  )
  const scopedHost = useMemo(
    () =>
      host.kind === 'host-scoped' && workspaceId
        ? { route: host.route, executionHostId: host.executionHostId, worktreeId: workspaceId }
        : null,
    [host, workspaceId]
  )

  if (!workspaceId) {
    return <LocalWorkspacePortsPanel isVisible={isVisible} runtimeTarget={null} />
  }
  if (scopedHost) {
    return <HostScopedPortsPanel host={scopedHost} isVisible={isVisible} />
  }
  switch (host.kind) {
    case 'direct-ssh':
      return <SshPortsPanel key={host.connectionId} activeConnectionId={host.connectionId} />
    case 'endpoint':
      return (
        <LocalWorkspacePortsPanel
          isVisible={isVisible}
          runtimeTarget={host.target}
          sshForwardTargetId={sshForwardTargetId}
          forwardEnvironmentId={portsPanelForwardEnvironmentId(host, sshForwardTargetId)}
        />
      )
    case 'host-scoped':
    case 'unknown':
      return (
        <div className="flex h-full items-center justify-center p-4">
          <div className="mmp-bento-card flex w-full max-w-68 flex-col items-center px-5 py-7 text-center text-muted-foreground">
            <span className="mb-2.5 flex size-9 items-center justify-center rounded-full border border-border bg-secondary/70">
              <Server size={16} />
            </span>
            <p className="text-xs">
              {t('auto.components.right.sidebar.PortsPanel.153d3a8026', 'Workspace host unknown')}
            </p>
          </div>
        </div>
      )
  }
}
