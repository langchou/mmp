import '../assets/main.css'

import { Suspense, useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import ReactDOM from 'react-dom/client'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import WebConnect from './pairing/WebConnect'
import { RecoverableRenderErrorBoundary } from '../components/error-boundaries/RecoverableRenderErrorBoundary'
import {
  clearPairingInputFromAddressBar,
  decideWebPairingStartup,
  readPairingInputFromLocation
} from './pairing/web-pairing'
import {
  createStoredWebRuntimeEnvironment,
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment
} from './pairing/web-runtime-environment'
import { installWebPreloadApi } from './web-preload-api'
import {
  closeActiveRuntimeClients,
  removeActiveRuntimeEnvironment
} from './runtime/client/web-runtime-session'
import { initWebDeviceKeySupport } from './runtime/security/web-device-key-support'
import { WebPairingSecurityNotice } from './pairing/WebPairingSecurityNotice'
import { I18nProvider } from '../i18n/I18nProvider'
import { useTranslate } from '@/i18n/use-translate'
import { installOsFileDropCancellationGuard } from '../lib/files/drop/os-file-drop-cancellation-guard'
import { installBodyOverlayAttributes } from '../lib/overlay-interaction/body-overlay-attributes'
import { installAppKeyboardRouter } from '../lib/keyboard/app-keyboard-router'
import {
  bootstrapServerRuntime,
  getServerAuthStatus,
  logoutServer,
  ServerAuthClientError,
  type ServerAuthSessionResult,
  type ServerAuthStatus
} from './server-first/server-auth-client'
import {
  applyServerBootstrapResult,
  clearMmpServerAuthHandle,
  clearServerBootstrapSessionSync,
  installMmpServerAuthHandle,
  markServerBootstrapSyncedForSession,
  shouldBootstrapServerRuntime
} from './server-first/server-bootstrap'
import { ServerAuthGate } from './server-first/ServerAuthGate'
import { ServerBootstrapError } from './server-first/ServerBootstrapError'

// Mark browser client before root mounts so root `/` serving is recognized as web mode immediately.
;(window as unknown as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__ = true

const disposeOsFileDropGuard = installOsFileDropCancellationGuard()
import.meta.hot?.dispose(disposeOsFileDropGuard)
const disposeBodyOverlayAttributes = installBodyOverlayAttributes()
import.meta.hot?.dispose(disposeBodyOverlayAttributes)
installAppKeyboardRouter()
const App = lazy(() => import('../App'))

type WebRootPhase =
  | { kind: 'probing' }
  | { kind: 'auth-gate'; status: ServerAuthStatus }
  | { kind: 'bootstrapping'; status: ServerAuthStatus }
  | { kind: 'bootstrap-error'; status: ServerAuthStatus; message: string }
  | {
      kind: 'manual-connect'
      initialPairingInput: string | null
      confirmReplacingSavedServer: boolean
      serverAuthStatus: ServerAuthStatus | null
    }
  | { kind: 'ready'; runtimeEpoch: number }

function WebRoot(): React.JSX.Element {
  const initialPairingInput = useMemo(() => readPairingInputFromLocation(window.location), [])
  // Why: current runtime links carry scope metadata. Runtime-scope offers keep
  // the instant save path; mobile/legacy-unknown offers must be shown/probed.
  const startupDecision = useMemo(() => {
    const decision = decideWebPairingStartup({
      initialPairingInput,
      storedEnvironment: readStoredWebRuntimeEnvironment()
    })
    if (
      decision.kind === 'auto-save-runtime-offer' ||
      decision.kind === 'confirm-replace-saved-server' ||
      (decision.kind === 'show-connect' && decision.initialPairingInput !== null)
    ) {
      clearPairingInputFromAddressBar()
    }
    return decision
  }, [initialPairingInput])

  const hasExplicitPairingOffer =
    startupDecision.kind === 'auto-save-runtime-offer' ||
    startupDecision.kind === 'confirm-replace-saved-server' ||
    (startupDecision.kind === 'show-connect' && startupDecision.initialPairingInput !== null)

  const [serverAuthStatus, setServerAuthStatus] = useState<ServerAuthStatus | null>(null)
  const [phase, setPhase] = useState<WebRootPhase>(() => {
    if (startupDecision.kind === 'auto-save-runtime-offer') {
      saveStoredWebRuntimeEnvironment(
        createStoredWebRuntimeEnvironment({
          name: 'MMP Server',
          offer: startupDecision.offer,
          previousEnvironment: readStoredWebRuntimeEnvironment()
        })
      )
      installWebPreloadApi()
      return { kind: 'ready', runtimeEpoch: 1 }
    }
    if (
      startupDecision.kind === 'confirm-replace-saved-server' ||
      (startupDecision.kind === 'show-connect' && startupDecision.initialPairingInput !== null)
    ) {
      return {
        kind: 'manual-connect',
        initialPairingInput: startupDecision.initialPairingInput,
        confirmReplacingSavedServer: startupDecision.kind === 'confirm-replace-saved-server',
        serverAuthStatus: null
      }
    }
    return { kind: 'probing' }
  })

  const enterReadyState = useCallback((): void => {
    installWebPreloadApi()
    setPhase((prev) => ({
      kind: 'ready',
      runtimeEpoch: prev.kind === 'ready' ? prev.runtimeEpoch + 1 : 1
    }))
  }, [])

  const bootstrapForStatus = useCallback(
    async (
      status: ServerAuthStatus,
      options?: { force?: boolean; signal?: AbortSignal }
    ): Promise<void> => {
      const storedEnvironment = readStoredWebRuntimeEnvironment()
      const needsBootstrap = shouldBootstrapServerRuntime({
        storedEnvironment,
        location: window.location,
        username: status.username,
        force: options?.force
      })
      if (!needsBootstrap) {
        enterReadyState()
        return
      }

      setPhase({ kind: 'bootstrapping', status })
      try {
        const result = await bootstrapServerRuntime({ signal: options?.signal })
        if (options?.signal?.aborted) {
          return
        }
        applyServerBootstrapResult(result, storedEnvironment, status.serverName)
        markServerBootstrapSyncedForSession(window.location.origin, status.username)
        closeActiveRuntimeClients()
        enterReadyState()
      } catch (error) {
        if (options?.signal?.aborted) {
          return
        }
        if (error instanceof ServerAuthClientError && error.status === 401) {
          clearServerBootstrapSessionSync()
          const expiredStatus: ServerAuthStatus = {
            ...status,
            authenticated: false,
            username: undefined
          }
          setServerAuthStatus(expiredStatus)
          setPhase({ kind: 'auth-gate', status: expiredStatus })
          return
        }
        setPhase({
          kind: 'bootstrap-error',
          status,
          message:
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : '运行时自动引导失败，请重试。'
        })
      }
    },
    [enterReadyState]
  )

  const probeServerAuth = useCallback(
    async (options?: { forceBootstrap?: boolean; signal?: AbortSignal }): Promise<void> => {
      const status = await getServerAuthStatus({ signal: options?.signal })
      if (options?.signal?.aborted) {
        return
      }
      setServerAuthStatus(status)
      if (!status || !status.enabled) {
        if (readStoredWebRuntimeEnvironment()) {
          enterReadyState()
        } else {
          setPhase({
            kind: 'manual-connect',
            initialPairingInput: null,
            confirmReplacingSavedServer: false,
            serverAuthStatus: null
          })
        }
        return
      }
      if (!status.authenticated) {
        setPhase({ kind: 'auth-gate', status })
        return
      }
      await bootstrapForStatus(status, {
        force: options?.forceBootstrap,
        signal: options?.signal
      })
    },
    [bootstrapForStatus, enterReadyState]
  )

  const handleAuthenticated = useCallback(
    (session: ServerAuthSessionResult): void => {
      const nextStatus: ServerAuthStatus = {
        enabled: true,
        initialized: session.initialized,
        authenticated: true,
        devAutoAuth: session.devAutoAuth,
        ...(session.username ? { username: session.username } : {}),
        ...(session.serverName ? { serverName: session.serverName } : {})
      }
      setServerAuthStatus(nextStatus)
      void bootstrapForStatus(nextStatus, { force: true })
    },
    [bootstrapForStatus]
  )

  const handleLogout = useCallback(async (): Promise<void> => {
    await logoutServer().catch(() => undefined)
    clearServerBootstrapSessionSync()
    removeActiveRuntimeEnvironment()
    const refreshedStatus = await getServerAuthStatus()
    if (refreshedStatus?.enabled) {
      const unauthenticatedStatus: ServerAuthStatus = {
        ...refreshedStatus,
        authenticated: false,
        username: undefined
      }
      setServerAuthStatus(unauthenticatedStatus)
      setPhase({ kind: 'auth-gate', status: unauthenticatedStatus })
      return
    }
    setServerAuthStatus(null)
    setPhase({
      kind: 'manual-connect',
      initialPairingInput: null,
      confirmReplacingSavedServer: false,
      serverAuthStatus: null
    })
  }, [])

  const handleRebootstrap = useCallback(async (): Promise<void> => {
    clearServerBootstrapSessionSync()
    closeActiveRuntimeClients()
    await probeServerAuth({ forceBootstrap: true })
  }, [probeServerAuth])

  const startInitialProbe = useEffectEvent((signal: AbortSignal) => {
    void probeServerAuth({ signal })
  })

  useEffect(() => {
    if (hasExplicitPairingOffer) {
      return
    }
    const controller = new AbortController()
    startInitialProbe(controller.signal)
    return () => {
      controller.abort()
    }
  }, [hasExplicitPairingOffer])

  useEffect(() => {
    installMmpServerAuthHandle({
      status: serverAuthStatus,
      logout: handleLogout,
      rebootstrap: handleRebootstrap
    })
    return () => {
      clearMmpServerAuthHandle()
    }
  }, [handleLogout, handleRebootstrap, serverAuthStatus])

  if (phase.kind === 'probing') {
    return <div className="min-h-dvh bg-background" />
  }

  if (phase.kind === 'bootstrapping') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4 text-foreground">
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          <span>正在连接 {phase.status.serverName || 'MMP Server'}…</span>
        </div>
      </div>
    )
  }

  if (phase.kind === 'auth-gate') {
    return (
      <ServerAuthGate
        status={phase.status}
        onAuthenticated={handleAuthenticated}
        onUseManualPairing={() =>
          setPhase({
            kind: 'manual-connect',
            initialPairingInput: null,
            confirmReplacingSavedServer: false,
            serverAuthStatus: phase.status
          })
        }
        onStatusReload={() => probeServerAuth()}
      />
    )
  }

  if (phase.kind === 'bootstrap-error') {
    return (
      <ServerBootstrapError
        status={phase.status}
        message={phase.message}
        onRetry={() => void bootstrapForStatus(phase.status, { force: true })}
        onUseManualPairing={() =>
          setPhase({
            kind: 'manual-connect',
            initialPairingInput: null,
            confirmReplacingSavedServer: false,
            serverAuthStatus: phase.status
          })
        }
        onLogout={() => void handleLogout()}
      />
    )
  }

  if (phase.kind === 'manual-connect') {
    const authStatus = phase.serverAuthStatus ?? serverAuthStatus
    return (
      <WebConnect
        initialPairingInput={phase.initialPairingInput}
        confirmReplacingSavedServer={phase.confirmReplacingSavedServer}
        onConnected={enterReadyState}
        onBackToServerAuth={authStatus?.enabled ? () => void probeServerAuth() : undefined}
      />
    )
  }

  return (
    <>
      <Suspense fallback={<div className="min-h-dvh bg-background" />}>
        <App key={phase.runtimeEpoch} />
      </Suspense>
      <WebPairingSecurityNotice />
    </>
  )
}

function WebRootBoundary(): React.JSX.Element {
  const t = useTranslate()
  useTranslation()
  return (
    <RecoverableRenderErrorBoundary
      boundaryId="web.root"
      surface="web-root"
      title={t('mmp.web.recoverableError.title', 'MMP Workbench hit a renderer error.')}
      description={t(
        'mmp.web.recoverableError.description',
        'Retry the web client or reconnect to the paired MMP Server.'
      )}
    >
      <WebRoot />
    </RecoverableRenderErrorBoundary>
  )
}

// Why await: where a new pairing may be stored depends on what this browser can keep secret.
void initWebDeviceKeySupport()
  .catch((error: unknown) => console.warn('[web] Device key probe failed', error))
  .finally(() => {
    ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
      <I18nProvider>
        <WebRootBoundary />
      </I18nProvider>
    )
  })

// Prime WebGL here because web hosts terminals too; dynamic import keeps the App/pane-manager graph out of startup.
void import('../lib/pane-manager/terminal-rendering/pane-webgl-renderer')
  .then(() => import('../lib/pane-manager/terminal-rendering/terminal-webgl-addon-loader'))
  .then(({ primeTerminalWebglAddon }) => primeTerminalWebglAddon())
