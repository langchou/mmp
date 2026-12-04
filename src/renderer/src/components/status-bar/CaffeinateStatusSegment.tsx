import { useEffect, useState } from 'react'
import { Coffee } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useOrcaTeamFeatureBlocked } from '@/lib/orca-team-policy'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '../../../../shared/orca-profiles/orca-cloud-team-policy'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  getAgentAwakeModeLabel,
  getAgentAwakeTitle
} from '../settings/agents/behavior/agent-awake-copy'
import {
  computerAwakeSettingsForMode,
  normalizeComputerAwakeMode,
  type ComputerAwakeMode,
  type ComputerAwakeStatus
} from '../../../../shared/app-lifecycle/computer-awake-mode'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from './composition/status-bar-context-menu-policy'

const INACTIVE_STATUS: ComputerAwakeStatus = {
  mode: 'off',
  active: false
}

function activityLabel(active: boolean, t: Translate = translate): string {
  return active
    ? t('auto.components.status.bar.CaffeinateStatusSegment.active', 'Active')
    : t('auto.components.status.bar.CaffeinateStatusSegment.inactive', 'Inactive')
}

function tooltipLabel(mode: ComputerAwakeMode, active: boolean, t: Translate = translate): string {
  if (mode === 'on') {
    return t(
      'auto.components.status.bar.CaffeinateStatusSegment.tooltipOn',
      'Keep computer awake: On'
    )
  }
  if (mode === 'auto') {
    return active
      ? t(
          'auto.components.status.bar.CaffeinateStatusSegment.tooltipAutoActive',
          'Keep computer awake: Active'
        )
      : t(
          'auto.components.status.bar.CaffeinateStatusSegment.tooltipAutoIdle',
          'Keep computer awake: Idle'
        )
  }
  return t(
    'auto.components.status.bar.CaffeinateStatusSegment.tooltipOff',
    'Keep computer awake: Off'
  )
}

export function CaffeinateStatusSegment(): React.JSX.Element | null {
  const t = useTranslate()
  const blocked = useOrcaTeamFeatureBlocked(ORCA_CLOUD_TEAM_POLICY_FLAGS.keepAwake)
  const settings = useAppStore((state) => state.settings)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const configuredMode = normalizeComputerAwakeMode(
    settings?.computerAwakeMode,
    settings?.keepComputerAwakeWhileAgentsRun
  )
  const [serviceStatus, setServiceStatus] = useState<ComputerAwakeStatus>(INACTIVE_STATUS)

  useEffect(() => {
    let mounted = true
    const unsubscribe = window.api.agentAwake.onChanged((status) => {
      if (mounted) {
        setServiceStatus(status)
      }
    })
    void window.api.agentAwake
      .getStatus()
      .then((status) => {
        if (mounted) {
          setServiceStatus(status)
        }
      })
      .catch(() => {})
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  if (isPairedWebClientWindow() || blocked) {
    return null
  }

  const mode = serviceStatus.mode === configuredMode ? serviceStatus.mode : configuredMode
  const active =
    serviceStatus.mode === configuredMode ? serviceStatus.active : configuredMode === 'on'
  const title = getAgentAwakeTitle(t)
  const statusText = `${getAgentAwakeModeLabel(mode, t)} · ${activityLabel(active, t)}`
  const ariaLabel = t(
    'auto.components.status.bar.CaffeinateStatusSegment.ariaLabel',
    '{{title}}, {{status}}',
    { title, status: statusText }
  )

  const setMode = (nextMode: string): void => {
    void updateSettings(computerAwakeSettingsForMode(normalizeComputerAwakeMode(nextMode)))
  }

  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
              className="inline-flex size-6.5 cursor-pointer items-center justify-center rounded-full border border-border/80 bg-card/90 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              aria-label={ariaLabel}
            >
              {/* Icon only: the mode and whether it is keeping awake are in the tooltip and menu. */}
              <Coffee className={cn('size-3', active && 'text-status-success')} />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          {tooltipLabel(mode, active, t)}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
        side="top"
        align="end"
        sideOffset={8}
        className="w-64"
      >
        <DropdownMenuLabel>
          <span className="flex w-full items-center justify-between gap-3">
            <span>{title}</span>
            <span className="font-normal text-muted-foreground">{statusText}</span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={mode} onValueChange={setMode}>
          <DropdownMenuRadioItem value="on">
            <span className="flex flex-col py-0.5">
              <span>{getAgentAwakeModeLabel('on', t)}</span>
              <span className="text-[11px] font-normal text-muted-foreground">
                {t(
                  'auto.components.status.bar.CaffeinateStatusSegment.onDescription',
                  'Keep this computer awake continuously'
                )}
              </span>
            </span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="auto">
            <span className="flex flex-col py-0.5">
              <span>{getAgentAwakeModeLabel('auto', t)}</span>
              <span className="text-[11px] font-normal text-muted-foreground">
                {t(
                  'auto.components.status.bar.CaffeinateStatusSegment.autoDescription',
                  'Stay awake while an agent is working'
                )}
              </span>
            </span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="off">
            <span className="flex flex-col py-0.5">
              <span>{getAgentAwakeModeLabel('off', t)}</span>
              <span className="text-[11px] font-normal text-muted-foreground">
                {t(
                  'auto.components.status.bar.CaffeinateStatusSegment.offDescription',
                  'Allow normal system sleep behavior'
                )}
              </span>
            </span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
