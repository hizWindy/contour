/**
 * An email AI drafted, for a person to copy and send themselves (Deals' suggested email since
 * PLAN-V29 choice 35; shared since PLAN-V41 T3-4, with the thank-you email after a meeting). The
 * email, what is known about it, one quiet line, and two buttons: "Copy the email" and "Make it a
 * task". Contour emails no client, so there is no Send.
 *
 * What differs comes from the page that shows it:
 *
 * - **The email itself** (`children`): `EmailWords` to read it, or the page's own boxes to change it.
 * - **`under`:** what belongs right under it, like the facts it came from.
 * - **`note`:** what to do with it, in the page's words, and **`status`** at the end of that line:
 *   where the save of a changed email stands.
 * - **`copies`:** what Copy copies. Never a person's address: they pick it in Outlook.
 * - **`onTask`:** opens the page's own task form. Left out, there is only Copy.
 * - **`taskAdded`:** that its task is there, in the page's words, in place of "Make it a task"
 *   (PLAN-V41 T2-11). The focus the button had goes to it.
 */
import { CircleCheck, ListTodo } from 'lucide-react'
import { useRef, type ReactNode, type Ref } from 'react'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { useHandOnFocus } from '@/lib/focus'

export interface EmailDraftProps {
  children: ReactNode
  under?: ReactNode
  note: string
  status?: ReactNode
  copies: string
  onTask?: () => void
  /** "Make it a task", for the focus to come back to as its form closes (WCAG 2.4.3). */
  taskRef?: Ref<HTMLButtonElement>
  /** "Task added, due Mon 4 Jan". Null or left out: it has no task yet. */
  taskAdded?: string | null
}

/** "Make it a task". It goes once the task is there, and the focus it had stays in its place. */
function TaskButton({
  onTask,
  taskRef,
}: {
  onTask: () => void
  taskRef: Ref<HTMLButtonElement> | undefined
}) {
  const own = useRef<HTMLSpanElement>(null)
  useHandOnFocus(own, (from) => {
    from.parentElement?.focus({ preventScroll: true })
  })
  return (
    <span ref={own} className="contents">
      <Button
        ref={taskRef}
        type="button"
        variant="outline"
        size="sm"
        className="touch:h-11"
        onClick={onTask}
      >
        <ListTodo aria-hidden="true" />
        Make it a task
      </Button>
    </span>
  )
}

export function EmailDraft({
  children,
  under,
  note,
  status,
  copies,
  onTask,
  taskRef,
  taskAdded = null,
}: EmailDraftProps) {
  return (
    <div data-slot="email-draft" className="flex flex-col gap-2">
      {children}
      {under}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-caption text-muted-foreground">{note}</p>
        {status}
      </div>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={copies} label="Copy the email" />
        {onTask ? (
          <div tabIndex={-1} className="rounded-sm outline-none">
            {taskAdded ? (
              <p
                data-slot="task-added"
                className="flex min-h-8 items-center gap-1.5 text-ui text-pass-ink touch:min-h-11"
              >
                <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
                {taskAdded}
              </p>
            ) : (
              <TaskButton onTask={onTask} taskRef={taskRef} />
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** The email to read: its subject, then a paragraph for each line. */
export function EmailWords({ subject, lines }: { subject: string; lines: readonly string[] }) {
  return (
    <div className="flex max-w-prose flex-col gap-2 rounded-md border bg-card px-3 py-2">
      <p>
        <span className="text-muted-foreground">Subject: </span>
        {subject}
      </p>
      {lines.map((line, index) => (
        <p key={`${String(index)}-${line}`}>{line}</p>
      ))}
    </div>
  )
}
