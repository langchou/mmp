import type { PublicKnownRuntimeEnvironment } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  getRuntimeServerConnectionState,
  type RuntimeHostDetails
} from './runtime-environment-host-details'
import { useTranslate } from '@/i18n/use-translate'

export function RuntimeServersKpiSummary({
  environments,
  detailsByEnvironmentId,
  defaultHostLabel
}: {
  environments: readonly PublicKnownRuntimeEnvironment[]
  detailsByEnvironmentId: Readonly<Record<string, RuntimeHostDetails>>
  defaultHostLabel: string
}): React.JSX.Element {
  const t = useTranslate()

  let connectedCount = 0
  for (const environment of environments) {
    if (getRuntimeServerConnectionState(detailsByEnvironmentId[environment.id]) === 'connected') {
      connectedCount += 1
    }
  }

  return (
    <div className="grid grid-cols-3 gap-6 px-1 pt-1 pb-2">
      <div className="min-w-0 space-y-1">
        <p className="text-xs text-muted-foreground">
          {t('mmp.settings.runtimeServers.kpi.pairedNodes', 'Paired Nodes')}
        </p>
        <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
          {environments.length}
        </p>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span
            aria-hidden
            className={
              connectedCount > 0
                ? 'mmp-vitality-bar size-2 shrink-0 rounded-full'
                : 'size-2 shrink-0 rounded-full bg-muted-foreground/50'
            }
          />
          <span>{t('mmp.settings.runtimeServers.kpi.connected', 'Connected')}</span>
        </p>
        <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
          {connectedCount}
        </p>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="text-xs text-muted-foreground">
          {t('mmp.settings.runtimeServers.kpi.defaultTarget', 'Default Target')}
        </p>
        <p
          className="truncate text-lg font-semibold tracking-tight text-foreground"
          title={defaultHostLabel}
        >
          {defaultHostLabel}
        </p>
      </div>
    </div>
  )
}
