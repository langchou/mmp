import React, { useState } from 'react'
import { Pause } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { updateBot } from '@/lib/bot-catalog'
import type { Bot } from '../../../../shared/bot-types'
import { botErrorMessage } from './bot-presentation'

/** Across the top of a paused bot's page until it is resumed. */
export function BotPausedBanner({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const [resuming, setResuming] = useState(false)
  const resume = (): void => {
    setResuming(true)
    void updateBot(bot, { paused: false }).then(
      () => setResuming(false),
      (error: unknown) => {
        toast.error(botErrorMessage(error))
        setResuming(false)
      }
    )
  }
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-2.5 border-b border-status-warning-border bg-status-warning-background py-1.5 pr-3 pl-3.5 text-xs"
    >
      <Pause className="size-4 shrink-0 text-status-warning" aria-hidden="true" />
      <p className="min-w-0 flex-1 font-medium text-foreground">
        {t('bots.paused.banner', 'Paused. Nothing runs for you until you turn it back on.')}
      </p>
      <button
        type="button"
        disabled={resuming}
        onClick={resume}
        className="inline-flex h-6 cursor-pointer items-center rounded-full border border-border bg-secondary/80 px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
      >
        {t('bots.paused.resume', 'Resume')}
      </button>
    </div>
  )
}
