/**
 * What a deal's page shows, worked out from the deal and its review (PLAN-V32 T2-4 and T2-5):
 * This week, the next steps, the missing fields' rows, and a button for each action. Plain
 * functions and two small hooks, so the parts (`this-week.tsx`, `steps.tsx`, `missing.tsx`,
 * `actions.tsx`) only draw, and each rule is tested on its own.
 *
 * **A button for each action** (choice 18). Claude gives This week and each next step a kind:
 *
 * | Kind   | Its button      | What it does                                                |
 * | ------ | --------------- | ----------------------------------------------------------- |
 * | email  | Draft the email | opens the suggested email at the bottom, and goes to it     |
 * | task   | Make it a task  | today's task dialog (`task-dialog.tsx`), with the step      |
 * | call   | Call            | call prep, as the shared next step opens it                 |
 * | none   | Make it a task  | a review saved before PLAN-V32: the same, as a to-do        |
 *
 * - **With no suggested email,** "Draft the email" becomes "Make it a task", an email task.
 * - **Without call prep** (its tick, or a company not in HubSpot) the shared next step opens the
 *   deal, which is this page, so "Call" becomes "Make it a task", a call task (TBC at the look).
 * - **No task without a HubSpot user** (the server refuses one, PLAN-V23 T3-2): the button is
 *   left out, as the email's "Make it a task" is.
 * - **A Viewer sees no action buttons,** as before.
 */
import { useRef, useState } from 'react'
import type {
  AssistantTaskIn,
  DealOut,
  ReviewAction,
  ReviewFill,
  ReviewKind,
  ReviewMissing,
  ReviewStep,
} from '@/api/types'
import { useCanWrite, useIsHidden } from '@/auth/can'
import { useNoHubSpotUser } from '@/auth/hubspot-user'
import { useNextStepAccess } from '@/components/next-step/access'
import { prepHref } from '@/components/next-step/steps'
import { quickReviewOf } from './quick-review'
import type { TaskKind } from './review-data'
import type { ReviewView } from './review-view'
import { firstUpper } from './words'

/** What a step's button does, once this person's access and the review are known. */
export type ActionPlan =
  { type: 'email' } | { type: 'call'; href: string } | { type: 'task'; taskKind: TaskKind }

/** What this person and this review allow. */
export interface ActionAccess {
  /** Not a Viewer. */
  canAct: boolean
  /** The review has a suggested email to open. */
  hasEmail: boolean
  /** A HubSpot task may be made: not a Viewer, and a HubSpot user. */
  canTask: boolean
  /** Call prep for the deal's company, or null when this person can't open it. */
  callHref: string | null
}

/** The button for a step of this kind, or null when this person may do none of it. */
export function actionPlanOf(
  kind: ReviewKind | null | undefined,
  access: ActionAccess,
): ActionPlan | null {
  if (!access.canAct) return null
  const task = (taskKind: TaskKind): ActionPlan | null =>
    access.canTask ? { type: 'task', taskKind } : null
  switch (kind) {
    case 'email':
      return access.hasEmail ? { type: 'email' } : task('email')
    case 'call':
      return access.callHref ? { type: 'call', href: access.callHref } : task('call')
    case 'task':
      return task('todo')
    default:
      // A review saved before PLAN-V32 has no kind.
      return task('todo')
  }
}

/** This person's access on this deal's page. */
export function useActionAccess(deal: DealOut, hasEmail: boolean): ActionAccess {
  const canAct = useCanWrite('companies.deals')
  const noUser = useNoHubSpotUser()
  const access = useNextStepAccess()
  // A task is made through the Assistant's routes: with the Assistant hidden on the demo site
  // they answer "not found", so no button offers one (PLAN-V39 T4-3).
  const noTasks = useIsHidden('assistant')
  const key = deal.deal.company_key
  return {
    canAct,
    hasEmail,
    canTask: canAct && !noUser && !noTasks,
    callHref: canAct && access.companies && access.callPrep && key ? prepHref(key) : null,
  }
}

