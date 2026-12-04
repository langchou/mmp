import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { BotTemplate } from '../../../../../shared/bots/bot-templates'
import { botTemplateWord } from '../../../../../shared/bots/bot-template-text'
import { BotTemplateNeedsSetupBadge } from './BotTemplateDetail'
import { BotTemplateMascot } from './BotTemplateMascot'

export function BotTemplateRow({
  template,
  current,
  onSelect,
  onUse,
  rowRef
}: {
  template: BotTemplate
  current: boolean
  onSelect: () => void
  onUse: () => void
  rowRef?: (element: HTMLDivElement | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const name = botTemplateWord(template, 'name', t)
  return (
    <div
      ref={rowRef}
      role="option"
      aria-selected={current}
      data-current={current}
      tabIndex={-1}
      onClick={onSelect}
      onDoubleClick={onUse}
      className={cn(
        'group -mx-2 flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors outline-none hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-ring',
        current && 'border border-border bg-accent hover:bg-accent'
      )}
    >
      <BotTemplateMascot template={template} className="size-8 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-sm font-medium text-foreground">{name}</span>
          {template.needsSetup ? <BotTemplateNeedsSetupBadge /> : null}
        </span>
        <p className="truncate text-xs leading-5 text-muted-foreground">
          {botTemplateWord(template, 'line', t)}
        </p>
      </div>
      <button
        type="button"
        tabIndex={current ? 0 : -1}
        aria-label={t('bots.templates.useNamed', 'Use {{name}}', { name })}
        className={cn(
          'inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full border border-border bg-secondary/80 px-3 text-xs font-medium text-foreground transition-colors hover:bg-primary hover:text-primary-foreground',
          !current && 'invisible group-focus-within:visible group-hover:visible'
        )}
        onClick={(event) => {
          event.stopPropagation()
          onUse()
        }}
      >
        {t('bots.templates.use', 'Use')}
      </button>
    </div>
  )
}
