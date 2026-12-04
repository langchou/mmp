import type { PublicKnownRuntimeEnvironment } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  getRuntimeServerConnectionState,
  type RuntimeHostDetails
} from './runtime-environment-host-details'
import { useIntlLocale } from '@/i18n/use-translate'

export function RuntimeServersKpiSummary({
  environments,
  detailsByEnvironmentId,
  defaultHostLabel
}: {
  environments: readonly PublicKnownRuntimeEnvironment[]
  detailsByEnvironmentId: Readonly<Record<string, RuntimeHostDetails>>
  defaultHostLabel: string
}): React.JSX.Element {
  const intlLocale = useIntlLocale()
  const isZh = intlLocale.toLowerCase().startsWith('zh')

  let connectedCount = 0
  for (const environment of environments) {
    if (getRuntimeServerConnectionState(detailsByEnvironmentId[environment.id]) === 'connected') {
      connectedCount += 1
    }
  }

  return (
    <div className="grid grid-cols-3 gap-6 px-1 pt-1 pb-2">
      <div className="min-w-0 space-y-1">
        <p className="text-xs text-muted-foreground">{isZh ? '已配对节点' : 'Paired Nodes'}</p>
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
          <span>{isZh ? '在线连接' : 'Connected'}</span>
        </p>
        <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
          {connectedCount}
        </p>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="text-xs text-muted-foreground">{isZh ? '默认目标' : 'Default Target'}</p>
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
