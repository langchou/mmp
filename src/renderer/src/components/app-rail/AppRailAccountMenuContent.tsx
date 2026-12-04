import React from 'react'
import { KeyRound, Link2, Loader2, LogIn, LogOut, RefreshCw, Settings } from 'lucide-react'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut
} from '@/components/ui/dropdown-menu'
import {
  MilestonesMenuItem,
  type HelpMenuController,
  type SetupMilestones
} from '@/components/sidebar/chrome/help-menu-controller'
import { refocusTriggerIfFocusLost } from './app-rail-menu-focus'
import type { AppRailAccount, AppRailServerSession } from './AppRailAccountMenu'

export type AppRailAccountMenuContentProps = {
  account: AppRailAccount | null
  serverSession?: AppRailServerSession | null
  help: HelpMenuController
  milestones: SetupMilestones | null
  settingsActive: boolean
  settingsLabel: string
  onOpenSettings: () => void
  onRequestSignOut: () => void
  triggerRef: React.RefObject<HTMLButtonElement | null>
  viewAtOpenRef: React.RefObject<string | null>
}

export function AppRailAccountMenuContent({
  account,
  serverSession = null,
  help,
  milestones,
  settingsActive,
  settingsLabel,
  onOpenSettings,
  onRequestSignOut,
  triggerRef,
  viewAtOpenRef
}: AppRailAccountMenuContentProps): React.JSX.Element {
  const t = useTranslate()
  const canSignIn = useAppStore((s) => s.orcaProfileAuthStatus?.configured === true)
  const reconnect = useAppStore((s) => s.orcaProfileAuthStatus?.state === 'reconnect-required')
  const signingIn = useAppStore((s) => Boolean(s.orcaProfileSignInProgress))
  const settingsShortcut = useOptionalShortcutLabel('app.settings')

  return (
    <DropdownMenuContent
      side="right"
      align="end"
      sideOffset={8}
      className={serverSession ? 'w-60' : 'w-52'}
      onCloseAutoFocus={(event) => {
        if (
          useAppStore.getState().activeView === 'settings' &&
          viewAtOpenRef.current !== 'settings'
        ) {
          event.preventDefault()
        }
        refocusTriggerIfFocusLost(triggerRef.current)
      }}
    >
      {serverSession ? (
        <>
          <div className="flex min-w-0 items-center gap-2.5 px-2 py-1.5">
            <span
              aria-hidden
              className="relative flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-3xs font-semibold text-foreground"
            >
              {serverSession.initial}
              <span className="mmp-vitality-bar absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-popover" />
            </span>
            <div className="min-w-0 flex-1">
              <div
                className="truncate text-xs font-medium text-foreground"
                title={`${serverSession.username} @ ${serverSession.serverName}`}
              >
                {serverSession.username} @ {serverSession.serverName}
              </div>
              <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="mmp-vitality-bar size-1.5 shrink-0 rounded-full"
                />
                <span className="truncate">
                  {serverSession.devAutoAuth
                    ? t('mmp.shell.accountMenu.devAutoAuthBadge', 'Dev Auto-Auth')
                    : t('mmp.shell.accountMenu.serverFirstBadge', 'Server-First Session')}
                </span>
              </div>
            </div>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={serverSession.onRebootstrap}>
            <RefreshCw className="size-3.5" />
            {t('mmp.shell.accountMenu.reconnectRuntime', 'Reconnect Runtime')}
          </DropdownMenuItem>
          {!serverSession.devAutoAuth ? (
            <DropdownMenuItem onSelect={serverSession.onChangePassword}>
              <KeyRound className="size-3.5" />
              {t('mmp.shell.accountMenu.changePassword', 'Change Admin Password')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={serverSession.onManualPairing}>
            <Link2 className="size-3.5" />
            {t('mmp.shell.accountMenu.switchManualPairing', 'Switch to Manual Pairing')}
          </DropdownMenuItem>
        </>
      ) : account ? (
        <div className="flex min-w-0 items-center gap-2.5 px-2 py-1.5">
          <span
            aria-hidden
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-3xs font-semibold text-foreground'
            )}
          >
            {account.initial}
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-foreground" title={account.name}>
              {account.name}
            </div>
            {account.email && account.email !== account.name ? (
              <div className="truncate text-2xs text-muted-foreground" title={account.email}>
                {account.email}
              </div>
            ) : null}
          </div>
        </div>
      ) : canSignIn ? (
        <DropdownMenuItem
          disabled={signingIn}
          onSelect={() => void useAppStore.getState().connectCurrentOrcaProfile()}
        >
          {signingIn ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <LogIn className="size-3.5" />
          )}
          {signingIn
            ? t('auto.components.OrcaSignInProgress.signingIn', 'Signing in…')
            : reconnect
              ? t('auto.components.settings.orcaAccount.signInAgain', 'Sign in again')
              : t('appRail.signIn', 'Sign in')}
        </DropdownMenuItem>
      ) : null}
      {serverSession || account || canSignIn ? <DropdownMenuSeparator /> : null}
      {milestones ? <MilestonesMenuItem milestones={milestones} progress="badge" /> : null}
      <DropdownMenuItem
        onSelect={onOpenSettings}
        aria-current={settingsActive ? 'page' : undefined}
      >
        <Settings className="size-3.5" />
        {settingsLabel}
        {settingsShortcut ? <DropdownMenuShortcut>{settingsShortcut}</DropdownMenuShortcut> : null}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {help.items}
      {serverSession ? (
        !serverSession.devAutoAuth ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={serverSession.onLogout}>
              <LogOut className="size-3.5" />
              {t('mmp.shell.accountMenu.signOut', 'Sign Out')}
            </DropdownMenuItem>
          </>
        ) : null
      ) : account ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onRequestSignOut}>
            <LogOut className="size-3.5" />
            {t('auto.components.settings.orcaAccount.signOut', 'Sign out')}
          </DropdownMenuItem>
        </>
      ) : null}
    </DropdownMenuContent>
  )
}
