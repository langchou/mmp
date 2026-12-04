import React, { useCallback, useRef, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { getWorkspaceComposerInitialFocusTarget } from '@/lib/workspace/creation/workspace-composer-initial-focus'
import { useAppStore } from '@/store/index'
import { isServerFirstWebClient, useClusterOverview } from '@/web/server-first/cluster-client'
import { useMmpServerAuth } from '@/web/server-first/server-bootstrap'
import { ClusterComposerModeToggle } from './ClusterComposerModeToggle'
import { ClusterWorkspaceSchedulerPanel } from './ClusterWorkspaceSchedulerPanel'

const COMPOSER_MODE_STORAGE_KEY = 'mmp.cluster.composerMode.v1'

type ComposerMode = 'cluster' | 'classic'

type ClusterComposerDialogShellProps = {
  onClose: () => void
  renderClassic: (args: {
    headerAction: React.ReactNode
    isSubmissionCancelled: () => boolean
  }) => React.ReactNode
}

function readSavedComposerMode(): ComposerMode | null {
  try {
    const value = window.localStorage.getItem(COMPOSER_MODE_STORAGE_KEY)
    return value === 'cluster' || value === 'classic' ? value : null
  } catch {
    return null
  }
}

function saveComposerMode(next: ComposerMode): void {
  try {
    window.localStorage.setItem(COMPOSER_MODE_STORAGE_KEY, next)
  } catch {
    // Ignore storage errors in restricted browser contexts.
  }
}

function createCancellationToken(): { cancel: () => void; isCancelled: () => boolean } {
  let cancelled = false
  return {
    cancel: () => {
      cancelled = true
    },
    isCancelled: () => cancelled
  }
}

export function ClusterComposerDialogShell({
  onClose,
  renderClassic
}: ClusterComposerDialogShellProps): React.JSX.Element {
  const t = useTranslate()
  const dialogRef = useRef<HTMLDivElement>(null)
  const [cancellation] = useState(createCancellationToken)
  const handleDismiss = useCallback(() => {
    cancellation.cancel()
    onClose()
  }, [cancellation, onClose])
  const isSubmissionCancelled = cancellation.isCancelled

  const serverAuth = useMmpServerAuth()
  const isClusterWebMode = Boolean(serverAuth?.status?.enabled) && isServerFirstWebClient()
  const { overview } = useClusterOverview({ enabled: isClusterWebMode, pollIntervalMs: 8_000 })
  const hasRepos = useAppStore((s) => s.repos.length > 0)
  const [savedMode, setSavedMode] = useState<ComposerMode | null>(readSavedComposerMode)

  const hasClusterAssets =
    (overview?.projects.length ?? 0) > 0 ||
    (overview?.nodes.some((node) => node.kind === 'probe-worker' && node.status === 'online') ??
      false)
  const mode: ComposerMode =
    savedMode ?? (isClusterWebMode && (!hasRepos || hasClusterAssets) ? 'cluster' : 'classic')

  const handleModeChange = useCallback((next: ComposerMode) => {
    setSavedMode(next)
    saveComposerMode(next)
  }, [])

  const toggle = isClusterWebMode ? (
    <ClusterComposerModeToggle mode={mode} onModeChange={handleModeChange} />
  ) : null

  return (
    <Dialog open onOpenChange={(open) => !open && handleDismiss()}>
      <DialogContent
        ref={dialogRef}
        className="flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden sm:max-w-xl"
        onEscapeKeyDown={(event) => {
          if (dialogRef.current?.querySelector('[data-sparse-preset-editor]')) {
            event.preventDefault()
          }
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const content = event.currentTarget as HTMLElement
          getWorkspaceComposerInitialFocusTarget(content)?.focus({ preventScroll: true })
        }}
      >
        {isClusterWebMode && mode === 'cluster' ? (
          <>
            <DialogHeader>
              <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                <DialogTitle>
                  {t('mmp.cluster.composer.title', 'Create Cluster Workspace')}
                </DialogTitle>
                {toggle}
              </div>
              <DialogDescription className="sr-only">
                {t(
                  'mmp.cluster.composer.description',
                  'Automatically schedule onto the best cluster node and create an isolated Git worktree.'
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto pr-1">
              <ClusterWorkspaceSchedulerPanel
                onClose={onClose}
                onSwitchClassic={() => handleModeChange('classic')}
              />
            </div>
          </>
        ) : (
          renderClassic({ headerAction: toggle, isSubmissionCancelled })
        )}
      </DialogContent>
    </Dialog>
  )
}
