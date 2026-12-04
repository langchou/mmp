import type React from 'react'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import { useTranslate } from '@/i18n/use-translate'
import {
  type AgentSessionSourceHomeControl,
  AgentSessionSourceHomeInput
} from '../../../agent/launch-settings/codex-session-source-home-control'
import { liftAgentPermissionArgs } from '../../../../../../shared/agent-launch/permissions/tui-agent-permission-lift'
import {
  AgentRowPermissionControl,
  type AgentRowPermission
} from '../permissions/AgentRowPermissions'
import {
  AgentCommandOverrideInput,
  AgentDefaultArgsInput,
  AgentDefaultEnvInput
} from '../../../agent/launch-settings/AgentLaunchDefaultsEditor'
import { AgentPermissionMenu } from '../../../agent/launch-settings/AgentPermissionMenu'
import type { AgentPermissionChoiceRow } from '../../../agent/launch-settings/agent-permission-choice-row'

export function AgentCatalogRowExpandedPanel({
  panelId,
  panelRef,
  permissionRef,
  agentId,
  label,
  defaultCmd,
  defaultArgs,
  defaultEnv,
  isDetected,
  cmdOverride,
  argsOverride,
  envOverride,
  onSaveOverride,
  onSaveArgs,
  onSaveEnv,
  sessionSourceHome,
  environmentEditor,
  launchChoiceEditor,
  permission,
  permissionChoice,
  chatRuntime
}: {
  panelId: string
  panelRef: React.Ref<HTMLDivElement>
  permissionRef: React.Ref<HTMLDivElement>
  agentId: TuiAgent
  label: string
  defaultCmd: string
  defaultArgs: string
  defaultEnv: Record<string, string>
  isDetected: boolean
  cmdOverride: string | undefined
  argsOverride: string
  envOverride: Record<string, string>
  onSaveOverride: (value: string) => void | Promise<void>
  onSaveArgs: (value: string) => void | Promise<void>
  onSaveEnv: (value: Record<string, string>) => void | Promise<void>
  sessionSourceHome?: AgentSessionSourceHomeControl
  environmentEditor?: React.ReactNode
  launchChoiceEditor?: (permissionControlRef: React.Ref<HTMLDivElement>) => React.ReactNode
  permission?: AgentRowPermission
  permissionChoice?: AgentPermissionChoiceRow
  chatRuntime?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <div id={panelId} ref={panelRef} className="mt-3 space-y-3 pl-11">
      {chatRuntime}
      {!launchChoiceEditor && permissionChoice ? (
        <div ref={permissionRef}>
          <AgentPermissionMenu agentId={agentId} label={label} permission={permissionChoice} />
        </div>
      ) : null}
      {permission ? (
        <AgentRowPermissionControl
          label={label}
          permission={permission}
          controlRef={permissionRef}
        />
      ) : null}
      {!isDetected && launchChoiceEditor?.(permissionRef)}
      {!isDetected ? (
        <div>
          <AgentCommandOverrideInput
            key={cmdOverride ?? defaultCmd}
            defaultCmd={defaultCmd}
            cmdOverride={cmdOverride}
            onSaveOverride={onSaveOverride}
          />
          <p className="mt-2 text-[11px] text-muted-foreground">
            {t(
              'settings.agents.undetectedCommandHint',
              'If the {{agent}} CLI is installed outside PATH, enter the full path to its executable on this host.',
              { agent: label }
            )}
          </p>
        </div>
      ) : null}
      {isDetected ? (
        <div>
          <AgentCommandOverrideInput
            key={cmdOverride ?? defaultCmd}
            defaultCmd={defaultCmd}
            cmdOverride={cmdOverride}
            onSaveOverride={onSaveOverride}
          />
          <div className="mt-2">
            {launchChoiceEditor?.(permissionRef) ?? (
              <AgentDefaultArgsInput
                key={agentId}
                defaultArgs={defaultArgs}
                argsOverride={argsOverride}
                onSaveArgs={onSaveArgs}
                choiceChips={
                  permissionChoice?.flag && !permissionChoice.argsSetPermission
                    ? [
                        {
                          key: 'permissionMode',
                          label,
                          flag: permissionChoice.flag,
                          onRemove: (text) => {
                            const lifted = liftAgentPermissionArgs(agentId, text)
                            permissionChoice.onSelect('own')
                            return lifted.choice !== null ? lifted.args : text
                          }
                        }
                      ]
                    : undefined
                }
                note={
                  permissionChoice?.argsSetPermission
                    ? t(
                        'settings.agents.permissionArgsTerminalOnly',
                        'These arguments may control {{agent}}’s terminal permissions, so Orca adds no flag. Chats use the Permissions choice above.',
                        { agent: label }
                      )
                    : undefined
                }
              />
            )}
          </div>
          {environmentEditor ?? (
            <div className="mt-2">
              <AgentDefaultEnvInput
                key={agentId}
                defaultEnv={defaultEnv}
                envOverride={envOverride}
                onSaveEnv={onSaveEnv}
              />
            </div>
          )}
          {sessionSourceHome ? (
            <div className="mt-2">
              <AgentSessionSourceHomeInput
                key={`${agentId}:${sessionSourceHome.runtimeLabel}:${sessionSourceHome.value}`}
                runtimeLabel={sessionSourceHome.runtimeLabel}
                value={sessionSourceHome.value}
                onSave={sessionSourceHome.onSave}
              />
            </div>
          ) : null}
          <p className="mt-2 text-[11px] text-muted-foreground">
            {t(
              'auto.components.settings.AgentsPane.f9f127d664',
              'Override the binary path or name, and edit the default launch arguments or environment for this agent.'
            )}
          </p>
        </div>
      ) : null}
    </div>
  )
}
