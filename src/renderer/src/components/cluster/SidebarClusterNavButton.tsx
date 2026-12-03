import React from 'react'
import { Server } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { isServerFirstWebClient, useClusterOverview } from '@/web/server-first/cluster-client'
import { SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from '../sidebar/chrome/sidebar-nav-controls'

export function SidebarClusterNavButton(): React.JSX.Element | null {
  const activeView = useAppStore((s) => s.activeView)
  const openClusterPage = useAppStore((s) => s.openClusterPage)
  const webClient = isServerFirstWebClient()
  const { overview } = useClusterOverview({ enabled: webClient, pollIntervalMs: 12_000 })

  if (!webClient) {
    return null
  }

  const active = activeView === 'cluster'
  const nodes = overview?.nodes ?? []
  const onlineCount = nodes.filter((node) => node.status === 'online').length

  return (
    <button
      type="button"
      onClick={openClusterPage}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
        active
          ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
          : 'text-worktree-sidebar-foreground/70 hover:bg-worktree-sidebar-foreground/8'
      )}
    >
      <Server
        className={cn('size-4 shrink-0', !active && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME)}
        strokeWidth={active ? 2.25 : 1.75}
      />
      <span className="flex-1 truncate">集群节点</span>
      {nodes.length > 0 ? (
        <span className="rounded bg-worktree-sidebar-foreground/10 px-1.5 py-0.5 font-mono text-[10px] leading-none text-worktree-sidebar-foreground/75">
          {onlineCount}/{nodes.length}
        </span>
      ) : null}
    </button>
  )
}
