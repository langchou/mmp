import { pairedRuntimeConnectionFromOffer } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Cable, ChevronLeft, Loader2, ShieldAlert, Trash2 } from 'lucide-react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  clearStoredWebRuntimeEnvironment,
  createStoredWebRuntimeEnvironment,
  isMixedContentWebSocket,
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment,
  type StoredWebRuntimeEnvironment
} from './web-runtime-environment'
import { parseWebPairingInput, type WebPairingOffer } from './web-pairing'
import { WebRuntimeClient } from '../runtime/client/web-runtime-client'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { readWebDeviceKeySupport } from '../runtime/security/web-device-key-support'
import { webSessionPairingGuidance } from './web-pairing-security-guidance'

type WebConnectProps = {
  initialPairingInput: string | null
  /** The link points at a different server than the saved one; wait for the user to connect. */
  confirmReplacingSavedServer?: boolean
  onConnected: () => void
  onBackToServerAuth?: () => void
}

async function probeAndSavePairedServer({
  environment,
  offer,
  mobileScopeMessage,
  setConnecting,
  setError,
  onConnected
}: {
  environment: StoredWebRuntimeEnvironment
  offer: WebPairingOffer
  mobileScopeMessage: string
  setConnecting: (connecting: boolean) => void
  setError: (error: string | null) => void
  onConnected: () => void
}): Promise<void> {
  setConnecting(true)
  const client = new WebRuntimeClient(pairedRuntimeConnectionFromOffer(offer))
  try {
    const response = await client.call('status.get', undefined, { timeoutMs: 15_000 })
    if (!response.ok) {
      throw new Error(response.error.message)
    }
    if ((response.result as RuntimeStatus | null)?.deviceScope === 'mobile') {
      setError(mobileScopeMessage)
      return
    }
    saveStoredWebRuntimeEnvironment({
      ...environment,
      runtimeId: response._meta.runtimeId,
      lastUsedAt: Date.now()
    })
    onConnected()
  } catch (err) {
    setError(err instanceof Error ? err.message : String(err))
  } finally {
    client.close()
    setConnecting(false)
  }
}

