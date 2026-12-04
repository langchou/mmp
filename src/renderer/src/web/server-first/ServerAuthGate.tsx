import { useState, type FormEvent } from 'react'
import { ChevronDown, ChevronRight, KeyRound, Loader2 } from 'lucide-react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  loginServer,
  ServerAuthClientError,
  setupServerAdmin,
  type ServerAuthSessionResult,
  type ServerAuthStatus
} from './server-auth-client'

type ServerAuthGateProps = {
  status: ServerAuthStatus
  onAuthenticated: (session: ServerAuthSessionResult) => void
  onUseManualPairing: () => void
  onStatusReload?: () => Promise<void>
}

const MIN_ADMIN_PASSWORD_LENGTH = 6
const DEFAULT_ADMIN_USERNAME = 'admin'
const DEFAULT_SERVER_NAME = 'MMP Server'

async function runSubmittingTask(
  setSubmitting: (submitting: boolean) => void,
  task: () => Promise<void>
): Promise<void> {
  setSubmitting(true)
  try {
    await task()
  } finally {
    setSubmitting(false)
  }
}

function formatServerAuthError(error: unknown, initialized: boolean, t: Translate): string {
  if (error instanceof ServerAuthClientError) {
    if (error.status === 401) {
      return t('mmp.auth.error.invalidCredentials', 'Incorrect username or password.')
    }
    if (error.status === 409) {
      return t(
        'mmp.auth.error.alreadyInitialized',
        'Admin account is already initialized. Please sign in.'
      )
    }
    if (error.status === 0) {
      return t(
        'mmp.auth.error.unreachable',
        'Unable to reach the MMP server. Check whether the service is online.'
      )
    }
    return error.message
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim()
  }
  return initialized
    ? t('mmp.auth.error.loginFailed', 'Sign-in failed. Please try again.')
    : t('mmp.auth.error.setupFailed', 'Admin initialization failed. Please try again.')
}

