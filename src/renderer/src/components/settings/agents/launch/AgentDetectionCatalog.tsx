import { useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import type { AgentCatalogEntry } from '@/lib/agent-catalog/agent-catalog'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentCatalogRowProps } from './AgentCatalogRow'
import { agentCatalogRowInitiallyExpanded } from './agent-catalog-row-expansion'
import { AgentCatalogRowHost } from './AgentCatalogRowHost'
import type { AgentCatalogRowHost as RowHost } from './agent-catalog-row-placement'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import { SettingsBadge } from '../../form-controls/SettingsFormControls'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { AGENTS_INSTALLED_SECTION_ID } from '../agents-search'

export function AgentDetectionCatalog({
  detectedAgents,
  undetectedAgents,
  detectionPending,
  detectionFailed,
  isRefreshing,
  activeServerEnvironmentId,
  activeServerName,
  onRefresh,
  getRowProps
}: {
  detectedAgents: AgentCatalogEntry[]
  undetectedAgents: AgentCatalogEntry[]
  detectionPending: boolean
  detectionFailed: boolean
  isRefreshing: boolean
  activeServerEnvironmentId: string | null
  activeServerName: string | null
  onRefresh: () => void
  getRowProps: (agent: AgentCatalogEntry, isDetected: boolean) => AgentCatalogRowProps
}): React.JSX.Element {
  const t = useTranslate()
  const installedBody = useRef<HTMLDivElement>(null)
  const availableBody = useRef<HTMLDivElement>(null)
  const [hosts] = useState(() => new Map<TuiAgent, RowHost>())
  const [expandedByAgent, setExpandedByAgent] = useState<Partial<Record<TuiAgent, boolean>>>({})
  const sections = [
    { agents: detectedAgents, installed: true },
    { agents: undetectedAgents, installed: false }
  ]
  const rows = sections.flatMap(({ agents, installed }) =>
    agents.map((agent) => ({ agent, row: getRowProps(agent, installed) }))
  )
  const arriving = rows.filter(({ agent }) => !Object.hasOwn(expandedByAgent, agent.id))
  if (arriving.length > 0) {
    setExpandedByAgent({
      ...expandedByAgent,
      ...Object.fromEntries(
        arriving.map(({ agent, row }) => [agent.id, agentCatalogRowInitiallyExpanded(row)])
      )
    })
  }
  useLayoutEffect(() => {
    for (const { agents, installed } of sections) {
      const parent = (installed ? installedBody : availableBody).current
      if (!parent) {
        continue
      }
      let before: HTMLElement | null = null
      for (const agent of agents.toReversed()) {
        const host = hosts.get(agent.id)
        if (!host) {
          continue
        }
        host.place(parent, before)
        before = host.element
      }
    }
  })

  return (
    <>
      {detectedAgents.length === 0 && !detectionPending && !detectionFailed ? (
        <div className="mmp-bento-card flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          <span>
            {t(
              'auto.components.settings.AgentsPane.noAgentsDetected',
              'No agents detected. If one is installed, the probe may have timed out.'
            )}
          </span>
          <RefreshCapsuleButton isRefreshing={isRefreshing} onRefresh={onRefresh} />
        </div>
      ) : null}

      <section
        data-agent-inventory-state={
          detectionFailed ? 'failed' : detectionPending ? 'pending' : 'ready'
        }
        id={AGENTS_INSTALLED_SECTION_ID}
        tabIndex={-1}
        className="scroll-mt-8 space-y-8 outline-none"
      >
        {sections.map(({ agents, installed }) => (
          <SettingsGroup
            key={installed ? 'installed' : 'available'}
            bodyRef={installed ? installedBody : availableBody}
            className="has-[[data-settings-group-body]:empty]:hidden"
            title={
              installed ? (
                <span className="flex flex-wrap items-center gap-2">
                  {t('auto.components.settings.AgentsPane.02e0143be5', 'Installed')}
                  <SettingsBadge tone="accent">
                    {agents.length}{' '}
                    {t('auto.components.settings.AgentsPane.ed3e110e61', 'detected')}
                  </SettingsBadge>
                  {activeServerName ? (
                    <SettingsBadge tone="muted">
                      {t('auto.components.settings.AgentsPane.03e1a5081a', 'on {{value0}}', {
                        value0: activeServerName
                      })}
                    </SettingsBadge>
                  ) : null}
                </span>
              ) : (
                <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  {t('auto.components.settings.AgentsPane.e8da2af684', 'Available to install')}
                  <SettingsBadge tone="muted">
                    {agents.length} {t('auto.components.settings.AgentsPane.024bd95089', 'agents')}
                  </SettingsBadge>
                </span>
              )
            }
            action={
              installed ? (
                <RefreshCapsuleButton
                  isRefreshing={isRefreshing}
                  onRefresh={onRefresh}
                  title={
                    activeServerEnvironmentId
                      ? t(
                          'auto.components.settings.AgentsPane.25a41a9aad',
                          'Re-detect agents installed on this server'
                        )
                      : t(
                          'auto.components.settings.AgentsPane.13647f9f80',
                          'Re-read your shell PATH and re-detect installed agents'
                        )
                  }
                />
              ) : undefined
            }
          />
        ))}
        {rows.map(({ agent, row }) => (
          <AgentCatalogRowHost
            key={agent.id}
            registry={hosts}
            row={{
              ...row,
              expanded: expandedByAgent[agent.id] ?? false,
              onExpandedChange: (expanded) =>
                setExpandedByAgent((previous) => ({
                  ...previous,
                  [agent.id]: expanded
                }))
            }}
          />
        ))}
      </section>

      {detectionPending && !detectionFailed ? (
        <div className="mmp-bento-card flex items-center justify-center rounded-2xl border border-border bg-card py-6 text-sm text-muted-foreground">
          {t('auto.components.settings.AgentsPane.d83834f5e6', 'Detecting installed agents…')}
        </div>
      ) : null}

      {detectionFailed ? (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            {t(
              'auto.components.settings.AgentsPane.remoteDetectionFailed',
              'Couldn’t detect installed agents. Check the host connection and try again.'
            )}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-3 text-xs font-medium text-destructive transition-colors hover:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw className="size-3" />
            <span>{t('auto.components.settings.AgentsPane.retryDetection', 'Retry')}</span>
          </button>
        </div>
      ) : null}
    </>
  )
}

function RefreshCapsuleButton({
  isRefreshing,
  onRefresh,
  title
}: {
  isRefreshing: boolean
  onRefresh: () => void
  title?: string
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      onClick={onRefresh}
      disabled={isRefreshing}
      title={title}
      className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/80 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
    >
      <RefreshCw className={cn('size-3 text-muted-foreground', isRefreshing && 'animate-spin')} />
      <span>
        {isRefreshing
          ? t('auto.components.settings.AgentsPane.c9b33eb5c0', 'Refreshing…')
          : t('auto.components.settings.AgentsPane.0d9e293a02', 'Refresh')}
      </span>
    </button>
  )
}
