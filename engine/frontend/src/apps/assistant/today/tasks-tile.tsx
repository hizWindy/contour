/**
 * Tasks (PLAN-V33 T4-3, choice 21): a big number ("5 today": overdue or due today), the top 3 with
 * a tick circle, and "See all tasks".
 *
 * - **A task opens Part 3's panel** (`tasks/panel.tsx`), so Today and Tasks show a task the same
 *   way: a side panel on a laptop, a sheet on a phone. Its words are a button; Enter on its row
 *   opens it too.
 * - **The tick circle is Done** (D on the row): ticked in HubSpot at once, with Undo. A Viewer has
 *   none.
 * - **Overdue is the only colour,** Ochre with its clock and its words (choice 28).
 * - **When the tasks can't show,** the server's sentence says why, with Try again where one more
 *   try may help, as before.
 * - **On a phone** (`compact`) it is a small number tile beside Waiting on you: the number, the
 *   overdue, and "See all tasks". The tasks themselves are on the Tasks tab. When it has the whole
 *   width (PLAN-V41 T1-6), "See all tasks" sits beside the number.
 */
import {
  ArrowRight,
  Circle,
  Clock,
  ListTodo,
  Mail,
  Phone,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import type { Today, TodayTask } from '@/api/types'
import { dayText } from '@/apps/companies/meetings/words'
import { ListExit, ListExitItem } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { TASKS, SEE_ALL_TASKS } from '../words'
import { TASKS_PATH } from '../paths'
import { RowShell, type RowBase } from './row-shell'
import { taskRowId, type TodayRow } from './rows'
import { Tile, TileFoot, TileLine } from './tile'
import {
  DONE,
  dueWords,
  KIND_WORDS,
  NO_TASKS_TODAY,
  overdueWords,
  TODAY_TAIL,
  TRY_AGAIN,
} from './words'

const KIND_ICONS: Readonly<Record<TodayTask['kind'], LucideIcon>> = {
  call: Phone,
  email: Mail,
  todo: ListTodo,
}

/** One task: the tick circle (Done), then its words, a button that opens its panel. */
function TaskLine({
  task,
  day,
  onDone,
  onOpen,
  ...base
}: RowBase & {
  task: TodayTask
  day: string
  onDone: (() => void) | null
  onOpen: () => void
}) {
  const labelId = useId()
  const Icon = KIND_ICONS[task.kind]
  const due = dueWords(task, dayText(task.due, day))
  return (
    <RowShell
      {...base}
      labelledBy={labelId}
      buttons={null}
      words={
        <div className="flex items-start gap-2">
          {onDone ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="-my-1 -ml-2 text-muted-foreground"
              aria-keyshortcuts="D"
              onClick={onDone}
            >
              <Circle aria-hidden="true" />
              <span className="sr-only">{`${DONE}: ${task.subject}`}</span>
            </Button>
          ) : (
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          <button
            type="button"
            onClick={onOpen}
            className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-sm text-left touch:min-h-11"
          >
            <span id={labelId} className="font-semibold break-words text-foreground">
              <span className="sr-only">{`${KIND_WORDS[task.kind]}:`}</span> {task.subject}
            </span>
            <span className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
              {task.company ? <span className="break-words">{task.company.name}</span> : null}
              <span
                className={cn('inline-flex items-center gap-1', task.overdue && 'text-review-ink')}
              >
                {task.overdue ? <Clock aria-hidden="true" className="size-3.5 shrink-0" /> : null}
                {due}
              </span>
            </span>
          </button>
        </div>
      }
    />
  )
}

/** What the tile says when its tasks can't show, or show from an earlier read. */
function TasksSentence({ today, onRetry }: { today: Today; onRetry: () => void }) {
  const sentence = today.tasks_sentence?.trim()
  if (!sentence) return null
  // A read that failed, or a key that can't read tasks: one more try may help. The rest can't.
  const retry = today.tasks_state === 'failed' || today.tasks_state === 'no_access'
  return (
    <div className="flex flex-col items-start gap-3 px-4 pb-4 sm:px-6">
      <p role="status" data-slot="tasks-sentence" className="text-ui text-foreground">
        {sentence}
      </p>
      {retry ? (
        <Button type="button" variant="outline" size="sm" className="touch:h-11" onClick={onRetry}>
          <RotateCcw aria-hidden="true" />
          {TRY_AGAIN}
        </Button>
      ) : null}
    </div>
  )
}

export interface TasksTileProps {
  today: Today
  /** Overdue or due today, the most overdue first. */
  tasks: readonly TodayTask[]
  /** How many the tile lists. */
  shown: number
  day: string
  /** On a phone: the number tile only. */
  compact?: boolean
  rowProps: (row: TodayRow) => RowBase
  /** Done on a task, or null for a Viewer. */
  onDone: ((task: TodayTask) => void) | null
  onOpen: (task: TodayTask) => void
  onRetry: () => void
  className?: string
}

export function TasksTile({
  today,
  tasks,
  shown,
  day,
  compact = false,
  rowProps,
  onDone,
  onOpen,
  onRetry,
  className,
}: TasksTileProps) {
  const overdue = tasks.filter((task) => task.overdue).length
  // The tasks can be counted only once they were read (no sentence about them).
  const known = today.tasks_state === 'ok' && !today.tasks_sentence?.trim()
  const counted = known || tasks.length > 0
  const count = counted ? (
    <div className={cn('flex flex-col gap-1 px-4 sm:px-6', compact ? 'pb-3' : 'pb-4')}>
      <p data-slot="tasks-count" className="text-ui text-muted-foreground">
        <span className="text-title font-semibold text-foreground tabular-nums">
          {String(tasks.length)}
        </span>{' '}
        {TODAY_TAIL}
      </p>
      {overdue > 0 ? (
        <p className="flex items-center gap-1 text-caption text-review-ink">
          <Clock aria-hidden="true" className="size-3.5 shrink-0" />
          {overdueWords(overdue)}
        </p>
      ) : null}
    </div>
  ) : null
  const seeAll = (
    <Link
      to={TASKS_PATH}
      className="inline-flex items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline touch:min-h-11"
    >
      {SEE_ALL_TASKS}
      <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  )
  if (compact && known) {
    return (
      <Tile name="tasks" title={TASKS} className={className}>
        {/* Half a phone: the link under the number. The whole width: beside it. */}
        <div className="flex flex-1 flex-col @xs:flex-row @xs:items-center @xs:justify-between">
          {count}
          <TileFoot className="@xs:mt-0 @xs:border-t-0 @xs:pt-0">{seeAll}</TileFoot>
        </div>
      </Tile>
    )
  }
  return (
    <Tile name="tasks" title={TASKS} className={className}>
      {count}
      <TasksSentence today={today} onRetry={onRetry} />
      {compact ? null : (
        <>
          {/* Overdue and today's stay drawn while empty, so the last task ticked done fades out. */}
          <ListExit className={cn('divide-y', tasks.length > 0 && 'border-t')}>
            {tasks.slice(0, shown).map((task) => {
              const row: TodayRow = { kind: 'task', id: taskRowId(task), task }
              return (
                <ListExitItem key={row.id}>
                  <TaskLine
                    {...rowProps(row)}
                    task={task}
                    day={day}
                    onDone={
                      onDone
                        ? () => {
                            onDone(task)
                          }
                        : null
                    }
                    onOpen={() => {
                      onOpen(task)
                    }}
                  />
                </ListExitItem>
              )
            })}
          </ListExit>
          {known && tasks.length === 0 ? <TileLine serif>{NO_TASKS_TODAY}</TileLine> : null}
        </>
      )}
      <TileFoot>{seeAll}</TileFoot>
    </Tile>
  )
}
