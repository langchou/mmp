import { Circle, CircleCheck, CircleDot, ChevronRight, ListChecks } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import {
  diffNativeChatTaskLists,
  nativeChatCompletedTaskCount,
  nativeChatTaskChangeWords,
  nativeChatTaskLabel,
  type NativeChatTask,
  type NativeChatTaskChange,
  type NativeChatTaskList as TaskList
} from '../../../../../../shared/native-chat/input/task-lists/native-chat-task-list'

function statusLabel(task: NativeChatTask, t: Translate = translate): string {
  if (task.status === 'completed') {
    return t('components.native-chat.taskList.completed', 'Completed')
  }
  if (task.status === 'in_progress') {
    return t('components.native-chat.taskList.inProgress', 'In progress')
  }
  return t('components.native-chat.taskList.pending', 'Pending')
}

function changeLabel(change: NativeChatTaskChange, t: Translate = translate): string {
  const { key, task } = nativeChatTaskChangeWords(change)
  switch (key) {
    case 'added':
      return t('components.native-chat.taskList.added', 'Added {{task}}', { task })
    case 'removed':
      return t('components.native-chat.taskList.removed', 'Removed {{task}}', { task })
    case 'started':
      return t('components.native-chat.taskList.started', 'Started {{task}}', { task })
    case 'finished':
      return t('components.native-chat.taskList.finished', 'Completed {{task}}', { task })
    case 'reset':
      return t('components.native-chat.taskList.reset', 'Marked pending: {{task}}', {
        task
      })
    case 'updated':
      return t('components.native-chat.taskList.updated', 'Updated {{task}}', { task })
  }
}

function TaskRow({ task, label }: { task: NativeChatTask; label?: string }): React.JSX.Element {
  const t = useTranslate()
  const Icon =
    task.status === 'completed' ? CircleCheck : task.status === 'in_progress' ? CircleDot : Circle
  return (
    <li
      className={cn(
        'flex items-start gap-1.5',
        task.status === 'in_progress' && 'font-medium text-chat-foreground-strong'
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span className="sr-only">{statusLabel(task, t)}: </span>
      <span
        className={cn(
          'min-w-0 whitespace-pre-wrap break-words',
          !label && task.status === 'completed' && 'line-through'
        )}
      >
        {label ?? nativeChatTaskLabel(task)}
      </span>
    </li>
  )
}

function Checklist({ list }: { list: TaskList }): React.JSX.Element {
  const t = useTranslate()
  return list.tasks.length === 0 ? (
    <p className="text-xs">{t('components.native-chat.taskList.empty', 'No tasks')}</p>
  ) : (
    <ul aria-label={t('components.native-chat.taskList.title', 'Tasks')} className="space-y-1 py-1">
      {(() => {
        const seen = new Map<string, number>()
        return list.tasks.map((task) => {
          const count = (seen.get(task.content) ?? 0) + 1
          seen.set(task.content, count)
          return <TaskRow key={`${task.content}:${count}`} task={task} />
        })
      })()}
    </ul>
  )
}

function taskProgressLabel(completed: number, total: number, t: Translate = translate): string {
  return t(
    'components.native-chat.taskList.progress',
    '{{completed}} of {{count}} tasks completed',
    { completed, count: total, defaultValue_one: '{{completed}} of {{count}} task completed' }
  )
}

export function NativeChatTaskList({
  list,
  previous,
  presentation = 'inline',
  disclosureKey
}: {
  list: TaskList
  previous?: TaskList
  presentation?: 'inline' | 'composer'
  /** Identity the full list's open state is remembered under while its row is unmounted. */
  disclosureKey?: string
}): React.JSX.Element {
  const t = useTranslate()
  const fullList = useNativeChatDisclosure(disclosureKey, false)
  const completed = nativeChatCompletedTaskCount(list)
  const total = list.tasks.length
  const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0
  if (presentation === 'composer') {
    return (
      <div className="mmp-bento-card rounded-2xl border border-border bg-card">
        <Collapsible>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="group flex w-full items-center gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ListChecks aria-hidden className="size-4 shrink-0 text-status-success" />
              <span className="flex-1 font-medium text-foreground">
                {t('components.native-chat.taskList.title', 'Tasks')}
              </span>
              {total > 0 ? (
                <span
                  aria-hidden
                  className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-secondary"
                >
                  <span
                    className="mmp-vitality-bar block h-full rounded-full bg-status-success transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${percent}%` }}
                  />
                </span>
              ) : null}
              <span
                className="font-medium tabular-nums text-foreground"
                aria-label={taskProgressLabel(completed, total, t)}
              >
                {completed}/{total}
              </span>
              <ChevronRight
                aria-hidden
                className="size-3.5 transition-transform group-data-[state=open]:rotate-90"
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="max-h-40 overflow-y-auto px-3.5 pb-3 text-xs text-muted-foreground scrollbar-sleek">
              <Checklist list={list} />
              {list.explanation ? (
                <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                  {list.explanation}
                </p>
              ) : null}
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    )
  }
  const changes = previous ? diffNativeChatTaskLists(previous, list) : null
  return (
    <div className="space-y-2 rounded-2xl border border-border/70 bg-secondary/45 px-3.5 py-2.5 text-sm text-chat-foreground-faint">
      <div className="flex items-center gap-2 text-xs text-chat-foreground-faint">
        <ListChecks aria-hidden className="size-4 shrink-0 text-status-success" />
        <span className="flex-1 font-medium text-chat-foreground-strong">
          {t('components.native-chat.taskList.title', 'Tasks')}
        </span>
        {total > 0 ? (
          <span
            aria-hidden
            className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-secondary"
          >
            <span
              className="mmp-vitality-bar block h-full rounded-full bg-status-success transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${percent}%` }}
            />
          </span>
        ) : null}
        <span
          className="font-medium tabular-nums text-chat-foreground"
          aria-label={taskProgressLabel(completed, total, t)}
        >
          {completed}/{total}
        </span>
      </div>
      {changes ? (
        <>
          {changes.length > 0 ? (
            <ul className="space-y-1 py-1">
              {(() => {
                const seen = new Map<string, number>()
                return changes.map((change) => {
                  const sig = `${change.kind}:${change.task.content}`
                  const count = (seen.get(sig) ?? 0) + 1
                  seen.set(sig, count)
                  return (
                    <TaskRow
                      key={`${sig}:${count}`}
                      task={change.task}
                      label={changeLabel(change, t)}
                    />
                  )
                })
              })()}
            </ul>
          ) : (
            <p className="text-xs text-chat-foreground-faint">
              {t('components.native-chat.taskList.unchanged', 'Tasks unchanged')}
            </p>
          )}
          <Collapsible open={fullList.open} onOpenChange={fullList.setOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="group inline-flex items-center gap-1 rounded-full bg-secondary/70 px-2.5 py-0.5 text-xs text-chat-foreground-faint transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('components.native-chat.taskList.showAll', 'Full task list')}
                <ChevronRight
                  aria-hidden
                  className="size-3.5 transition-transform group-data-[state=open]:rotate-90"
                />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent animation="height">
              <Checklist list={list} />
            </CollapsibleContent>
          </Collapsible>
        </>
      ) : (
        <Checklist list={list} />
      )}
      {list.explanation ? (
        <p className="whitespace-pre-wrap break-words text-xs text-chat-foreground-faint">
          {list.explanation}
        </p>
      ) : null}
    </div>
  )
}
