import type { JSX } from 'react'
import { Bot, Plus } from 'lucide-react'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { HideSidebarMenu } from '@/components/sidebar/chrome/sidebar-nav-controls'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'

/** The Bots section before the first bot: Smoked Obsidian Bento mini-card with brushed-silver emblem and capsule actions. */
export function SidebarBotsEmptyState({ onNewBot }: { onNewBot: () => void }): JSX.Element {
  const t = useTranslate()
  const updateSettings = useAppStore((s) => s.updateSettings)
  const hideCard = (): void => {
    void updateSettings({ botsOnboardingCardHidden: true })
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="mmp-bento-card mx-2 rounded-2xl border border-border bg-card p-3">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="mmp-silver-emblem flex size-7 shrink-0 items-center justify-center rounded-lg"
            >
              <Bot className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1 truncate text-xs leading-tight font-semibold tracking-tight text-foreground">
              {t('bots.section.emptyCardTitle', 'Your AI teammate')}
            </div>
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-full border-2 border-status-success bg-status-success-background"
            />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onNewBot}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-primary px-2.5 text-2xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Plus className="size-3" />
              <span>{t('bots.section.newBot', 'New bot')}</span>
            </button>
            <button
              type="button"
              onClick={hideCard}
              className="inline-flex h-6 cursor-pointer items-center rounded-full border border-border bg-secondary/60 px-2.5 text-2xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {t('bots.section.emptySkip', 'Skip')}
            </button>
          </div>
        </div>
      </ContextMenuTrigger>
      <HideSidebarMenu onHide={hideCard} />
    </ContextMenu>
  )
}
