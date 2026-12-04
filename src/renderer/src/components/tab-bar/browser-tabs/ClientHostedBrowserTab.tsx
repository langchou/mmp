import { Laptop, Loader2, X } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { TabHoverCard } from '../strip/TabHoverCard'
import { useTranslate } from '@/i18n/use-translate'
import type { ClientHostedBrowserRow } from '../../../../../shared/browser/client-hosting/client-hosted-browser-rows'
import {
  ACTIVE_TAB_INDICATOR_CLASSES,
  getTabRootStateClasses,
  getTabStripBorderClasses
} from '../strip/drop-indicator'
import {
  describeClientHostedBrowserRowHost,
  getClientHostedBrowserRowLabel
} from './client-hosted-browser-row-label'
import { preventMiddleButtonDefault } from '../strip/middle-button-default-guard'
import { TAB_LABEL_WIDTH_CLASSES } from '../strip/tab-width-rules'
import { useTabStripSlotProps } from '../strip/use-tab-strip-slot-props'

/** Paired-client pages have no unified tab: expose presence and close without persisted ordering, pinning or drag actions. */
export default function ClientHostedBrowserTab({
  row,
  isActive,
  hasTabsToRight,
  onActivate,
  onClose,
  includeTopTabBorder = true
}: {
  row: ClientHostedBrowserRow
  isActive: boolean
  hasTabsToRight: boolean
  onActivate: () => void
  onClose: () => void
  includeTopTabBorder?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const slotProps = useTabStripSlotProps(row.browserPageId, isActive)
  const loading = row.loading && !row.hostAbsent
  const PageIcon = loading ? Loader2 : Laptop
  const label = getClientHostedBrowserRowLabel(row, t)
  const hostDescription = describeClientHostedBrowserRowHost(row, t)

  return (
    <div {...slotProps}>
      <TabHoverCard
        title={label}
        programName={t('tabHoverCard.browser', 'Browser')}
        icon={<Laptop className="size-4" />}
        description={hostDescription}
      >
        <div
          data-client-hosted-browser-row-id={row.browserPageId}
          className={cn(
            'group relative flex h-7 w-full cursor-pointer items-center gap-1 px-2.5 text-xs font-medium select-none outline-none focus:outline-none focus-visible:outline-none',
            getTabStripBorderClasses(hasTabsToRight, { includeTopBorder: includeTopTabBorder }),
            getTabRootStateClasses(isActive)
          )}
          onPointerDown={onActivate}
          onMouseDown={(event) => {
            if (event.button === 1) {
              event.preventDefault()
            }
          }}
          onMouseUp={preventMiddleButtonDefault}
          onAuxClick={(event) => {
            if (event.button === 1) {
              event.preventDefault()
              event.stopPropagation()
              onClose()
            }
          }}
        >
          {isActive && <span className={ACTIVE_TAB_INDICATOR_CLASSES} aria-hidden />}
          <PageIcon
            className={cn(
              'size-3 shrink-0',
              loading && 'motion-safe:animate-spin',
              row.hostAbsent ? 'text-muted-foreground' : 'text-foreground'
            )}
            aria-hidden
          />
          <span className={TAB_LABEL_WIDTH_CLASSES}>{label}</span>
          <button
            type="button"
            aria-label={t('browser.clientHosted.hostRowClose', 'Close hosted page')}
            className={cn(
              'flex size-4 shrink-0 items-center justify-center rounded-full transition-colors',
              isActive
                ? 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                : 'text-transparent group-hover:text-muted-foreground hover:!bg-secondary hover:!text-foreground'
            )}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              onClose()
            }}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </TabHoverCard>
    </div>
  )
}
