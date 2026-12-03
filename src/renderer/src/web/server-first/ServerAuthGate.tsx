import { useState, type FormEvent } from 'react'
import { ChevronDown, ChevronRight, KeyRound, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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

function MmpBrandMark(): React.JSX.Element {
  return (
    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground">
      <svg viewBox="0 0 24 24" fill="none" className="size-5" aria-hidden="true" focusable="false">
        <path
          d="M5.5 17.5V7.5L12 13.5L18.5 7.5V17.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="6.5" r="1.5" fill="currentColor" />
      </svg>
    </div>
  )
}

function formatServerAuthError(error: unknown, initialized: boolean): string {
  if (error instanceof ServerAuthClientError) {
    if (error.status === 401) {
      return '用户名或密码不正确。'
    }
    if (error.status === 409) {
      return '管理员账号已初始化，请切换至登录。'
    }
    if (error.status === 0) {
      return '无法连接到 MMP 服务端，请检查服务是否在线。'
    }
    return error.message
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim()
  }
  return initialized ? '登录失败，请稍后重试。' : '初始化管理员账号失败，请稍后重试。'
}

export function ServerAuthGate({
  status,
  onAuthenticated,
  onUseManualPairing,
  onStatusReload
}: ServerAuthGateProps): React.JSX.Element {
  const isSetup = !status.initialized
  const [username, setUsername] = useState(status.username ?? 'admin')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<'username' | 'password' | 'confirm' | null>(null)
  const [manualOpen, setManualOpen] = useState(false)

  const serverName = status.serverName?.trim() || 'MMP Server'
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
      setError('请输入用户名。')
      return
    }
    if (!password) {
      setFieldError('password')
      setError('请输入密码。')
      return
    }
    if (isSetup) {
      if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
        setFieldError('password')
        setError(`密码长度至少为 ${MIN_ADMIN_PASSWORD_LENGTH} 位字符。`)
        return
      }
      if (password !== confirmPassword) {
        setFieldError('confirm')
        setError('两次输入的密码不一致。')
        return
      }
    }

    setSubmitting(true)
    try {
      const session = isSetup
        ? await setupServerAdmin(trimmedUsername, password)
        : await loginServer(trimmedUsername, password)
      onAuthenticated(session)
    } catch (err) {
      setError(formatServerAuthError(err, !isSetup))
      if (err instanceof ServerAuthClientError && err.status === 409 && onStatusReload) {
        void onStatusReload()
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-8 text-foreground">
      <div className="w-full max-w-[400px] rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xs">
        <div className="flex items-start gap-3.5">
          <MmpBrandMark />
          <div className="min-w-0">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              MMP Workbench
            </p>
            <h1 className="mt-0.5 text-base font-semibold leading-6 text-foreground">
              {isSetup ? '初始化管理员账号' : '登录工作台'}
            </h1>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              <span>{serverName}</span>
              {currentHost ? <span className="font-mono"> · {currentHost}</span> : null}
            </p>
          </div>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="mmp-server-auth-username">用户名</Label>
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
              placeholder="admin"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mmp-server-auth-password">密码</Label>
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
              placeholder={isSetup ? '设置管理员密码' : '输入密码'}
            />
            {isSetup ? (
              <p className="text-2xs text-muted-foreground">
                至少 {MIN_ADMIN_PASSWORD_LENGTH} 位字符，用于保护此自托管服务端访问。
              </p>
            ) : null}
          </div>

          {isSetup ? (
            <div className="space-y-1.5">
              <Label htmlFor="mmp-server-auth-confirm-password">确认密码</Label>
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
                placeholder="再次输入管理员密码"
              />
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm leading-5 text-destructive"
            >
              {error}
            </div>
          ) : null}

          <Button type="submit" disabled={submitting} className="w-full">
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                {isSetup ? '正在初始化…' : '正在登录…'}
              </>
            ) : isSetup ? (
              '创建管理员并进入工作台'
            ) : (
              '登录工作台'
            )}
          </Button>
        </form>

        <div className="mt-5 border-t border-border pt-3">
          <Button
            type="button"
            variant="ghost-muted"
            size="sm"
            aria-expanded={manualOpen}
            onClick={() => setManualOpen((open) => !open)}
            className="w-full justify-start"
          >
            {manualOpen ? (
              <ChevronDown className="size-3.5" aria-hidden />
            ) : (
              <ChevronRight className="size-3.5" aria-hidden />
            )}
            使用手动配对码连接
          </Button>

          {manualOpen ? (
            <div className="mt-2 space-y-2.5 rounded-md border border-border bg-muted px-3 py-2.5">
              <p className="text-xs leading-5 text-muted-foreground">
                如需连接其他远程运行时，可切换至手动配对码模式并粘贴配对链接。
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onUseManualPairing}
                className="w-full"
              >
                <KeyRound className="size-3.5" aria-hidden />
                切换至手动配对
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
