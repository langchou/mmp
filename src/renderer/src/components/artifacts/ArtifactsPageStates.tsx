import { ArrowRight, Files, Loader2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { OrcaSignInButton, OrcaSignInWaitNotice } from '../orca-profiles/OrcaSignInProgress'

export function ArtifactsPageErrorBanner({
  error,
  loading,
  onRetry
}: {
  error: string
  loading: boolean
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="alert"
      className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/10 px-(--rail-page-gutter) py-2"
    >
      <p className="min-w-0 flex-1 text-xs text-destructive">{error}</p>
      <button
        type="button"
        disabled={loading}
        onClick={onRetry}
        className="inline-flex h-7 cursor-pointer items-center rounded-full border border-border bg-secondary/70 px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
      >
        {t('auto.components.artifacts.ArtifactsPage.retry', 'Retry')}
      </button>
    </div>
  )
}

export function ArtifactsPageAuthState({
  needsReconnect,
  configured,
  onOpenAccountSettings
}: {
  needsReconnect: boolean
  configured: boolean
  onOpenAccountSettings: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mmp-bento-card mx-(--rail-page-gutter) my-6 flex min-h-72 flex-col items-center justify-center gap-3.5 rounded-2xl border border-border bg-card px-6 py-12 text-center">
      <div className="mmp-silver-emblem flex size-12 items-center justify-center rounded-xl">
        <Files className="size-5" />
      </div>
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-foreground">
          {needsReconnect
            ? t('auto.components.artifacts.ArtifactsPage.reconnectHeading', 'Sign in to Orca again')
            : t(
                'auto.components.artifacts.ArtifactsPage.shareSignInHeading',
                'Sign in to share artifacts'
              )}
        </h2>
        <p className="max-w-sm text-xs leading-5 text-muted-foreground">
          {needsReconnect
            ? t(
                'auto.components.artifacts.ArtifactsPage.reconnectCopy',
                'Sign in again to view and manage the artifacts shared through your account.'
              )
            : t(
                'auto.components.artifacts.ArtifactsPage.shareSignInCopy',
                'Use your Orca account to upload artifacts and manage their public links.'
              )}
        </p>
      </div>
      {configured ? (
        <>
          <OrcaSignInButton size="sm">
            {needsReconnect
              ? t('auto.components.artifacts.ArtifactsPage.signInAgainAction', 'Sign in again')
              : t('auto.components.artifacts.ArtifactsPage.signIn', 'Sign in to Orca')}
          </OrcaSignInButton>
          <OrcaSignInWaitNotice className="justify-center" />
        </>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <p className="max-w-sm text-xs leading-5 text-muted-foreground">
            {t(
              'auto.components.artifacts.ArtifactsPage.unconfiguredCopy',
              'Orca account sign-in is not configured on this machine yet.'
            )}
          </p>
          <button
            type="button"
            onClick={onOpenAccountSettings}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90"
          >
            {t(
              'auto.components.artifacts.ArtifactsPage.openAccountSettings',
              'Open account settings'
            )}
            <ArrowRight className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}

export function ArtifactsPageEmptyState({
  hasMore,
  loadingMore,
  publishingBlocked,
  publishingBlockedByTeam,
  onLoadMore,
  onOpenArtifactsSettings
}: {
  hasMore: boolean
  loadingMore: boolean
  publishingBlocked: boolean
  publishingBlockedByTeam: boolean
  onLoadMore: () => void
  onOpenArtifactsSettings: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mmp-bento-card mx-(--rail-page-gutter) my-6 flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card px-6 py-14 text-center">
      <div className="mmp-silver-emblem flex size-12 items-center justify-center rounded-xl">
        <Files className="size-5" />
      </div>
      <h2 className="text-sm font-semibold text-foreground">
        {hasMore
          ? t(
              'auto.components.artifacts.ArtifactsPage.moreAvailable',
              'More artifacts are available'
            )
          : publishingBlocked || publishingBlockedByTeam
            ? t('auto.components.artifacts.ArtifactsPage.publishingOff', 'Publishing is turned off')
            : t('auto.components.artifacts.ArtifactsPage.empty', 'No shared artifacts')}
      </h2>
      <p className="max-w-sm text-xs leading-5 text-muted-foreground">
        {hasMore
          ? t(
              'auto.components.artifacts.ArtifactsPage.moreAvailableCopy',
              'Load the next page to continue.'
            )
          : publishingBlockedByTeam
            ? t('settings.artifacts.teamDisabled', 'Artifact sharing is turned off by your team.')
            : publishingBlocked
              ? t(
                  'auto.components.artifacts.ArtifactsPage.publishingOffCopy',
                  'Nothing on this device can create a public artifact link yet. Allow publishing in Settings → Artifacts, then share from an open HTML or Markdown file or ask your agent.'
                )
              : t(
                  'auto.components.artifacts.ArtifactsPage.emptyCopy',
                  'Open an HTML or Markdown file and select Share as artifact, or ask your agent to share it.'
                )}
      </p>
      {!hasMore && publishingBlocked && !publishingBlockedByTeam ? (
        <button
          type="button"
          onClick={onOpenArtifactsSettings}
          className="mt-1 inline-flex h-8 cursor-pointer items-center rounded-full border border-border bg-secondary/70 px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent"
        >
          {t('auto.components.artifacts.ArtifactsPage.openArtifactsSettings', 'Artifact settings')}
        </button>
      ) : null}
      {hasMore ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={onLoadMore}
          className="mt-1 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
        >
          {loadingMore ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {t('auto.components.artifacts.ArtifactCollection.loadMore', 'Load more')}
        </button>
      ) : null}
    </div>
  )
}
