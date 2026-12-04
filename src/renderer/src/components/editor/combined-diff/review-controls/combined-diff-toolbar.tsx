import type React from 'react'
import { PanelLeftOpen, Space, WrapText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { editorViewTab } from '@/store/slices/editor/tabs/editor-view-placement'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type { DiffComment } from '../../../../../../shared/file-review/diff-comment-types'
import type { DiffCommentOwner } from '@/store/slices/diff-comments/diff-comment-owner'
import { DiffNotesSendMenu } from '../../diff/review/DiffNotesSendMenu'
import { SendNotesSlot } from '../../review-note-delivery/SendNotesButton'

function changedFilesSummary(
  count: number,
  baseRef: string | null,
  compareRef: string | null,
  t: Translate = translate
): string {
  if (baseRef !== null) {
    return t(
      'auto.components.editor.CombinedDiffViewer.changedFilesVs',
      '{{count}} changed files vs {{baseRef}}',
      { count, baseRef, defaultValue_one: '{{count}} changed file vs {{baseRef}}' }
    )
  }
  if (compareRef !== null) {
    return t(
      'auto.components.editor.CombinedDiffViewer.changedFilesIn',
      '{{count}} changed files in {{compareRef}}',
      { count, compareRef, defaultValue_one: '{{count}} changed file in {{compareRef}}' }
    )
  }
  return t('auto.components.editor.CombinedDiffViewer.changedFiles', '{{count}} changed files', {
    count,
    defaultValue_one: '{{count}} changed file'
  })
}

export function CombinedDiffToolbar({
  activeGroupId,
  allSectionsCollapsed,
  branchCompare,
  commitCompare,
  commentOwner,
  diffCommentsForWorktree,
  diffShowWhitespace,
  diffWordWrap,
  file,
  viewStateScopeId,
  fileTreeCollapsed,
  isAllMode,
  isBranchMode,
  isCommitMode,
  onOpenAlternateDiff,
  onShowFileTree,
  sectionCount,
  setAllSectionsCollapsed,
  sideBySide,
  toggleDiffShowWhitespace,
  toggleDiffWordWrap,
  toggleSideBySide
}: {
  activeGroupId: string | undefined
  allSectionsCollapsed: boolean
  branchCompare: NonNullable<OpenFile['branchCompare']> | null
  commitCompare: NonNullable<OpenFile['commitCompare']> | null
  commentOwner: DiffCommentOwner | null
  diffCommentsForWorktree: DiffComment[]
  diffShowWhitespace: boolean | undefined
  diffWordWrap: boolean | undefined
  file: OpenFile
  viewStateScopeId?: string
  fileTreeCollapsed: boolean
  isAllMode: boolean
  isBranchMode: boolean
  isCommitMode: boolean
  onOpenAlternateDiff: () => void
  onShowFileTree: () => void
  sectionCount: number
  setAllSectionsCollapsed: (collapsed: boolean) => void
  sideBySide: boolean
  toggleDiffShowWhitespace: () => void
  toggleDiffWordWrap: () => void
  toggleSideBySide: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const openRequestTabId = useAppStore((s) => editorViewTab(s, file.id, viewStateScopeId)?.id)
  const hasSections = sectionCount > 0
  const summary = changedFilesSummary(
    sectionCount,
    (isAllMode || isBranchMode) && branchCompare ? branchCompare.baseRef : null,
    isCommitMode && commitCompare ? commitCompare.compareRef : null,
    t
  )
  return (
    <div
      className={cn(
        'shrink-0 items-center justify-between gap-3 border-b border-border/70 bg-background px-4 py-2',
        hasSections ? 'flex' : 'hidden has-[[data-send-notes-slot]_button]:flex'
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {hasSections && fileTreeCollapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="icon-xs-round"
                aria-label={t(
                  'auto.components.editor.CombinedDiffViewer.b6c3b84476',
                  'Show file tree'
                )}
                onClick={onShowFileTree}
              >
                <PanelLeftOpen className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('auto.components.editor.CombinedDiffViewer.b6c3b84476', 'Show file tree')}
            </TooltipContent>
          </Tooltip>
        )}
        <span
          className="min-w-0 truncate text-xs font-medium text-muted-foreground"
          title={summary}
        >
          {summary}
        </span>
        <SendNotesSlot className="ml-1">
          <DiffNotesSendMenu
            owner={commentOwner}
            worktreeId={file.worktreeId}
            groupId={activeGroupId ?? file.worktreeId}
            comments={diffCommentsForWorktree}
            align="start"
            batch={{ flush: hasSections }}
            openRequestTabId={openRequestTabId}
          />
        </SendNotesSlot>
      </div>
      <div className={hasSections ? 'flex shrink-0 items-center gap-1.5' : 'hidden'}>
        {file.combinedAlternate && (
          <button
            type="button"
            className="inline-flex h-6.5 items-center rounded-full border border-border/70 bg-secondary/60 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={onOpenAlternateDiff}
          >
            {file.combinedAlternate.source === 'combined-branch'
              ? t('auto.components.editor.CombinedDiffViewer.3d909843bb', 'Open Branch Diff')
              : t('auto.components.editor.CombinedDiffViewer.982d14bfa5', 'Open All Changes')}
          </button>
        )}
        <button
          type="button"
          className="inline-flex h-6.5 items-center rounded-full border border-border/70 bg-secondary/60 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          onClick={() => setAllSectionsCollapsed(!allSectionsCollapsed)}
        >
          {allSectionsCollapsed
            ? t('auto.components.editor.CombinedDiffViewer.19c45cfdc0', 'Expand All')
            : t('auto.components.editor.CombinedDiffViewer.ea08dae15b', 'Collapse All')}
        </button>
        <button
          type="button"
          className="inline-flex h-6.5 min-w-22 items-center justify-center rounded-full border border-border/70 bg-secondary/60 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          onClick={toggleSideBySide}
        >
          {sideBySide
            ? t('auto.components.editor.CombinedDiffViewer.f786fd54e1', 'Inline')
            : t('auto.components.editor.CombinedDiffViewer.ec5053c7f5', 'Side by Side')}
        </button>
        <button
          type="button"
          className={cn(
            'inline-flex h-6.5 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors hover:text-foreground',
            diffWordWrap === true
              ? 'border-border bg-accent text-foreground shadow-xs'
              : 'border-border/70 bg-secondary/60 text-muted-foreground hover:bg-accent'
          )}
          onClick={toggleDiffWordWrap}
          aria-pressed={diffWordWrap === true}
        >
          <WrapText className="size-3.5" />
          {diffWordWrap === true
            ? t('auto.components.editor.CombinedDiffViewer.a4420ca1f7', 'Wrap On')
            : t('auto.components.editor.CombinedDiffViewer.dde325ddfe', 'Wrap Off')}
        </button>
        <button
          type="button"
          className={cn(
            'inline-flex h-6.5 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors hover:text-foreground',
            diffShowWhitespace === true
              ? 'border-border bg-accent text-foreground shadow-xs'
              : 'border-border/70 bg-secondary/60 text-muted-foreground hover:bg-accent'
          )}
          onClick={toggleDiffShowWhitespace}
          aria-pressed={diffShowWhitespace === true}
        >
          <Space className="size-3.5" />
          {diffShowWhitespace === true
            ? t('auto.components.editor.CombinedDiffViewer.2e91bc89d1', 'Whitespace On')
            : t('auto.components.editor.CombinedDiffViewer.2bf19c54ad', 'Whitespace Off')}
        </button>
      </div>
    </div>
  )
}
