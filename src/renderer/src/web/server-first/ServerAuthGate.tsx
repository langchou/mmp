import { useState, type FormEvent } from 'react'
import { ChevronDown, ChevronRight, KeyRound, Loader2 } from 'lucide-react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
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

    await runSubmittingTask(setSubmitting, async () => {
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
            <span>Server-First</span>
          </span>
        </div>

        <div className="mt-5">
          <p className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
            MMP Workbench
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
            {isSetup ? '初始化管理员账号' : '登录工作台'}
          </h1>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            <span>{serverName}</span>
            {currentHost ? <span className="font-mono"> · {currentHost}</span> : null}
          </p>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-6 space-y-4" noValidate>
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
                <span>{isSetup ? '正在初始化…' : '正在登录…'}</span>
              </>
            ) : isSetup ? (
              '创建管理员并进入工作台'
            ) : (
              '登录工作台'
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
            <span>使用手动配对码连接</span>
          </button>

          {manualOpen ? (
            <div className="mt-2.5 space-y-2.5 rounded-xl border border-border bg-secondary/40 p-3.5">
              <p className="text-xs leading-5 text-muted-foreground">
                如需连接其他远程运行时，可切换至手动配对码模式并粘贴配对链接。
              </p>
              <button
                type="button"
                onClick={onUseManualPairing}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-secondary px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                <KeyRound className="size-3.5" aria-hidden />
                <span>切换至手动配对</span>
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
        <span className="font-semibold text-foreground">{isSetup ? '待初始化' : '控制面在线'}</span>
      </div>
    </div>
  )
}
