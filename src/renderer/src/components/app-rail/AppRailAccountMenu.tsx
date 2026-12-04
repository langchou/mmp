import React, { useId, useMemo, useRef, useState } from 'react'
import { Settings } from 'lucide-react'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import type { OrcaProfileCloudSummary } from '../../../../shared/orca-profiles/orca-profiles'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SettingsTooltipLabel } from '@/components/sidebar/chrome/SidebarSettingsHelpMenu'
import type {
  HelpMenuController,
  SetupMilestones
} from '@/components/sidebar/chrome/help-menu-controller'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { getTitlebarSidebarToggle } from '@/app-shell/chrome/titlebar-sidebar-toggle-ref'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useMmpServerAuth } from '@/web/server-first/server-bootstrap'
import { APP_RAIL_ICON_SIZE, APP_RAIL_ICON_STROKE_WIDTH, AppRailButton } from './AppRailButton'

const LazyAppRailAccountMenuContent = lazyWithRetry(
  () =>
    import('./AppRailAccountMenuContent').then((module) => ({
      default: module.AppRailAccountMenuContent
    })),
  { reloadKey: 'app-rail-account-menu-content' }
)

const LazyOrcaProfileSignOutConfirmDialog = lazyWithRetry(
  () =>
    import('@/components/orca-profiles/OrcaProfileSignOutConfirmDialog').then((module) => ({
      default: module.OrcaProfileSignOutConfirmDialog
    })),
  { reloadKey: 'orca-profile-sign-out-confirm-dialog' }
)

const LazyServerPasswordDialog = lazyWithRetry(
  () =>
    import('@/web/server-first/ServerPasswordDialog').then((module) => ({
      default: module.ServerPasswordDialog
    })),
  { reloadKey: 'server-password-dialog' }
)

export type AppRailAccount = { name: string; email: string | undefined; initial: string }

export type AppRailServerSession = {
  username: string
  serverName: string
  initial: string
  devAutoAuth: boolean
  onRebootstrap: () => void
  onChangePassword: () => void
  onManualPairing: () => void
  onLogout: () => void
}

/** How the signed-in account reads on the rail: its name (else email, else `fallbackName`) and that name's initial. */
export function appRailAccount(
  cloud: OrcaProfileCloudSummary | undefined,
  fallbackName: string
): AppRailAccount {
  const email = cloud?.email.trim() || undefined
  const name = cloud?.displayName?.trim() || email || fallbackName
  const initial = (Array.from(name)[0] ?? '?').toLocaleUpperCase()
  return { name, email, initial }
}

