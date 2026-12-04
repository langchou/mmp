import React, { useState } from 'react'
import { ChevronDown, ChevronRight, KeyRound, Plus, ShieldOff } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import {
  refreshSharedClusterOverview,
  revokeClusterJoinToken,
  type ClusterJoinTokenSummary
} from '@/web/server-first/cluster-client'

type ClusterJoinTokensSectionProps = {
  tokens: readonly ClusterJoinTokenSummary[]
  onOpenJoinDialog: () => void
}

function formatExpiryClock(expiresAt: number): string {
  return new Date(expiresAt).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function ClusterJoinTokensSection({
  tokens,
  onOpenJoinDialog
}: ClusterJoinTokensSectionProps): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [expanded, setExpanded] = useState(true)
  const [revokingId, setRevokingId] = useState<string | null>(null)

  const handleRevoke = async (token: ClusterJoinTokenSummary) => {
    const confirmed = await confirm({
      title: t('mmp.cluster.tokens.revokeConfirmTitle', 'Revoke join token "{{label}}"?', {
        label: token.label
      }),
      description: t(
        'mmp.cluster.tokens.revokeConfirmDescription',
        'Hosts using this token will no longer be able to enroll. Already joined workers remain connected.'
      ),
      confirmLabel: t('mmp.cluster.tokens.revokeConfirmAction', 'Revoke token'),
      confirmVariant: 'destructive'
    })
    if (!confirmed) {
      return
    }
    setRevokingId(token.id)
    try {
      await revokeClusterJoinToken(token.id)
      toast.success(
        t('mmp.cluster.tokens.revokedSuccess', 'Revoked join token {{label}}', {
          label: token.label
        })
      )
      void refreshSharedClusterOverview()
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('mmp.cluster.tokens.revokeError', 'Failed to revoke join token')
      )
    } finally {
      setRevokingId(null)
    }
  }

  return (
    <section className="mmp-bento-card rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex cursor-pointer items-center gap-2 text-left text-sm font-semibold tracking-tight text-foreground transition-colors hover:text-foreground/85"
        >
          {expanded ? (
            <ChevronDown className="size-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-4 text-muted-foreground" />
          )}
          <KeyRound className="size-4 text-muted-foreground" />
          <span>{t('mmp.cluster.tokens.sectionTitle', 'Active Join Tokens')}</span>
          <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2 py-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
            {tokens.length}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenJoinDialog}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
        >
          <Plus className="size-3.5" />
          <span>{t('mmp.cluster.tokens.newToken', 'New Join Token')}</span>
        </button>
      </div>

      {expanded ? (
        <div className="mt-4">
          {tokens.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t(
                'mmp.cluster.tokens.empty',
                'No active join tokens. Generate a token to enroll a new worker host.'
              )}
            </p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {tokens.map((token) => (
                <div
                  key={token.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-foreground">
                        {token.label}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-border bg-secondary px-2 py-0.5 text-3xs text-muted-foreground">
                        {token.singleUse
                          ? t('mmp.cluster.tokens.singleUseBadge', 'Single-use')
                          : t('mmp.cluster.tokens.multiUseBadge', 'Reusable')}
                      </span>
                      {token.defaultLabels.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center rounded-full border border-border bg-accent px-2 py-0.5 text-3xs text-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
                      <span>
                        {t('mmp.cluster.tokens.usedCount', 'Used {{count}}x', {
                          count: token.usedCount
                        })}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t('mmp.cluster.tokens.expiresAt', 'Expires {{time}}', {
                          time: formatExpiryClock(token.expiresAt)
                        })}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={revokingId === token.id}
                    onClick={() => void handleRevoke(token)}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-border bg-secondary/60 px-2.5 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive disabled:pointer-events-none disabled:opacity-50"
                  >
                    <ShieldOff className="size-3" />
                    <span>{t('mmp.cluster.tokens.revoke', 'Revoke')}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  )
}