/** Opens the page's one task dialog with a step's task, from the button that asks. */
export type OpenTask = (body: AssistantTaskIn, opener: HTMLElement) => void

/** The page's one task dialog: what it holds, and how a button opens it. */
export interface TaskHost {
  open: OpenTask
  /** The task, and which open this is: each open is drawn again, with a new Idempotency-Key. */
  task: { body: AssistantTaskIn; run: number } | null
  shown: boolean
  setShown: (shown: boolean) => void
  /** As it closes, the focus goes back to the button that opened it (WCAG 2.4.3). */
  focusBack: () => HTMLElement | null
}

export function useTaskHost(): TaskHost {
  const [task, setTask] = useState<TaskHost['task']>(null)
  const [shown, setShown] = useState(false)
  const opener = useRef<HTMLElement | null>(null)
  return {
    open: (body, from) => {
      opener.current = from
      setTask((now) => ({ body, run: (now?.run ?? 0) + 1 }))
      setShown(true)
    },
    task,
    shown,
    setShown,
    focusBack: () => opener.current,
  }
}

/**
 * This week as the page shows it (choice 13): Claude's, or the server's from the checks (choice
 * 20); else the quick review's, whose kind comes from the deal's row: Call now is a call, anything
 * else a task.
 */
export function thisWeekOf(deal: DealOut, view: Pick<ReviewView, 'body'>): ReviewAction | null {
  const claude = view.body?.this_week ?? null
  if (claude) return claude
  const quick = quickReviewOf(deal).thisWeek
  if (!quick) return null
  return {
    text: quick,
    sources: [],
    kind: deal.deal.next_step === 'call_now' ? 'call' : 'task',
    from_checks: true,
  }
}

/** The most next steps a review shows after "This week". */
const MOST_STEPS = 3

/** The next steps (choice 14): Claude's once ready, else the quick review's, each a task. */
export function stepsOf(deal: DealOut, view: Pick<ReviewView, 'ready' | 'body'>): ReviewStep[] {
  if (view.ready) return (view.body?.next_steps ?? []).slice(0, MOST_STEPS)
  return quickReviewOf(deal).nextSteps.map((text) => ({ text, sources: [], kind: 'task' }))
}

/** One row of "Missing for the {stage} stage": a field the deal has empty, or one to fill. */
export interface MissingRow {
  /** Our name for the field, like `next_step`. */
  field: string
  /** Its name on screen, in sentence case: "Next step". */
  label: string
  /** What the calls say about it: the review's line for this field. */
  line: ReviewMissing | null
  /** The value the review can fill it with, from a call. */
  fill: ReviewFill | null
}

/**
 * The rows of "Missing for the {stage} stage" (choice 14), in the deal's order (the playbook's),
 * then the fills for fields that aren't must-haves; and the review's lines with no row of their
 * own (a review saved before PLAN-V32, or a field filled since), as plain lines.
 */
export function missingRowsOf(
  deal: DealOut,
  view: Pick<ReviewView, 'body'>,
): { rows: MissingRow[]; lines: ReviewMissing[] } {
  const lines = view.body?.missing ?? []
  const fills = view.body?.fills ?? []
  const lineOf = (field: string) => lines.find((line) => line.field === field) ?? null
  const rows: MissingRow[] = deal.missing.map((item) => ({
    field: item.id,
    label: firstUpper(item.label),
    line: lineOf(item.id),
    fill: fills.find((fill) => fill.field === item.id) ?? null,
  }))
  for (const fill of fills) {
    if (rows.some((row) => row.field === fill.field)) continue
    rows.push({ field: fill.field, label: firstUpper(fill.label), line: lineOf(fill.field), fill })
  }
  const shown = new Set(rows.map((row) => row.field))
  return { rows, lines: lines.filter((line) => !line.field || !shown.has(line.field)) }
}
