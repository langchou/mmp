import { useId } from 'react'
import { ExternalLink, MoreHorizontal } from 'lucide-react'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Switch } from '../../../ui/switch'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '../../../ui/dropdown-menu'
import { SettingsBadge } from '../../form-controls/SettingsFormControls'
import type { AgentSessionSourceHomeControl } from '../../../agent/launch-settings/codex-session-source-home-control'
import { stringifyAgentDefaultEnvDraft } from '../../../agent/launch-settings/agent-default-env-draft'
import {
  AgentPermissionExceptionBadge,
  type AgentRowPermission
} from '../permissions/AgentRowPermissions'
import { agentPermissionChoiceLabel } from '../../../agent/launch-settings/agent-permission-choice-label'
import type { AgentPermissionChoiceRow } from '../../../agent/launch-settings/agent-permission-choice-row'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import type { AgentOpensAs } from '../../../../lib/agent-session/launch/native-chat-provider-choice'
import { useAgentCatalogRowExpansion } from './agent-catalog-row-expansion'
import { AgentOpensAsControl } from '../../../agent/launch-settings/AgentChatChoiceControls'
import { AgentRowDetailsToggle } from './AgentRowDetailsToggle'
import { AgentCatalogRowExpandedPanel } from './AgentCatalogRowExpandedPanel'

const OPENS_AS_PLACEHOLDER: AgentOpensAs = { value: 'chat', cliMissing: false, onChange: () => {} }

export type AgentCatalogRowProps = {
  agentId: TuiAgent
  label: string
  homepageUrl: string
  defaultCmd: string
  defaultArgs: string
  defaultEnv: Record<string, string>
  isDetected: boolean
  isEnabled: boolean
  cmdOverride: string | undefined
  argsOverride: string
  envOverride: Record<string, string>
  onSetEnabled: (enabled: boolean) => void
  onSaveOverride: (value: string) => void | Promise<void>
  onSaveArgs: (value: string) => void | Promise<void>
  onSaveEnv: (value: Record<string, string>) => void | Promise<void>
  sessionSourceHome?: AgentSessionSourceHomeControl
  environmentNames?: readonly string[]
  /** Absent for agents without a configurable permission mode on this host. */
  permission?: AgentRowPermission
  /** On hosts that store the permission apart from Arguments; replaces `permission`. */
  permissionChoice?: AgentPermissionChoiceRow
  /** The text a terminal launch gets, when it differs from the editable Arguments. */
  launchArgs?: string
  environmentEditor?: React.ReactNode
  /** Whether new sessions open as a chat or the CLI; absent where this computer offers no choice. */
  opensAs?: AgentOpensAs
  /** Leaves room for the Chat | CLI choice on rows without it, so columns line up. */
  reserveOpensAsSlot?: boolean
  /** The downloaded chat program's install and sign-in, shown in the row's details. */
  chatRuntime?: React.ReactNode
  /** Update for the user's own CLI, shown while a newer release is out. */
  cliUpdate?: React.ReactNode
  launchChoiceEditor?: (permissionControlRef: React.Ref<HTMLDivElement>) => React.ReactNode
}

export type AgentCatalogRowViewProps = AgentCatalogRowProps & {
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
}

