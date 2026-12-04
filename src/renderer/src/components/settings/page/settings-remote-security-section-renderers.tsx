import React, { useState } from 'react'
import { KeyRound, Loader2, LogOut, RefreshCw } from 'lucide-react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { Button } from '@/components/ui/button'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { useMmpServerAuth } from '@/web/server-first/server-bootstrap'
import { DeveloperPermissionsPane } from '../developer-permissions/DeveloperPermissionsPane'
import { PrivacyPane } from '../privacy/PrivacyPane'
import { RuntimeEnvironmentsPane } from '../runtime-environments/catalog/RuntimeEnvironmentsPane'
import { RuntimeServersPageProvider } from '../runtime-environments/runtime-servers-page-context'
import { SshPane } from '../ssh/SshPane'
import { SshHostsHeaderSlot, SshHostsHeaderSlotProvider } from '../ssh/ssh-hosts-header-slot'
import { SettingsSection } from '../section-layout/SettingsSection'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { SettingsRenderContext } from './settings-render-context'
import {
  resolveRemoteRuntimeServersDescription,
  resolveRemoteRuntimeServersTitle
} from '../navigation/settings-mmp-copy'

const LazyServerPasswordDialog = lazyWithRetry(
  () =>
    import('@/web/server-first/ServerPasswordDialog').then((module) => ({
      default: module.ServerPasswordDialog
    })),
  { reloadKey: 'server-password-dialog' }
)

