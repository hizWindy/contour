/**
 * A task's row on the Tasks page (PLAN-V33 T3-4), in Today's shell (`today/row-shell.tsx`): the
 * type's icon, the subject, then a quiet line with the company, when it is due and, in My team and
 * Assigned by me, whose it is. The words are one button that opens the task's panel; Enter on the
 * row does too. Its one button is Done (D) on my own open task, and Open again in Done lately. A
 * teammate's task has none: it is read-only, and its panel says so.
 *
 * Overdue is the only colour: Ochre, with its clock and its words (choice 28).
 */
import { ListTodo, Mail, Phone, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import type { AssistantTaskItem, TaskKind } from '@/api/types'
import { Button } from '@/components/ui/button'
import { KeyButton, RowShell } from '../today/row-shell'
import { DONE, KIND_WORDS } from '../today/words'
import { DueLine } from './due-line'
import { forWords, OPEN_AGAIN } from './words'

const KIND_ICONS: Readonly<Record<TaskKind, LucideIcon>> = {
  call: Phone,
  email: Mail,
  todo: ListTodo,
}

export interface TaskRowProps {
  task: AssistantTaskItem
  /** The row's own id, for J and K (`task:` or `done:`). */
  rowId: string
  active: boolean
  onActivate: (rowId: string) => void
  /** Opens the task's panel: a click on its words, or Enter on the row. */
  onOpen: () => void
  today: string
  /** Whose task it is, in My team and Assigned by me. */
  showOwner: boolean
  /** Done (D), on my own open task. Null: none. */
  onDone: (() => void) | null
  /** Open again, on my own task in Done lately. Null: none. */
  onOpenAgain: (() => void) | null
}

export function TaskRow({
  task,
  rowId,
  active,
  onActivate,
  onOpen,
  today,
  showOwner,
  onDone,
  onOpenAgain,
}: TaskRowProps) {
  const subjectId = useId()
  const lineId = useId()
  const Icon = KIND_ICONS[task.kind]
  const context = `: ${task.subject}`
  return (
    <RowShell
      id={rowId}
      active={active}
      onActivate={onActivate}
      onEnter={onOpen}
      labelledBy={subjectId}
      oneButton
      words={
        <button
          type="button"
          data-slot="open-task"
          aria-labelledby={subjectId}
          aria-describedby={lineId}
          onClick={onOpen}
          className="group/open flex w-full min-w-0 items-start gap-3 rounded-sm text-left touch:min-h-11"
        >
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span
              id={subjectId}
              className="font-semibold break-words text-foreground decoration-input underline-offset-4 group-hover/open:underline"
            >
              <span className="sr-only">{`${KIND_WORDS[task.kind]}:`}</span> {task.subject}
            </span>
            <span
              id={lineId}
              className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground"
            >
              {task.company ? <span className="break-words">{task.company.name}</span> : null}
              <DueLine group={task.group} due={task.due} doneAt={task.done_at} today={today} />
              {showOwner && task.owner ? <span>{forWords(task.owner.name)}</span> : null}
            </span>
          </span>
        </button>
      }
      buttons={
        onDone ? (
          <KeyButton label={DONE} shortcut="D" context={context} onPress={onDone} />
        ) : onOpenAgain ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            onClick={onOpenAgain}
          >
            {OPEN_AGAIN}
            <span className="sr-only">{context}</span>
          </Button>
        ) : null
      }
    />
  )
}
