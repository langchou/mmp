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
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  createClusterJoinToken,
  refreshSharedClusterOverview,
  type ClusterJoinTokenCreated
} from '@/web/server-first/cluster-client'

const DEFAULT_WORKER_LABEL = 'Remote Worker'
const DOCKER_WORKER_BUILD_COMMAND =
  'docker build -f deploy/server-first/Dockerfile.worker -t mmp-worker:latest .'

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
  const t = useTranslate()
  const [label, setLabel] = useState(DEFAULT_WORKER_LABEL)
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
          label: label.trim() || DEFAULT_WORKER_LABEL,
          defaultLabels,
          singleUse
        })
        setCreated(result)
        void refreshSharedClusterOverview()
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : t('mmp.cluster.join.mintFailed', 'Failed to generate join token')
        )
      }
    })
  }, [label, labelsInput, singleUse, t])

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
      toast.success(
        t(
          'mmp.cluster.join.copiedSuccess',
          'Join command copied. Run it on the target machine to connect automatically.'
        )
      )
      window.setTimeout(() => setCopiedKey((current) => (current === kind ? null : current)), 2000)
    } catch {
      toast.error(
        t('mmp.cluster.join.copyError', 'Unable to write to clipboard. Please copy manually.')
      )
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle>
              {t('mmp.cluster.join.title', 'Join Cluster Node (Worker Probe)')}
            </DialogTitle>
            {typeof onlineNodeCount === 'number' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-2xs font-medium text-foreground tabular-nums">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full border border-status-success bg-status-success"
                />
                <span>
                  {t('mmp.cluster.join.onlineCount', '{{count}} online', {
                    count: onlineNodeCount
                  })}
                </span>
              </span>
            ) : null}
          </div>
          <DialogDescription>
            {t(
              'mmp.cluster.join.description',
              'Run one command on any macOS / Linux host or container. The probe connects outbound over an encrypted tunnel to Master and reports telemetry and installed Agent CLIs without SSH or inbound ports.'
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-join-label">
                {t('mmp.cluster.join.tokenLabel', 'Token note')}
              </label>
              <Input
                id="mmp-join-label"
                density="compact"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t(
                  'mmp.cluster.join.tokenLabelPlaceholder',
                  'e.g. GPU Server / Mac Studio'
                )}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="mmp-join-tags">
                {t('mmp.cluster.join.tagsLabel', 'Scheduling labels (comma-separated, optional)')}
              </label>
              <Input
                id="mmp-join-tags"
                density="compact"
                value={labelsInput}
                onChange={(e) => setLabelsInput(e.target.value)}
                placeholder={t('mmp.cluster.join.tagsPlaceholder', 'e.g. gpu,mac,home')}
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
                {t('mmp.cluster.join.singleUse', 'Single-use token (revoked after one join)')}
              </label>
            </div>
            <button
              type="button"
              disabled={creating}
              onClick={() => void mintToken()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
            >
              <RefreshCw className={cn('size-3.5', creating && 'animate-spin')} />
              <span>{t('mmp.cluster.join.regenerate', 'Regenerate command')}</span>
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
                  {t('mmp.cluster.join.hostTab', 'Host one-liner (recommended)')}
                </TabsTrigger>
                <TabsTrigger value="docker">
                  <Container className="size-3.5" />
                  {t('mmp.cluster.join.dockerTab', 'Docker container')}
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
                            <span>{t('mmp.common.copied', 'Copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="size-3.5" />
                            <span>{t('mmp.common.copy', 'Copy')}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'mmp.cluster.join.hostHint',
                      'Reuses host-installed Claude / Codex / Agy, Git credentials, and GPU. Supports remote Agent CLI provisioning and 1-click probe self-updates.'
                    )}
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
                            <span>{t('mmp.common.copied', 'Copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="size-3.5" />
                            <span>{t('mmp.common.copy', 'Copy')}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'mmp.cluster.join.dockerHintPrefix',
                      'Ideal for Linux servers or isolated compute nodes. Build the image first with'
                    )}{' '}
                    <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-2xs text-foreground">
                      {DOCKER_WORKER_BUILD_COMMAND}
                    </code>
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
