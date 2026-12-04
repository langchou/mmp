import type React from 'react'
import { useCallback, useRef, useState } from 'react'
import { basename } from '@/lib/path'
import { renameFileOnDisk } from '@/lib/editor/file-operations/rename-file'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { getUntitledFileRoot } from '@/components/editor/panel/untitled-rename/untitled-file-rename-path'
import { editorTabDocumentFolderAccess } from '@/lib/files/access/local-file-access'
import { useAppStore } from '@/store/index'
import type { OpenFile } from '@/store/slices/editor/types/open-file'

export function useEditorFileTabRename(
  file: OpenFile & { tabId?: string },
  worktreePathHint: string | null
): {
  canRename: boolean
  isRenaming: boolean
  openRenameInput: () => void
  commitRename: () => void
  setRenameInputElement: (input: HTMLInputElement | null) => void
  handleRenameKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
} {
  const [isRenaming, setIsRenaming] = useState(false)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const renameFocusFrameRef = useRef<number | null>(null)
  // Escape unmounts the input and triggers focusout; suppress that trailing blur so cancel cannot commit.
  const renameCancelledRef = useRef(false)
  // Rename only concrete editable files; virtual/diff/conflict views and agent-owned read-only artifacts cannot safely move.
  const canRename = file.mode === 'edit' && !file.diffSource && !file.conflict && !file.readOnly

  const openRenameInput = (): void => {
    if (!canRename) {
      return
    }
    renameCancelledRef.current = false
    setIsRenaming(true)
  }

  const commitRename = (): void => {
    if (renameCancelledRef.current) {
      setIsRenaming(false)
      return
    }
    const input = renameInputRef.current
    if (!input) {
      setIsRenaming(false)
      return
    }
    const newName = input.value.trim()
    // Consume Enter’s trailing blur so one action cannot rename twice against the old path.
    renameCancelledRef.current = true
    setIsRenaming(false)
    const oldName = basename(file.filePath)
    if (!newName || newName === oldName) {
      return
    }
    const worktreePath = getUntitledFileRoot(file, worktreePathHint)
    void renameFileOnDisk({
      oldPath: file.filePath,
      newName,
      worktreeId: file.worktreeId,
      worktreePath,
      // Why: a file opened outside every project may be renamed to any path, wherever it lives.
      documentScoped: editorTabDocumentFolderAccess(useAppStore.getState(), file) !== undefined
    })
  }

  const setRenameInputElement = useCallback(
    (input: HTMLInputElement | null) => {
      if (renameFocusFrameRef.current !== null) {
        cancelAnimationFrame(renameFocusFrameRef.current)
        renameFocusFrameRef.current = null
      }
      renameInputRef.current = input
      if (!input) {
        return
      }
      // Wait for the input’s tab layout before focusing and selecting its text.
      renameFocusFrameRef.current = requestAnimationFrame(() => {
        renameFocusFrameRef.current = null
        if (renameInputRef.current !== input) {
          return
        }
        input.focus()
        const name = basename(file.filePath)
        const dotIndex = name.lastIndexOf('.')
        if (dotIndex > 0) {
          input.setSelectionRange(0, dotIndex)
        } else {
          input.select()
        }
      })
    },
    [file.filePath]
  )

  const handleRenameKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    // IME candidate confirmation must not commit the rename.
    if (isImeCompositionKeyDown(event)) {
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      commitRename()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      renameCancelledRef.current = true
      setIsRenaming(false)
    }
  }

  return {
    canRename,
    isRenaming,
    openRenameInput,
    commitRename,
    setRenameInputElement,
    handleRenameKeyDown
  }
}