export default function WebConnect({
  initialPairingInput,
  confirmReplacingSavedServer = false,
  onConnected,
  onBackToServerAuth
}: WebConnectProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const isZh = intlLocale.toLowerCase().startsWith('zh')
  const existingEnvironment = readStoredWebRuntimeEnvironment()
  const [name, setName] = useState(
    (!confirmReplacingSavedServer && existingEnvironment?.name) || 'MMP Server'
  )
  const [pairingCode, setPairingCode] = useState(initialPairingInput ?? '')
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const parsedOffer = useMemo(() => parseWebPairingInput(pairingCode), [pairingCode])
  const autoConnectAttempted = useRef(false)
  const sessionGuidance = webSessionPairingGuidance(readWebDeviceKeySupport(), t)
  const replacedEnvironment = confirmReplacingSavedServer ? existingEnvironment : null

  const mobileScopeMessage = t(
    'mmp.web.WebConnect.mobileScopeRejected',
    'This QR code grants limited (mobile) access. To use the full web app, open the browser access link from Settings → Runtime Environments → Share this MMP Server → New Link.'
  )

  const connect = async (): Promise<void> => {
    setError(null)
    if (!parsedOffer) {
      setError('Enter a valid MMP pairing URL or pairing code.')
      return
    }
    if (parsedOffer.scope === 'mobile') {
      setError(mobileScopeMessage)
      return
    }
    if (isMixedContentWebSocket(parsedOffer.endpoint)) {
      setError(
        'This HTTPS page cannot connect to a plain ws:// MMP Server. Open the web client over HTTP or pair with a wss:// endpoint.'
      )
      return
    }
    const environment = createStoredWebRuntimeEnvironment({
      name,
      offer: parsedOffer,
      previousEnvironment: existingEnvironment
    })
    await probeAndSavePairedServer({
      environment,
      offer: parsedOffer,
      mobileScopeMessage,
      setConnecting,
      setError,
      onConnected
    })
  }

  const autoConnect = useEffectEvent(() => void connect())
  useEffect(() => {
    if (
      autoConnectAttempted.current ||
      confirmReplacingSavedServer ||
      !initialPairingInput ||
      !parsedOffer
    ) {
      return
    }
    autoConnectAttempted.current = true
    autoConnect()
  }, [confirmReplacingSavedServer, initialPairingInput, parsedOffer])

  const clear = (): void => {
    clearStoredWebRuntimeEnvironment()
    setPairingCode('')
    setError(null)
  }

  return (
    <div className="mmp-glass-shell relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div className="mmp-bento-card w-full max-w-[460px] rounded-2xl border border-border bg-card p-7 text-card-foreground">
        <div className="flex items-center justify-between gap-3">
          <div className="mmp-silver-emblem flex size-12 shrink-0 items-center justify-center rounded-xl border border-border">
            <MmpBrandMark className="size-6" />
          </div>
          {onBackToServerAuth ? (
            <button
              type="button"
              onClick={onBackToServerAuth}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/80 px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="size-3.5 text-muted-foreground" aria-hidden />
              <span>{isZh ? '返回登录' : 'Back to sign in'}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3 py-1 text-2xs font-medium text-muted-foreground">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full border-2 border-status-success bg-status-success-background"
              />
              <span>Manual Pairing</span>
            </span>
          )}
        </div>

        <div className="mt-5">
          <p className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
            MMP Workbench
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
            {isZh ? '连接到 MMP 工作台' : t('mmp.web.WebConnect.title', 'Connect to MMP Workbench')}
          </h1>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {isZh
              ? '粘贴此浏览器可访问的 MMP 服务端配对链接或配对码。'
              : t(
                  'mmp.web.WebConnect.subtitle',
                  'Paste a pairing URL from an MMP Server that this browser can reach.'
                )}
          </p>
        </div>

        <div className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="web-runtime-name">
              {t('auto.web.WebConnect.cb4d287238', 'Server name')}
            </Label>
            <Input
              id="web-runtime-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="web-runtime-pairing-code">
              {t('auto.web.WebConnect.7a566540de', 'Pairing URL or code')}
            </Label>
            <Input
              id="web-runtime-pairing-code"
              value={pairingCode}
              onChange={(event) => setPairingCode(event.target.value)}
              placeholder={t('auto.web.WebConnect.27393856e4', 'orca://pair?code=...')}
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {replacedEnvironment ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/50 px-3.5 py-2.5 text-xs leading-5 text-foreground">
              <ShieldAlert
                size={15}
                className="mt-0.5 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <p className="min-w-0 break-words">
                {t(
                  'auto.web.WebConnect.replaceSavedServer',
                  'This link connects to a different server than "{{name}}" ({{endpoint}}). Connect only if you trust the endpoint below.',
                  {
                    name: replacedEnvironment.name,
                    endpoint: replacedEnvironment.endpoints[0]?.endpoint ?? ''
                  }
                )}
              </p>
            </div>
          ) : null}

          {sessionGuidance ? (
            <div className="rounded-xl border border-border bg-secondary/45 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground">
              {sessionGuidance}
            </div>
          ) : null}

          {parsedOffer ? (
            <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary/45 px-3.5 py-2 text-xs text-muted-foreground">
              <span aria-hidden className="mmp-vitality-bar size-2 shrink-0 rounded-full" />
              <span className="shrink-0">{t('auto.web.WebConnect.4a4c017be1', 'Endpoint:')}</span>
              <span className="min-w-0 truncate font-mono text-foreground">
                {parsedOffer.endpoint}
              </span>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs leading-5 text-destructive"
            >
              {error}
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:items-center">
            {replacedEnvironment ? (
              <button
                type="button"
                onClick={onConnected}
                className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary/80 px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('auto.web.WebConnect.keepSavedServer', 'Keep saved server')}
              </button>
            ) : (
              <button
                type="button"
                onClick={clear}
                className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-secondary/80 px-4 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Trash2 size={14} aria-hidden />
                <span>{t('auto.web.WebConnect.2cf9e5a294', 'Clear saved server')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void connect()}
              disabled={connecting || !parsedOffer}
              className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              {connecting ? (
                <Loader2
                  size={15}
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              ) : (
                <Cable size={15} aria-hidden />
              )}
              <span>{t('auto.web.WebConnect.b411ec0069', 'Connect')}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="mmp-status-capsule mt-6 inline-flex max-w-full items-center gap-2.5 rounded-full border border-border bg-card/90 px-4 py-1.5 text-xs">
        <span
          aria-hidden="true"
          className={
            parsedOffer
              ? 'mmp-vitality-bar size-2.5 shrink-0 rounded-full'
              : 'size-2.5 shrink-0 rounded-full border-2 border-border bg-secondary'
          }
        />
        <span className="max-w-44 truncate text-muted-foreground">
          {name.trim() || 'MMP Server'}
        </span>
        <span className="shrink-0 font-semibold text-foreground">
          {connecting
            ? isZh
              ? '正在连接…'
              : 'Connecting…'
            : parsedOffer
              ? isZh
                ? '配对就绪'
                : 'Ready to pair'
              : isZh
                ? '等待配对链接'
                : 'Paste pairing link'}
        </span>
      </div>
    </div>
  )
}
