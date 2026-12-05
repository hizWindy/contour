/**
 * The rules behind the Tasks page's rows (PLAN-V33 T3-4, choices 16, 17 and 20), in plain code
 * with no screen, so each can be tested on its own:
 *
 * - **The five groups,** in order: Overdue, Today, This week (to Sunday, Melbourne time), Later and
 *   No date. The server sends the open tasks in that order, soonest due first in each group (No
 *   date newest made first), and a change made here keeps it (`placeTask`). A group with no task
 *   is left out. Then Done lately, Mine only, newest done first.
 * - **The filters work on the page,** so typing never waits on HubSpot: the types (none picked is
 *   every type) and the search, where every word typed must be in the task's subject or its
 *   company's name, in any case.
 * - **J and K** move through every row on screen, in the page's order: the groups, then Done
 *   lately's rows while it is open.
 * - **Move it to's days:** Tomorrow, Next Monday (a week on, from a Monday), or a day picked. A
 *   task moves to 9:00 am on that day, Melbourne time, as a new task is (choice 19).
 */
import type { AssistantTaskItem, TaskGroup, TaskKind } from '@/api/types'
import { addDays, weekdayOf } from '@/lib/due-date'
import { TIME_ZONE } from '@/lib/format'

/** The open groups, in the page's order. */
export const OPEN_GROUPS = ['overdue', 'today', 'this_week', 'later', 'no_date'] as const

export type OpenGroup = (typeof OPEN_GROUPS)[number]

/** The types, in the filters' order: Calls, Emails, To-dos. */
export const KINDS: readonly TaskKind[] = ['call', 'email', 'todo']

/** What the page filters by: the types picked (none is every type), and the words typed. */
export interface TaskFilter {
  kinds: readonly TaskKind[]
  q: string
}

export const NO_FILTER: TaskFilter = { kinds: [], q: '' }

export function filtering(filter: TaskFilter): boolean {
  return filter.kinds.length > 0 || filter.q.trim() !== ''
}

/** True when the task is of a type picked, and every word typed is in its subject or company. */
export function matches(task: AssistantTaskItem, filter: TaskFilter): boolean {
  if (filter.kinds.length > 0 && !filter.kinds.includes(task.kind)) return false
  const words = filter.q.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const text = `${task.subject} ${task.company?.name ?? ''}`.toLocaleLowerCase()
  return words.every((word) => text.includes(word))
}

export interface TaskSection {
  group: OpenGroup
  tasks: AssistantTaskItem[]
}

/** The open groups with at least one task, in order, each in the order the tasks came. */
export function groupsOf(tasks: readonly AssistantTaskItem[]): TaskSection[] {
  return OPEN_GROUPS.map((group) => ({
    group,
    tasks: tasks.filter((task) => task.group === group),
  })).filter((section) => section.tasks.length > 0)
}

/** An open task's row. */
export function taskRowId(task: Pick<AssistantTaskItem, 'id'>): string {
  return `task:${task.id}`
}

/**
 * A row of Done lately. An id of its own: a task opened again shows in its group while Done
 * lately's row leaves.
 */
export function doneRowId(task: Pick<AssistantTaskItem, 'id'>): string {
  return `done:${task.id}`
}

/** The task a row shows. */
export function taskIdOfRow(rowId: string): string {
  return rowId.slice(rowId.indexOf(':') + 1)
}

/** Every row on screen, in the page's order: J and K's order. */
export function rowIdsOf(
  sections: readonly TaskSection[],
  done: readonly AssistantTaskItem[],
): string[] {
  return [...sections.flatMap((section) => section.tasks.map(taskRowId)), ...done.map(doneRowId)]
}

/** The row after this one, or the one before it when it is the last: where the focus goes next. */
export function nextRowId(ids: readonly string[], id: string): string | null {
  const index = ids.indexOf(id)
  if (index === -1) return null
  return ids[index + 1] ?? ids[index - 1] ?? null
}

// --- Days, Melbourne time ------------------------------------------------------------------------

/** The group a task due on `day` is in, as the server says it. The week ends on Sunday. */
export function groupOn(day: string | null, today: string): OpenGroup {
  if (!day) return 'no_date'
  if (day < today) return 'overdue'
  if (day === today) return 'today'
  const sunday = addDays(today, 7 - weekdayOf(today))
  return day <= sunday ? 'this_week' : 'later'
}

export function tomorrowOf(today: string): string {
  return addDays(today, 1)
}

/** The Monday after today: a week on, when today is a Monday. */
export function nextMondayOf(today: string): string {
  return addDays(today, 8 - weekdayOf(today))
}

const offsets = new Intl.DateTimeFormat('en-AU', {
  timeZone: TIME_ZONE,
  timeZoneName: 'longOffset',
})

/** Melbourne's offset from UTC on a day, like "+11:00" in summer and "+10:00" in winter. */
function offsetOn(day: string): string {
  // 9:00 am that day is after the clocks change (at 2 or 3 am), as 9:00 UTC is.
  const name =
    offsets.formatToParts(new Date(`${day}T09:00:00Z`)).find((part) => part.type === 'timeZoneName')
      ?.value ?? ''
  const found = /([+-]\d{2}):?(\d{2})/.exec(name)
  return found ? `${found[1] ?? ''}:${found[2] ?? ''}` : '+10:00'
}

/**
 * A day (YYYY-MM-DD) as the calendar's local `Date`, at midnight, as the review card's "Pick a
 * day" does. The calendar works in the browser's own days, so a Melbourne day shows as itself
 * wherever the browser is (its own time zone setting marks the wrong today outside Melbourne).
 */
export function calendarDate(day: string): Date {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number)
  return new Date(year, month - 1, date)
}

/** The calendar's local `Date` as the day (YYYY-MM-DD) it shows. */
export function calendarDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${String(date.getFullYear())}-${month}-${day}`
}

/** When a task moved to `day` is due: 9:00 am that day, Melbourne time (choice 19). */
export function dueAtOf(day: string): string {
  return `${day}T09:00:00${offsetOn(day)}`
}

// --- A change made here, in its place ------------------------------------------------------------

function rankOf(group: TaskGroup): number {
  const rank = (OPEN_GROUPS as readonly TaskGroup[]).indexOf(group)
  return rank === -1 ? OPEN_GROUPS.length : rank
}

function dueTime(task: AssistantTaskItem): number {
  return task.due_at ? Date.parse(task.due_at) : Number.NaN
}

/**
 * The open tasks with `task` in its place: in its group, soonest due first, as the server orders
 * them. A task with no due date goes first in No date (the server puts the newest made first, and
 * the page doesn't know when each was made). Any older copy of it goes.
 */
export function placeTask(
  tasks: readonly AssistantTaskItem[],
  task: AssistantTaskItem,
): AssistantTaskItem[] {
  const rest = tasks.filter((one) => one.id !== task.id)
  const rank = rankOf(task.group)
  const due = dueTime(task)
  const at = rest.findIndex((one) => {
    const theirs = rankOf(one.group)
    if (theirs !== rank) return theirs > rank
    if (task.group === 'no_date') return true
    return dueTime(one) > due
  })
  rest.splice(at === -1 ? rest.length : at, 0, task)
  return rest
}