export function AppRailAccountMenu({
  help,
  milestones,
  settingsActive,
  onOpenSettings,
  tabStop
}: {
  help: HelpMenuController
  milestones: SetupMilestones | null
  settingsActive: boolean
  onOpenSettings: () => void
  tabStop: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const serverAuth = useMmpServerAuth()
  const signedIn = useAppStore((s) => s.orcaProfileAuthStatus?.state === 'connected')
  const cloud = useAppStore((s) => s.orcaProfileAuthStatus?.cloud)
  const fallbackName = 'MMP'
  const account = useMemo(
    () => (signedIn ? appRailAccount(cloud, fallbackName) : null),
    [signedIn, cloud]
  )
  const setupDescriptionId = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const viewAtOpenRef = useRef<string | null>(null)
  const signOutReturnTarget = (): HTMLElement | null =>
    triggerRef.current?.isConnected ? triggerRef.current : getTitlebarSidebarToggle()
  const [menuOpen, setMenuOpen] = useState(false)
  const hasOpenedMenu = useLatchedOpen(menuOpen)
  const [signOutOpen, setSignOutOpen] = useState(false)
  const hasOpenedSignOut = useLatchedOpen(signOutOpen)
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false)
  const hasOpenedPasswordDialog = useLatchedOpen(passwordDialogOpen)
  const [signingOut, setSigningOut] = useState(false)

  const serverSession = useMemo<AppRailServerSession | null>(() => {
    if (
      !isWebClientLocation() ||
      serverAuth?.status?.enabled !== true ||
      serverAuth.status.authenticated !== true
    ) {
      return null
    }
    const username = serverAuth.status.username?.trim() || 'admin'
    const serverName = serverAuth.status.serverName?.trim() || 'MMP Server'
    return {
      username,
      serverName,
      initial: (Array.from(username)[0] ?? 'M').toLocaleUpperCase(),
      devAutoAuth: serverAuth.status.devAutoAuth === true,
      onRebootstrap: () => void serverAuth.rebootstrap(),
      onChangePassword: () => setPasswordDialogOpen(true),
      onManualPairing: () => {
        const state = useAppStore.getState()
        state.openSettingsTarget({
          pane: 'servers',
          repoId: null,
          intent: 'add-remote-orca-server'
        })
        state.openSettingsPage()
      },
      onLogout: () => void serverAuth.logout()
    }
  }, [serverAuth])

  const hasIdentityBadge = Boolean(serverSession || account)
  const settingsLabel = t('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings')
  const label = serverSession
    ? `${serverSession.username} @ ${serverSession.serverName}`
    : account
      ? t('appRail.account', 'Account')
      : settingsLabel

  const confirmSignOut = async (): Promise<void> => {
    if (signingOut) {
      return
    }
    setSigningOut(true)
    const result = await useAppStore.getState().signOutCurrentOrcaProfile()
    setSigningOut(false)
    if (result) {
      setSignOutOpen(false)
    }
  }

  const face = serverSession ? (
    <span
      aria-hidden
      className={cn(
        'relative flex size-5 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-3xs font-semibold text-foreground transition-colors',
        'group-hover:bg-accent group-aria-expanded:bg-accent group-aria-expanded:ring-1 group-aria-expanded:ring-ring group-aria-[current=page]:bg-accent group-aria-[current=page]:ring-1 group-aria-[current=page]:ring-ring'
      )}
    >
      {serverSession.initial}
      <span className="mmp-vitality-bar absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-worktree-sidebar" />
    </span>
  ) : account ? (
    <span
      aria-hidden
      className={cn(
        'flex size-5 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-3xs font-semibold text-foreground transition-colors',
        'group-hover:bg-accent group-aria-expanded:bg-accent group-aria-expanded:ring-1 group-aria-expanded:ring-ring group-aria-[current=page]:bg-accent group-aria-[current=page]:ring-1 group-aria-[current=page]:ring-ring'
      )}
    >
      {account.initial}
    </span>
  ) : (
    <Settings size={APP_RAIL_ICON_SIZE} strokeWidth={APP_RAIL_ICON_STROKE_WIDTH} aria-hidden />
  )

  return (
    <>
      <DropdownMenu
        modal={false}
        open={menuOpen}
        onOpenChange={(open) => {
          if (open) {
            viewAtOpenRef.current = useAppStore.getState().activeView
          }
          setMenuOpen(open)
          help.handleMenuOpenChange(open)
        }}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <AppRailButton
                ref={triggerRef}
                itemId="account"
                label={label}
                aria-describedby={milestones ? setupDescriptionId : undefined}
                active={settingsActive}
                tile={!hasIdentityBadge}
                className={hasIdentityBadge ? 'group' : undefined}
                tabStop={tabStop}
                icon={face}
              />
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            <span className="flex max-w-60 items-center gap-1.5">
              {serverSession ? (
                <>
                  <span aria-hidden className="mmp-vitality-bar size-1.5 shrink-0 rounded-full" />
                  <span className="truncate">
                    {serverSession.username} @ {serverSession.serverName}
                  </span>
                </>
              ) : account ? (
                <span className="truncate">{account.name}</span>
              ) : (
                <SettingsTooltipLabel />
              )}
            </span>
          </TooltipContent>
        </Tooltip>
        {hasOpenedMenu ? (
          <React.Suspense fallback={null}>
            <LazyAppRailAccountMenuContent
              account={account}
              serverSession={serverSession}
              help={help}
              milestones={milestones}
              settingsActive={settingsActive}
              settingsLabel={settingsLabel}
              onOpenSettings={onOpenSettings}
              onRequestSignOut={() => setSignOutOpen(true)}
              triggerRef={triggerRef}
              viewAtOpenRef={viewAtOpenRef}
            />
          </React.Suspense>
        ) : null}
      </DropdownMenu>
      {milestones ? (
        <span id={setupDescriptionId} className="sr-only">
          {t(
            'auto.components.setup.guide.SetupGuideProgressRing.dac3a4724a',
            '{{value0}} of {{value1}} setup steps complete',
            { value0: milestones.done, value1: milestones.total }
          )}
        </span>
      ) : null}
      {hasOpenedSignOut ? (
        <React.Suspense fallback={null}>
          <LazyOrcaProfileSignOutConfirmDialog
            open={signOutOpen}
            onOpenChange={setSignOutOpen}
            onConfirm={() => void confirmSignOut()}
            signingOut={signingOut}
            returnFocusTo={signOutReturnTarget}
          />
        </React.Suspense>
      ) : null}
      {hasOpenedPasswordDialog ? (
        <React.Suspense fallback={null}>
          <LazyServerPasswordDialog
            open={passwordDialogOpen}
            onOpenChange={setPasswordDialogOpen}
          />
        </React.Suspense>
      ) : null}
    </>
  )
}
