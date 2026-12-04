import { LogOut, RefreshCw } from 'lucide-react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import type { ServerAuthStatus } from './server-auth-client'

type ServerBootstrapErrorProps = {
  status: ServerAuthStatus
  message: string
  onRetry: () => void
  onUseManualPairing: () => void
  onLogout: () => void
}

export function ServerBootstrapError({
  status,
  message,
  onRetry,
  onUseManualPairing,
  onLogout
}: ServerBootstrapErrorProps): React.JSX.Element {
  return (
    <div className="mmp-glass-shell relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div className="mmp-bento-card w-full max-w-[420px] space-y-5 rounded-2xl border border-border bg-card p-7 text-card-foreground">
        <div className="flex items-center justify-between gap-3">
          <div className="mmp-silver-emblem flex size-11 shrink-0 items-center justify-center rounded-xl border border-border">
            <MmpBrandMark className="size-5" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-status-warning-border bg-status-warning-background px-3 py-1 text-2xs font-medium text-status-warning-text">
            连接异常
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
            MMP Workbench
          </p>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            无法自动连接运行时
          </h1>
          <p className="text-xs leading-5 text-muted-foreground">
            {status.serverName || 'MMP Server'} 已完成身份校验，但未能获取运行时连接凭据。
          </p>
        </div>

        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs leading-5 text-destructive"
        >
          {message}
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <RefreshCw className="size-4" aria-hidden />
            <span>重试连接</span>
          </button>
          <button
            type="button"
            onClick={onUseManualPairing}
            className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-border bg-secondary/70 px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            使用手动配对码连接
          </button>
          {!status.devAutoAuth ? (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <LogOut className="size-3.5" aria-hidden />
              <span>退出当前账号</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
