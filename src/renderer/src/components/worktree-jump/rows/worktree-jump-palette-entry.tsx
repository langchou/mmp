import { WorktreeJumpPaletteTaskRow } from '../tasks/worktree-jump-palette-task-row'
import type React from 'react'
import { LayoutTemplate, Search } from 'lucide-react'
import { flushSync } from 'react-dom'
import { CommandItem } from '@/components/ui/command'
import { PaletteCreateWorktreeRow } from '@/components/cmd-j/PaletteCreateWorktreeRow'
import type { PaletteListEntry } from '../worktree-jump-palette-model'
import type { WorktreeJumpPaletteController } from '../use-worktree-jump-palette-controller'
import { WorktreeJumpPaletteWorktreeRow } from './worktree-jump-palette-worktree-row'
import {
  WorktreeJumpPaletteActionRow,
  WorktreeJumpPaletteProjectRow
} from './worktree-jump-palette-project-action-rows'
import { WorktreeJumpPaletteWorkspaceTabRow } from './worktree-jump-palette-workspace-tab-row'
import {
  WorktreeJumpPaletteBrowserRow,
  WorktreeJumpPaletteSimulatorRow
} from './worktree-jump-palette-browser-simulator-rows'
import { useTranslate } from '@/i18n/use-translate'
import { WorktreeJumpPaletteExtraRow } from './worktree-jump-palette-extra-row'

export function WorktreeJumpPaletteEntry({
  entry,
  renderKey,
  controller
}: {
  entry: PaletteListEntry
  renderKey: string
  controller: WorktreeJumpPaletteController
}): React.JSX.Element {
  const t = useTranslate()
  if (entry.type === 'section-header') {
    return (
      <div className="mx-0.5 mt-3 mb-1 px-3 text-2xs font-medium tracking-wider text-muted-foreground/70 uppercase">
        {entry.label}
      </div>
    )
  }
  if (entry.type === 'bot-scope-action') {
    const Icon = entry.action === 'browse-templates' ? LayoutTemplate : Search
    return (
      <CommandItem
        value={renderKey}
        onSelect={() => controller.handleSelectItem(entry)}
        shape="palette-row"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-5 w-4 shrink-0 items-center justify-center">
            <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </div>
          <span className="min-w-0 truncate text-xs text-foreground">{entry.label}</span>
        </div>
      </CommandItem>
    )
  }
  if (entry.type === 'hint') {
    return (
      <CommandItem
        value={renderKey}
        density="workspace"
        onSelect={() => {
          const previousIndex = controller.selectionItemIds.indexOf(renderKey)
          flushSync(() => entry.onSeeMore?.())
          const expandedItemId = Array.from(
            controller.listRef.current?.querySelectorAll<HTMLElement>('[cmdk-item]') ?? []
          )[previousIndex]?.getAttribute('data-value')
          if (expandedItemId) {
            controller.setSelectedItemId(expandedItemId)
          }
          controller.inputRef.current?.focus()
        }}
        className="group mx-0.5 mt-1 min-h-0"
      >
        <span className="truncate text-muted-foreground">{entry.label}</span>
        {entry.onSeeMore ? (
          <span className="ml-auto inline-flex h-6 shrink-0 items-center rounded-full border border-border bg-secondary/70 px-2.5 text-xs font-medium text-foreground">
            {t('worktreeJumpPalette.seeMore', 'See more')}
          </span>
        ) : null}
      </CommandItem>
    )
  }
  if (entry.type === 'create-worktree') {
    const linearPreview = controller.currentLinearIssuePreview
    return (
      <PaletteCreateWorktreeRow
        className="mt-1"
        createWorktreeName={controller.createWorktreeName}
        linearIdentifier={controller.linearIssueUrlIntent?.identifier ?? null}
        linearIssue={linearPreview?.issue ?? null}
        linearPending={controller.linearIssueUrlIntent !== null && linearPreview?.loading !== false}
        showLinearLoadingFeedback={controller.showLinearLoadingFeedback}
        taskUrlPreview={controller.taskUrlCreatePreview}
        onSelect={controller.handleCreateWorktree}
      />
    )
  }
  if (entry.type === 'worktree') {
    return (
      <WorktreeJumpPaletteWorktreeRow entry={entry} renderKey={renderKey} controller={controller} />
    )
  }
  if (entry.type === 'task') {
    return (
      <WorktreeJumpPaletteTaskRow entry={entry} renderKey={renderKey} controller={controller} />
    )
  }
  if (entry.type === 'project-target') {
    return (
      <WorktreeJumpPaletteProjectRow entry={entry} renderKey={renderKey} controller={controller} />
    )
  }
  if (entry.type === 'settings' || entry.type === 'quick-action') {
    return (
      <WorktreeJumpPaletteActionRow entry={entry} renderKey={renderKey} controller={controller} />
    )
  }
  if (entry.type === 'workspace-tab') {
    return (
      <WorktreeJumpPaletteWorkspaceTabRow
        entry={entry}
        renderKey={renderKey}
        controller={controller}
      />
    )
  }
  if (entry.type === 'extra') {
    return (
      <WorktreeJumpPaletteExtraRow entry={entry} renderKey={renderKey} controller={controller} />
    )
  }
  if (entry.type === 'simulator-tab') {
    return (
      <WorktreeJumpPaletteSimulatorRow
        entry={entry}
        renderKey={renderKey}
        controller={controller}
      />
    )
  }
  return (
    <WorktreeJumpPaletteBrowserRow entry={entry} renderKey={renderKey} controller={controller} />
  )
}
