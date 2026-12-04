import React, { useCallback, useEffect, useState } from 'react'
import { Check, Container, Copy, RefreshCw, Terminal } from 'lucide-react'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/class-names'
import {
  createClusterJoinToken,
  refreshSharedClusterOverview,
  type ClusterJoinTokenCreated
} from '@/web/server-first/cluster-client'

type ClusterJoinNodeDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onlineNodeCount?: number
}

async function runBusyTask(
  setBusy: (busy: boolean) => void,
  task: () => Promise<void>
): Promise<void> {
  setBusy(true)
  try {
    await task()
  } finally {
    setBusy(false)
  }
}

export function ClusterJoinNodeDialog({
  open,
  onOpenChange,
  onlineNodeCount
}: ClusterJoinNodeDialogProps): React.JSX.Element {
  const [label, setLabel] = useState('Remote Worker')
  const [labelsInput, setLabelsInput] = useState('')
  const [singleUse, setSingleUse] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<ClusterJoinTokenCreated | null>(null)
  const [copiedKey, setCopiedKey] = useState<'curl' | 'docker' | null>(null)

  const mintToken = useCallback(async () => {
    setError(null)
    await runBusyTask(setCreating, async () => {
      try {
        const defaultLabels = labelsInput
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
        const result = await createClusterJoinToken({
          label: label.trim() || 'Remote Worker',
          defaultLabels,
          singleUse
        })
        setCreated(result)
        void refreshSharedClusterOverview()
      } catch (err) {
        setError(err instanceof Error ? err.message : '生成接入令牌失败')
      }
    })
  }, [label, labelsInput, singleUse])

  useEffect(() => {
    if (open && !created && !creating) {
      void mintToken()
    }
  }, [open, created, creating, mintToken])

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setCopiedKey(null)
    }
    onOpenChange(nextOpen)
  }

  const handleCopy = async (kind: 'curl' | 'docker', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(kind)
      toast.success('已复制接入命令，在目标机器终端运行即可自动上线')
      window.setTimeout(() => setCopiedKey((current) => (current === kind ? null : current)), 2000)
    } catch {
      toast.error('无法写入剪贴板，请手动复制命令')
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle>接入集群节点（Worker 探针）</DialogTitle>
            {typeof onlineNodeCount === 'number' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-2xs font-medium text-foreground tabular-nums">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full border border-status-success bg-status-success"
                />
                <span>当前在线 {onlineNodeCount} 台</span>
              </span>
            ) : null}
          </div>
          <DialogDescription>
            在任意 macOS / Linux 主机或容器里运行一行命令，探针会主动加密反连 Master
            并上报算力与已装 Agent CLI，无需 SSH 或开放入站端口。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-join-label">
                令牌备注
              </label>
              <Input
                id="mmp-join-label"
                density="compact"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="例如：公司 GPU 服务器 / Mac Studio"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-join-tags">
                节点调度标签（逗号分隔，可选）
              </label>
              <Input
                id="mmp-join-tags"
                density="compact"
                value={labelsInput}
                onChange={(e) => setLabelsInput(e.target.value)}
                placeholder="例如：gpu,mac,home"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Checkbox
                id="mmp-join-single-use"
                checked={singleUse}
                onCheckedChange={(checked) => setSingleUse(checked === true)}
              />
              <label
                htmlFor="mmp-join-single-use"
                className="cursor-pointer text-xs text-muted-foreground"
              >
                仅限单次接入（用完即失效）
              </label>
            </div>
            <button
              type="button"
              disabled={creating}
              onClick={() => void mintToken()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
            >
              <RefreshCw className={cn('size-3.5', creating && 'animate-spin')} />
              <span>重新生成命令</span>
            </button>
          </div>

          {error ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {error}
            </div>
          ) : null}

          {created ? (
            <Tabs defaultValue="host" className="w-full">
              <TabsList className="w-full justify-start">
                <TabsTrigger value="host">
                  <Terminal className="size-3.5" />
                  宿主机一行命令（推荐）
                </TabsTrigger>
                <TabsTrigger value="docker">
                  <Container className="size-3.5" />
                  Docker 容器接入
                </TabsTrigger>
              </TabsList>

              <TabsContent value="host" className="mt-3">
                <div className="space-y-2.5">
                  <div className="mmp-bento-card relative rounded-2xl border border-border bg-card p-4">
                    <pre className="overflow-x-auto pr-24 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-foreground">
                      {created.commands.curlCommand}
                    </pre>
                    <div className="absolute top-3 right-3">
                      <button
                        type="button"
                        onClick={() => void handleCopy('curl', created.commands.curlCommand)}
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                          copiedKey === 'curl'
                            ? 'border-status-success-border bg-status-success-background text-status-success'
                            : 'border-border bg-secondary text-foreground hover:bg-accent'
                        )}
                      >
                        {copiedKey === 'curl' ? (
                          <>
                            <Check className="size-3.5" />
                            <span>已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="size-3.5" />
                            <span>复制</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    需要目标机器安装 Node.js 22+。直接复用宿主机已登录的 Claude / Codex / Agy、Git
                    凭证和 GPU，支持在控制台远程下发新 Agent 和一键自更新探针。
                  </p>
                </div>
              </TabsContent>

              <TabsContent value="docker" className="mt-3">
                <div className="space-y-2.5">
                  <div className="mmp-bento-card relative rounded-2xl border border-border bg-card p-4">
                    <pre className="overflow-x-auto pr-24 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-foreground">
                      {created.commands.dockerCommand}
                    </pre>
                    <div className="absolute top-3 right-3">
                      <button
                        type="button"
                        onClick={() => void handleCopy('docker', created.commands.dockerCommand)}
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                          copiedKey === 'docker'
                            ? 'border-status-success-border bg-status-success-background text-status-success'
                            : 'border-border bg-secondary text-foreground hover:bg-accent'
                        )}
                      >
                        {copiedKey === 'docker' ? (
                          <>
                            <Check className="size-3.5" />
                            <span>已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="size-3.5" />
                            <span>复制</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    适合纯 Linux 服务器或隔离算力节点。首次使用前可在仓库根目录执行{' '}
                    <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-2xs text-foreground">
                      docker build -f deploy/server-first/Dockerfile.worker -t mmp-worker:latest .
                    </code>{' '}
                    构建镜像。
                  </p>
                </div>
              </TabsContent>
            </Tabs>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
