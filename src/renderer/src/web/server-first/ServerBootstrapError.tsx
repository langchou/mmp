import { LogOut, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-8 text-foreground">
      <div className="w-full max-w-[420px] space-y-4 rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xs">
        <div className="space-y-1">
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            MMP Workbench
          </p>
          <h1 className="text-base font-semibold leading-6 text-foreground">无法自动连接运行时</h1>
          <p className="text-xs leading-5 text-muted-foreground">
            {status.serverName || 'MMP Server'} 已完成身份校验，但未能获取运行时连接凭据。
          </p>
        </div>

        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm leading-5 text-destructive"
        >
          {message}
        </div>

        <div className="flex flex-col gap-2">
          <Button type="button" onClick={onRetry} className="w-full">
            <RefreshCw className="size-4" aria-hidden />
            重试连接
          </Button>
          <Button type="button" variant="outline" onClick={onUseManualPairing} className="w-full">
            使用手动配对码连接
          </Button>
          {!status.devAutoAuth ? (
            <Button type="button" variant="ghost-muted" onClick={onLogout} className="w-full">
              <LogOut className="size-4" aria-hidden />
              退出当前账号
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
