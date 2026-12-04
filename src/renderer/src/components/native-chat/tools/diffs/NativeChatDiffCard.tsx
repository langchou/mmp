import { FilePlus2, FileMinus2, FilePen } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatToolFileTarget } from '../lines/NativeChatToolFileTarget'
import { nativeChatToolRowVerb } from '../lines/native-chat-tool-line-label'
import {
  nativeChatEditFileBaseName,
  type NativeChatEditFile
} from '../../../../../../shared/native-chat/tools/native-chat-edit-model'

function VerbIcon({ kind }: { kind: NativeChatEditFile['changeKind'] }): React.JSX.Element {
  const className = 'size-3.5 shrink-0 text-chat-foreground-faint'
  if (kind === 'added') {
    return <FilePlus2 className={className} />
  }
  if (kind === 'deleted') {
    return <FileMinus2 className={className} />
  }
  return <FilePen className={className} />
}

/** Concise one-line file modification summary without raw code diff hunks. */
export function NativeChatDiffCard({
  file
}: {
  file: NativeChatEditFile
  revealSignal?: number
  onReveal?: (element: HTMLElement) => void
  disclosureKey?: string
  initialOpen?: boolean
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <div className="my-0.5 flex min-h-6.5 min-w-0 items-center gap-2 rounded-lg px-1.5 font-sans text-sm">
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
        <VerbIcon kind={file.changeKind} />
      </span>
      <span className="shrink-0 text-chat-foreground-faint">
        {nativeChatToolRowVerb(file.changeKind, t)}
      </span>
      {file.oldPath ? (
        <>
          <span
            className="min-w-0 truncate text-chat-foreground-faint line-through"
            title={file.oldPath}
            aria-hidden="true"
          >
            {nativeChatEditFileBaseName(file.oldPath)}
          </span>
          <span className="sr-only">{file.oldPath}</span>
          <span className="shrink-0 text-chat-foreground-faint">→</span>
        </>
      ) : null}
      <NativeChatToolFileTarget
        path={file.path}
        label={nativeChatEditFileBaseName(file.path)}
        className="min-w-0 truncate text-chat-foreground"
        openable={file.changeKind !== 'deleted'}
      />
    </div>
  )
}
