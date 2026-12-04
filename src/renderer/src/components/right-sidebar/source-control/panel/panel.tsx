import { memo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { SourceControlPanelReady } from './panel-ready'
import { useSourceControlPanelModel } from './use-panel-model'

export const SourceControlPanel = memo(function SourceControlPanel() {
  const t = useTranslate()
  useUiLanguageRevision()
  const model = useSourceControlPanelModel()
  const { activeRepo, activeWorktree, isFolder, worktreePath } = model

  if (!activeWorktree || !activeRepo || !worktreePath) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <div className="mmp-bento-card w-full max-w-68 px-5 py-7 text-center text-xs text-muted-foreground">
          {t(
            'auto.components.right.sidebar.SourceControl.c07b236287',
            'Select a workspace to view changes'
          )}
        </div>
      </div>
    )
  }
  if (isFolder) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <div className="mmp-bento-card w-full max-w-68 px-5 py-7 text-center text-xs text-muted-foreground">
          {t(
            'auto.components.right.sidebar.SourceControl.e131cd7128',
            'Source Control is only available for Git repositories'
          )}
        </div>
      </div>
    )
  }

  return (
    <SourceControlPanelReady
      activeRepo={activeRepo}
      activeWorktree={activeWorktree}
      currentWorktreeId={activeWorktree.id}
      model={model}
      worktreePath={worktreePath}
    />
  )
})
