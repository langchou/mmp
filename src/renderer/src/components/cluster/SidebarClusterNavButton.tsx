import React from 'react'
import { Server } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { isServerFirstWebClient, useClusterOverview } from '@/web/server-first/cluster-client'
import { useMmpServerAuth } from '@/web/server-first/server-bootstrap'
import { SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from '../sidebar/chrome/sidebar-nav-controls'

export function SidebarClusterNavButton(): React.JSX.Element | null {
  const t = useTranslate()
  const activeView = useAppStore((s) => s.activeView)
  const openClusterPage = useAppStore((s) => s.openClusterPage)
  const serverAuth = useMmpServerAuth()
  const webClient = Boolean(serverAuth?.status?.enabled) && isServerFirstWebClient()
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
        'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
        active
          ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
          : 'text-worktree-sidebar-foreground/70 hover:bg-worktree-sidebar-foreground/8'
      )}
    >
      <Server
        className={cn('size-4 shrink-0', !active && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME)}
        strokeWidth={active ? 2.25 : 1.75}
      />
      <span className="flex-1 truncate">{t('mmp.cluster.nav.title', 'Cluster Nodes')}</span>
      {nodes.length > 0 ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-worktree-sidebar-foreground/10 px-2 py-0.5 font-mono text-3xs leading-none text-worktree-sidebar-foreground/80 tabular-nums">
          <span
            aria-hidden="true"
            className={cn(
              'size-1.5 rounded-full',
              onlineCount > 0 ? 'bg-status-success' : 'bg-muted-foreground/60'
            )}
          />
          <span>
            {onlineCount}/{nodes.length}
          </span>
        </span>
      ) : null}
    </button>
  )
}
