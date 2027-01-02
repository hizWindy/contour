/**
 * The rules behind Plan my day (PLAN-V41 T3-5, choice 37), in plain code with no screen: what the
 * section on Tasks shows, its rows' ids, and what comes next. The plan itself is the server's.
 */
import type {
  AssistantTaskItem,
  AssistantTasks,
  MyDayPlan,
  PlannedItem,
  PlannedTask,
} from '@/api/types'
import { melbourneDate } from '@/lib/format'
import { weekdayOf } from '@/lib/due-date'
import { groupOn, tomorrowOf } from './rows'

/**
 * What the section is: the plan (`plan`), one line that today isn't planned yet, with the button
 * (`ask`), or nothing at all (`nothing`): a weekend, no HubSpot, or an account with no HubSpot user.
 */
export type PlanShape = 'plan' | 'ask' | 'nothing'

/** `mayPlan`: this person can press the button (a Viewer only reads). */
export function shapeOf(plan: MyDayPlan | undefined, mayPlan: boolean): PlanShape {
  if (!plan) return 'nothing'
  if (plan.state === 'making' || plan.state === 'ready') return 'plan'
  return plan.state === 'none' && plan.can_plan && mayPlan ? 'ask' : 'nothing'
}

/** Where the list says that this person's tasks can't be read for them: nobody plans their day. */
const NO_PLAN_STATES: ReadonlySet<AssistantTasks['state']> = new Set(['none', 'no_owner', 'off'])

/**
 * Whether today can have a plan, before the plan itself is here: not at a weekend, and not for
 * someone with no tasks in HubSpot, as the list says (`listState`, null while it is on its way).
 */
export function mayHavePlan(today: string, listState: AssistantTasks['state'] | null): boolean {
  return weekdayOf(today) < 6 && (listState === null || !NO_PLAN_STATES.has(listState))
}

/** The plan's tasks in its order: the ones with a time, then the ones that didn't fit. */
export function plannedTasks(plan: MyDayPlan): PlannedTask[] {
  return [...plan.items.flatMap((item) => (item.task ? [item.task] : [])), ...plan.did_not_fit]
}

/** The plan with one task in another state, or without it (null: it is gone from HubSpot). */
export function inPlan(
  plan: MyDayPlan,
  taskId: string,
  state: PlannedTask['state'] | null,
): MyDayPlan {
  const change = (task: PlannedTask): PlannedTask =>
    task.id === taskId && state !== null ? { ...task, state } : task
  const stays = (task: PlannedTask | null | undefined): boolean =>
    state !== null || task?.id !== taskId
  return {
    ...plan,
    items: plan.items
      .filter((item) => stays(item.task))
      .map((item) => (item.task ? { ...item, task: change(item.task) } : item)),
    did_not_fit: plan.did_not_fit.filter(stays).map(change),
  }
}

/**
 * The lines to show, in order. A stretch left free shows only when the plan has no task in it: a
 * day read as "call, email, free, meeting" says less than one without the gaps, but a plan whose
 * tasks are missing is its meetings and its gaps.
 */
export function linesOf(plan: MyDayPlan): PlannedItem[] {
  const hasTask = plan.items.some((item) => item.task)
  return plan.items.filter((item) => item.kind !== 'gap' || !hasTask)
}

/** How many of the plan's tasks are still to do. */
export function leftToDo(plan: MyDayPlan): number {
  return plannedTasks(plan).filter((task) => task.state === 'open').length
}

/** What comes next: the first task still open whose time isn't over, or null. */
export function nextOf(plan: MyDayPlan, now: Date): PlannedItem | null {
  return (
    plan.items.find(
      (item) => item.task?.state === 'open' && Date.parse(item.ends_at) > now.getTime(),
    ) ?? null
  )
}

// --- Its rows, for J and K -----------------------------------------------------------------------

/** A task's row in the plan. An id of its own: the same task has a row in its group below. */
export function planRowId(task: Pick<PlannedTask, 'id'>): string {
  return `plan:${task.id}`
}

export function isPlanRow(rowId: string): boolean {
  return rowId.startsWith('plan:')
}

/** What the page knows of a planned task, for its panel, Done, Move it to and Log a call. */
export function taskOf(
  planned: PlannedTask,
  today: string,
): Pick<
  AssistantTaskItem,
  'id' | 'subject' | 'kind' | 'group' | 'due' | 'due_at' | 'company' | 'hubspot_url' | 'can_change'
> {
  const due = melbourneDate(planned.due_at)
  return {
    id: planned.id,
    subject: planned.subject,
    kind: planned.kind,
    group: planned.state === 'done' ? 'done' : groupOn(due, today),
    due,
    due_at: planned.due_at,
    company:
      planned.company_key && planned.company_name
        ? { key: planned.company_key, name: planned.company_name }
        : null,
    hubspot_url: planned.hubspot_url ?? null,
    can_change: true, // the plan holds my own tasks only
  }
}

/** The day "Move to tomorrow" goes to, as its button says it: a weekday's name when it isn't. */
export function moveDay(moveTo: string, today: string): 'tomorrow' | number {
  return moveTo === tomorrowOf(today) ? 'tomorrow' : weekdayOf(moveTo)
}
