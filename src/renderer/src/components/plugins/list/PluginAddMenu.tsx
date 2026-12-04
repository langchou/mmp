import { ChevronDown, Folder, GitBranch, Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { RAIL_PAGE_HIDE_NARROW } from '@/components/rail-page/RailPageHeader'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '../../ui/dropdown-menu'

/** The rare ways to add a plugin outside the catalog: a folder or a Git URL. */
export function PluginAddMenu({
  disabled,
  onChoose,
  railPage = false
}: {
  disabled: boolean
  onChoose: (kind: 'local-path' | 'git') => void
  /** Rail page header sizing; the label hides when the page is narrow. */
  railPage?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('auto.components.settings.PluginAddMenu.add', 'Add plugin')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={label}
          className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
        >
          <Plus className="size-3.5" />
          {railPage ? <span className={RAIL_PAGE_HIDE_NARROW}>{label}</span> : label}
          <ChevronDown className="size-3.5 opacity-80" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => onChoose('local-path')}>
          <Folder />
          {t('auto.components.settings.PluginAddMenu.folder', 'From a folder…')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onChoose('git')}>
          <GitBranch />
          {t('auto.components.settings.PluginAddMenu.git', 'From a Git URL…')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
