import { useEffect, useLayoutEffect, useState } from 'react'
import { useAppStore } from '../../store'
import { useTranslate } from '@/i18n/use-translate'
import { usageHostKey } from '../../store/slices/usage/usage-host'
import type { StatsHostUsageSupport } from '../../store/slices/process-stats/stats'
import { subscribeRuntimeHostContactRegained } from '../../runtime/hosts/connections/runtime-host-contact-regained'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type StatsHost = {
  target: RuntimeClientTarget
  /** Null for this computer. */
  name: string | null
}

/** Points the stats store at `host`, rendering nothing until it does, so no other host's numbers show. */
export function StatsHostScope({
  host,
  children
}: {
  host: StatsHost
  children: (usageSupport: StatsHostUsageSupport, view: number) => React.ReactNode
}): React.JSX.Element | null {
  const key = usageHostKey(host.target)
  const shown = useAppStore((state) => usageHostKey(state.statsHost) === key)
  const usageSupport = useAppStore((state) => state.statsHostUsageSupport)
  const view = useAppStore((state) => state.statsHostEpoch)
  const setStatsHost = useAppStore((state) => state.setStatsHost)
  const renewStatsHostView = useAppStore((state) => state.renewStatsHostView)
  const environmentId = host.target.kind === 'environment' ? host.target.environmentId : null
  const [started, setStarted] = useState(false)

  useEffect(
    () =>
      environmentId
        ? subscribeRuntimeHostContactRegained(environmentId, renewStatsHostView)
        : undefined,
    [environmentId, renewStatsHostView]
  )

  useLayoutEffect(() => {
    if (environmentId === null) {
      setStatsHost({ kind: 'local' })
    } else if (usageHostKey(useAppStore.getState().statsHost) === key) {
      renewStatsHostView()
    } else {
      setStatsHost({ kind: 'environment', environmentId })
    }
    setStarted(true)
  }, [environmentId, key, setStatsHost, renewStatsHostView])
  return shown && started ? <>{children(usageSupport, view)}</> : null
}

export function StatsHostCaption({ name }: { name: string }): React.JSX.Element {
  const t = useTranslate()
  return (
    <p className="px-1 text-xs text-muted-foreground">
      {t(
        'auto.components.stats.StatsHostScope.remoteCaption',
        'Stats and usage recorded on {{value0}}. Enable and Refresh act on {{value0}}.',
        { value0: name }
      )}
    </p>
  )
}

export function StatsHostTooOldNotice({ name }: { name: string }): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mmp-bento-card rounded-2xl border border-border bg-card px-5 py-4">
      <p className="text-sm font-semibold text-foreground">
        {t(
          'auto.components.stats.StatsHostScope.tooOldTitle',
          "{{value0}} can't report usage yet",
          { value0: name }
        )}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {t(
          'auto.components.stats.StatsHostScope.tooOldBody',
          'It runs an older version of Orca. Update Orca on {{value0}} to see its token usage here.',
          { value0: name }
        )}
      </p>
    </div>
  )
}