export function AgentCatalogRow({
  agentId,
  label,
  homepageUrl,
  defaultCmd,
  defaultArgs,
  defaultEnv,
  isDetected,
  isEnabled,
  cmdOverride,
  argsOverride,
  envOverride,
  onSetEnabled,
  onSaveOverride,
  onSaveArgs,
  onSaveEnv,
  sessionSourceHome,
  environmentNames,
  environmentEditor,
  launchChoiceEditor,
  permission,
  permissionChoice,
  launchArgs = argsOverride,
  opensAs,
  reserveOpensAsSlot = false,
  chatRuntime,
  cliUpdate,
  expanded: cmdOpen,
  onExpandedChange: setCmdOpen
}: AgentCatalogRowViewProps): React.JSX.Element {
  const t = useTranslate()
  const envSummary = environmentNames?.join(' ') ?? stringifyAgentDefaultEnvDraft(envOverride)
  const { rowRef, panelRef, permissionRef, openPermission, toggleOpen } =
    useAgentCatalogRowExpansion(cmdOpen, setCmdOpen)
  const panelId = useId()

  return (
    <div
      ref={rowRef}
      data-agent-opens-as={opensAs ? '' : undefined}
      className={cn('py-3', !isDetected && !opensAs?.cliMissing && 'opacity-70')}
    >
      <div
        className="-mx-2.5 flex cursor-pointer flex-wrap items-center gap-3 rounded-xl px-2.5 py-1.5 transition-colors hover:bg-secondary/55"
        onClick={(event) => {
          const target = event.target
          if (
            target instanceof Element &&
            event.currentTarget.contains(target) &&
            !target.closest('button, a, input')
          ) {
            toggleOpen()
          }
        }}
      >
        <div
          className={cn(
            'relative flex size-8 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/75',
            !isEnabled && 'opacity-45'
          )}
        >
          <AgentIcon agent={agentId} size={16} />
          {isDetected && isEnabled ? (
            <span
              aria-hidden
              className="mmp-vitality-bar absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-card"
            />
          ) : null}
        </div>
        <div className="min-w-32 flex-1 sm:min-w-48">
          <div className="flex min-w-0 items-center gap-2 [&>*+*]:-my-1 [&>*+*]:min-w-0">
            <button
              type="button"
              onClick={toggleOpen}
              aria-expanded={cmdOpen}
              aria-controls={panelId}
              className={cn(
                'shrink-0 cursor-pointer rounded-sm text-sm leading-none font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
                !isEnabled && 'opacity-45'
              )}
            >
              {label}
            </button>
            {permissionChoice?.source === 'agent' ? (
              <button
                type="button"
                onClick={openPermission}
                className="flex cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <SettingsBadge tone="accent" className="max-w-full">
                  <span className="truncate">
                    {agentPermissionChoiceLabel(permissionChoice.choice, label, t)}
                  </span>
                </SettingsBadge>
              </button>
            ) : null}
            {permission && permission.mode !== permission.expectedMode ? (
              <AgentPermissionExceptionBadge
                label={label}
                permission={permission}
                onSelect={openPermission}
              />
            ) : null}
          </div>
          <div
            className={cn(
              'mt-1 truncate font-mono text-[11px] text-muted-foreground',
              !isEnabled && 'opacity-45'
            )}
          >
            {cmdOverride ? (
              <span>
                <span className="text-muted-foreground/60 line-through">{defaultCmd}</span>
                <span className="ml-1.5 text-foreground/80">{cmdOverride}</span>
              </span>
            ) : (
              defaultCmd
            )}
            {launchArgs ? <span className="ml-1.5 text-foreground/70">{launchArgs}</span> : null}
            {envSummary ? <span className="ml-1.5 text-foreground/60">{envSummary}</span> : null}
          </div>
        </div>

        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-3">
          {opensAs ? (
            <div className={cn(!isEnabled && 'opacity-40')}>
              <AgentOpensAsControl label={label} opensAs={opensAs} disabled={!isEnabled} />
            </div>
          ) : reserveOpensAsSlot ? (
            <div aria-hidden className="invisible max-sm:hidden">
              <AgentOpensAsControl label={label} opensAs={OPENS_AS_PLACEHOLDER} />
            </div>
          ) : null}
          {cliUpdate}
          <Switch
            checked={isEnabled}
            onCheckedChange={onSetEnabled}
            aria-label={t(
              'auto.components.settings.AgentsPane.1c9a9679ec',
              '{{value0}} availability',
              { value0: label }
            )}
          />
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-sm"
                aria-label={t('settings.agents.agentActions', '{{agent}} actions', {
                  agent: label
                })}
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuItem asChild>
                <a
                  href={homepageUrl}
                  target="_blank"
                  onClick={openAppHttpLinkFromAnchor}
                  rel="noopener noreferrer"
                >
                  {isDetected
                    ? t('auto.components.settings.AgentsPane.fe4d630c94', 'Docs')
                    : t('auto.components.settings.AgentsPane.f95b5c79b8', 'Install')}
                  <ExternalLink className="ml-auto size-3" />
                </a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <AgentRowDetailsToggle
            open={cmdOpen}
            panelId={panelId}
            agentLabel={label}
            onToggle={toggleOpen}
          />
        </div>
      </div>
      {cmdOpen ? (
        <AgentCatalogRowExpandedPanel
          panelId={panelId}
          panelRef={panelRef}
          permissionRef={permissionRef}
          agentId={agentId}
          label={label}
          defaultCmd={defaultCmd}
          defaultArgs={defaultArgs}
          defaultEnv={defaultEnv}
          isDetected={isDetected}
          cmdOverride={cmdOverride}
          argsOverride={argsOverride}
          envOverride={envOverride}
          onSaveOverride={onSaveOverride}
          onSaveArgs={onSaveArgs}
          onSaveEnv={onSaveEnv}
          sessionSourceHome={sessionSourceHome}
          environmentEditor={environmentEditor}
          launchChoiceEditor={launchChoiceEditor}
          permission={permission}
          permissionChoice={permissionChoice}
          chatRuntime={chatRuntime}
        />
      ) : null}
    </div>
  )
}