export function ServerAuthGate({
  status,
  onAuthenticated,
  onUseManualPairing,
  onStatusReload
}: ServerAuthGateProps): React.JSX.Element {
  const t = useTranslate()
  const isSetup = !status.initialized
  const [username, setUsername] = useState(status.username ?? DEFAULT_ADMIN_USERNAME)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<'username' | 'password' | 'confirm' | null>(null)
  const [manualOpen, setManualOpen] = useState(false)

  const serverName = status.serverName?.trim() || DEFAULT_SERVER_NAME
  const currentHost = typeof window !== 'undefined' ? window.location.host : ''

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (submitting) {
      return
    }
    setError(null)
    setFieldError(null)

    const trimmedUsername = username.trim()
    if (!trimmedUsername) {
      setFieldError('username')
      setError(t('mmp.auth.validation.usernameRequired', 'Please enter a username.'))
      return
    }
    if (!password) {
      setFieldError('password')
      setError(t('mmp.auth.validation.passwordRequired', 'Please enter a password.'))
      return
    }
    if (isSetup) {
      if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
        setFieldError('password')
        setError(
          t(
            'mmp.auth.validation.passwordTooShort',
            'Password must be at least {{minLength}} characters.',
            { minLength: MIN_ADMIN_PASSWORD_LENGTH }
          )
        )
        return
      }
      if (password !== confirmPassword) {
        setFieldError('confirm')
        setError(t('mmp.auth.validation.passwordMismatch', 'Passwords do not match.'))
        return
      }
    }

    await runSubmittingTask(setSubmitting, async () => {
      try {
        const session = isSetup
          ? await setupServerAdmin(trimmedUsername, password)
          : await loginServer(trimmedUsername, password)
        onAuthenticated(session)
      } catch (err) {
        setError(formatServerAuthError(err, !isSetup, t))
        if (err instanceof ServerAuthClientError && err.status === 409 && onStatusReload) {
          void onStatusReload()
        }
      }
    })
  }

  return (
    <div className="mmp-glass-shell relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div className="mmp-bento-card w-full max-w-[420px] rounded-2xl border border-border bg-card p-7 text-card-foreground">
        <div className="flex items-center justify-between gap-3">
          <div className="mmp-silver-emblem flex size-12 shrink-0 items-center justify-center rounded-xl border border-border">
            <MmpBrandMark className="size-6" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3 py-1 text-2xs font-medium text-muted-foreground">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full border-2 border-status-success bg-status-success-background"
            />
            <span>{t('mmp.auth.modeBadge', 'Server-First')}</span>
          </span>
        </div>

        <div className="mt-5">
          <p className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
            {t('mmp.brand.workbench', 'MMP Workbench')}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
            {isSetup
              ? t('mmp.auth.setupTitle', 'Initialize admin account')
              : t('mmp.auth.loginTitle', 'Sign in to Workbench')}
          </h1>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            <span>{serverName}</span>
            {currentHost ? <span className="font-mono"> · {currentHost}</span> : null}
          </p>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-6 space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="mmp-server-auth-username">{t('mmp.auth.username', 'Username')}</Label>
            <Input
              id="mmp-server-auth-username"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value)
                if (fieldError === 'username') {
                  setFieldError(null)
                }
              }}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus={!isSetup && !username}
              disabled={submitting}
              aria-invalid={fieldError === 'username'}
              placeholder={DEFAULT_ADMIN_USERNAME}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mmp-server-auth-password">{t('mmp.auth.password', 'Password')}</Label>
            <Input
              id="mmp-server-auth-password"
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value)
                if (fieldError === 'password') {
                  setFieldError(null)
                }
              }}
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              autoFocus={isSetup || Boolean(username)}
              disabled={submitting}
              aria-invalid={fieldError === 'password'}
              placeholder={
                isSetup
                  ? t('mmp.auth.passwordPlaceholderSetup', 'Set admin password')
                  : t('mmp.auth.passwordPlaceholderLogin', 'Enter password')
              }
            />
            {isSetup ? (
              <p className="text-2xs text-muted-foreground">
                {t(
                  'mmp.auth.passwordHint',
                  'At least {{minLength}} characters to protect access to this self-hosted server.',
                  { minLength: MIN_ADMIN_PASSWORD_LENGTH }
                )}
              </p>
            ) : null}
          </div>

          {isSetup ? (
            <div className="space-y-1.5">
              <Label htmlFor="mmp-server-auth-confirm-password">
                {t('mmp.auth.confirmPassword', 'Confirm password')}
              </Label>
              <Input
                id="mmp-server-auth-confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value)
                  if (fieldError === 'confirm') {
                    setFieldError(null)
                  }
                }}
                autoComplete="new-password"
                disabled={submitting}
                aria-invalid={fieldError === 'confirm'}
                placeholder={t('mmp.auth.confirmPasswordPlaceholder', 'Re-enter admin password')}
              />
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

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                <span>
                  {isSetup
                    ? t('mmp.auth.submittingSetup', 'Initializing…')
                    : t('mmp.auth.submittingLogin', 'Signing in…')}
                </span>
              </>
            ) : isSetup ? (
              t('mmp.auth.submitSetup', 'Create admin and enter Workbench')
            ) : (
              t('mmp.auth.submitLogin', 'Sign in to Workbench')
            )}
          </button>
        </form>

        <div className="mt-6 border-t border-border/70 pt-4">
          <button
            type="button"
            aria-expanded={manualOpen}
            onClick={() => setManualOpen((open) => !open)}
            className="flex w-full cursor-pointer items-center gap-1.5 rounded-full px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {manualOpen ? (
              <ChevronDown className="size-3.5" aria-hidden />
            ) : (
              <ChevronRight className="size-3.5" aria-hidden />
            )}
            <span>{t('mmp.auth.manualPairingToggle', 'Connect with manual pairing code')}</span>
          </button>

          {manualOpen ? (
            <div className="mt-2.5 space-y-2.5 rounded-xl border border-border bg-secondary/40 p-3.5">
              <p className="text-xs leading-5 text-muted-foreground">
                {t(
                  'mmp.auth.manualPairingDescription',
                  'Switch to manual pairing mode to paste a pairing link for another remote runtime.'
                )}
              </p>
              <button
                type="button"
                onClick={onUseManualPairing}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-secondary px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                <KeyRound className="size-3.5" aria-hidden />
                <span>{t('mmp.auth.switchToManualPairing', 'Switch to manual pairing')}</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mmp-status-capsule mt-6 inline-flex items-center gap-2.5 rounded-full border border-border bg-card/90 px-4 py-1.5 text-xs">
        <span
          aria-hidden="true"
          className="size-3 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
        />
        <span className="text-muted-foreground">{serverName}</span>
        <span className="font-semibold text-foreground">
          {isSetup
            ? t('mmp.auth.statusPendingSetup', 'Pending setup')
            : t('mmp.auth.statusControlPlaneOnline', 'Control plane online')}
        </span>
      </div>
    </div>
  )
}
