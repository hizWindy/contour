/**
 * A button for each action on a deal's page (PLAN-V32 T2-5, choice 18), and the page's one task
 * dialog. Which button a step gets is `page-data.ts` (`actionPlanOf`): Draft the email, Make it a
 * task or Call. The one Navy button is "Do this week"'s (`main`); every other is an outline.
 *
 * Every task is due today, on the deal's company and the deal, with the step's words as its
 * subject and its why as its body. One dialog serves the page (`useTaskHost`): each open is drawn
 * again, so it previews again under a new Idempotency-Key, and the focus goes back to the button
 * that opened it as it closes (WCAG 2.4.3).
 */
import { ListTodo, Mail, Phone } from 'lucide-react'
import { Link } from 'react-router'
import type { DealOut } from '@/api/types'
import { Button } from '@/components/ui/button'
import { focusIfThere } from '@/lib/focus'
import { HOLD_MS } from '@/lib/hold'
import type { ActionPlan, OpenTask, TaskHost } from './page-data'
import { stepTaskOf } from './review-data'
import TaskDialog from './task-dialog'
import { MAKE_TASK } from './words'
import { CALL, DRAFT_EMAIL } from './page-words'

/** The page's task dialog, once a button has asked for it. */
export function TaskHostDialog({ host, holdMs = HOLD_MS }: { host: TaskHost; holdMs?: number }) {
  if (!host.task) return null
  return (
    <TaskDialog
      key={host.task.run}
      open={host.shown}
      onOpenChange={host.setShown}
      body={host.task.body}
      holdMs={holdMs}
      focusBack={() => focusIfThere(host.focusBack())}
    />
  )
}

export interface StepButtonProps {
  plan: ActionPlan | null
  /** The step: its words become the task. */
  step: { text: string; why?: string | null }
  deal: DealOut
  /** "Do this week"'s: the page's one Navy button. */
  main?: boolean
  /** The step's words, for a screen reader after the button's name. */
  describedBy?: string
  onEmail: (opener: HTMLElement) => void
  onTask: OpenTask
}

export function StepButton({
  plan,
  step,
  deal,
  main = false,
  describedBy,
  onEmail,
  onTask,
}: StepButtonProps) {
  if (!plan) return null
  const variant = main ? 'default' : 'outline'
  const size = main ? 'default' : 'sm'
  if (plan.type === 'call') {
    return (
      <Button asChild variant={variant} size={size} className="touch:h-11">
        <Link to={plan.href} aria-describedby={describedBy}>
          <Phone aria-hidden="true" />
          {CALL}
        </Link>
      </Button>
    )
  }
  if (plan.type === 'email') {
    return (
      <Button
        type="button"
        variant={variant}
        size={size}
        className="touch:h-11"
        aria-describedby={describedBy}
        onClick={(event) => {
          onEmail(event.currentTarget)
        }}
      >
        <Mail aria-hidden="true" />
        {DRAFT_EMAIL}
      </Button>
    )
  }
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className="touch:h-11"
      aria-describedby={describedBy}
      onClick={(event) => {
        onTask(stepTaskOf(deal.deal, step, plan.taskKind), event.currentTarget)
      }}
    >
      <ListTodo aria-hidden="true" />
      {MAKE_TASK}
    </Button>
  )
}