function MmpServerSessionCard(): React.JSX.Element | null {
  const t = useTranslate()
  const serverAuth = useMmpServerAuth()
  const [reconnecting, setReconnecting] = useState(false)
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false)
  const hasOpenedPasswordDialog = useLatchedOpen(passwordDialogOpen)

  if (serverAuth?.status?.enabled !== true || serverAuth.status.authenticated !== true) {
    return null
  }

  const username = serverAuth.status.username?.trim() || 'admin'
  const serverName = serverAuth.status.serverName?.trim() || 'MMP Server'
  const devAutoAuth = serverAuth.status.devAutoAuth === true
  const host = typeof window !== 'undefined' ? window.location.host : ''

  const handleReconnect = (): void => {
    if (reconnecting) {
      return
    }
    setReconnecting(true)
    void serverAuth.rebootstrap().finally(() => setReconnecting(false))
  }

  return (
    <>
      <div className="mmp-bento-card w-full p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="mmp-silver-emblem flex size-10 shrink-0 items-center justify-center rounded-xl">
              <MmpBrandMark className="size-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
                {t('mmp.shell.sessionCard.eyebrow', 'MMP Server Session')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                  {username} @ {serverName}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-2xs font-medium text-foreground">
                  <span aria-hidden="true" className="mmp-vitality-bar size-2 rounded-full" />
                  <span>
                    {devAutoAuth
                      ? t('mmp.shell.accountMenu.devAutoAuthBadge', 'Dev Auto-Auth')
                      : t('mmp.shell.accountMenu.serverFirstBadge', 'Server-First Session')}
                  </span>
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {devAutoAuth
                  ? t(
                      'mmp.shell.sessionCard.devAutoAuthSubtitle',
                      'Local development auto-auth session (password rotation disabled).'
                    )
                  : t(
                      'mmp.shell.sessionCard.subtitle',
                      'Authenticated Server-First browser control plane session.'
                    )}
                {host ? <span className="font-mono"> · {host}</span> : null}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reconnecting}
              onClick={handleReconnect}
            >
              {reconnecting ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : (
                <RefreshCw className="size-3.5" aria-hidden />
              )}
              <span>
                {reconnecting
                  ? t('mmp.shell.sessionCard.reconnecting', 'Reconnecting…')
                  : t('mmp.shell.sessionCard.reconnectRuntime', 'Reconnect Runtime')}
              </span>
            </Button>
            {!devAutoAuth ? (
              <>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => setPasswordDialogOpen(true)}
                >
                  <KeyRound className="size-3.5" aria-hidden />
                  <span>{t('mmp.shell.sessionCard.changePassword', 'Change Admin Password')}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="sm"
                  onClick={() => void serverAuth.logout()}
                >
                  <LogOut className="size-3.5" aria-hidden />
                  <span>{t('mmp.shell.sessionCard.signOut', 'Sign Out')}</span>
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>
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

export function renderServersSettingsSection(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element {
  const { model, navigation, view } = context
  const mounted = view.isSectionMounted('servers')
  const legacyTitle = t('auto.components.settings.Settings.022effa46f', 'Remote Orca servers')
  const legacyDescription = model.isWebClient
    ? t('auto.components.settings.Settings.7686cb5c36', 'Connect to a saved Orca server.')
    : t(
        'auto.components.settings.Settings.remoteServersDescription',
        'Work on another machine from here.'
      )
  return (
    <RuntimeServersPageProvider>
      <SettingsSection
        id="servers"
        title={resolveRemoteRuntimeServersTitle(legacyTitle)}
        description={resolveRemoteRuntimeServersDescription(model.isWebClient, legacyDescription)}
        searchEntries={navigation.getSectionSearchEntries('servers')}
        fullWidthDescriptionOnNarrow
      >
        {mounted ? (
          <>
            {model.isWebClient ? <MmpServerSessionCard /> : null}
            <RuntimeEnvironmentsPane
              settings={model.settings}
              setActiveRuntimeEnvironmentPreference={model.setActiveRuntimeEnvironmentPreference}
              canGeneratePairingUrl={!model.isWebClient}
              allowLocalRuntime={!model.isWebClient}
              isWebClient={model.isWebClient}
              addServerIntentSignal={model.remoteServerAddIntentSignal}
            />
          </>
        ) : null}
      </SettingsSection>
    </RuntimeServersPageProvider>
  )
}

export function renderSshSettingsSection(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element | null {
  const { model, navigation, view } = context
  const mounted = view.isSectionMounted('ssh')
  return model.showDesktopOnlySettings ? (
    <SshHostsHeaderSlotProvider>
      <SettingsSection
        id="ssh"
        title={t('auto.components.settings.Settings.045db77e21', 'SSH hosts')}
        description={t(
          'auto.components.settings.Settings.c2ee313198',
          'Use existing machines over SSH for files, terminals, Git, and workspaces.'
        )}
        searchEntries={navigation.getSectionSearchEntries('ssh')}
        headerAction={mounted ? <SshHostsHeaderSlot /> : undefined}
      >
        {mounted ? <SshPane addTargetIntentSignal={model.sshHostAddIntentSignal} /> : null}
      </SettingsSection>
    </SshHostsHeaderSlotProvider>
  ) : null
}

export function renderDeveloperPermissionsSettingsSection(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element | null {
  const { model, navigation, view } = context
  return model.showDesktopOnlySettings && model.isMac ? (
    <SettingsSection
      id="developer-permissions"
      title={t('auto.components.settings.Settings.65660d4548', 'macOS Permissions')}
      description={t(
        'auto.components.settings.Settings.9b83cc62c2',
        'macOS privacy access for terminal-launched developer tools.'
      )}
      searchEntries={navigation.getSectionSearchEntries('developer-permissions')}
    >
      {view.isSectionMounted('developer-permissions') ? <DeveloperPermissionsPane /> : null}
    </SettingsSection>
  ) : null
}

export function renderPrivacySettingsSection(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element {
  const { model, navigation, view } = context
  return (
    <SettingsSection
      id="privacy"
      title={t('auto.components.settings.Settings.742ca66ea6', 'Privacy & telemetry')}
      description={t(
        'auto.components.settings.Settings.c1b43dc4e2',
        'Anonymous usage data and telemetry controls.'
      )}
      searchEntries={navigation.getSectionSearchEntries('privacy')}
    >
      {view.isSectionMounted('privacy') ? <PrivacyPane settings={model.settings} /> : null}
    </SettingsSection>
  )
}
