/**
 * The Tasks page's words (PLAN-V33 T3-4, "Words on screen", Tasks): plain, sentence case, no em
 * dash, and no setting or file name (the screen-words test reads them). The plan's words are here
 * word for word, and Part 3's words test (`tasks-words.test.ts`) checks them. The rest are this
 * page's own, marked TBC where the plan says nothing. The server's own sentences (why the tasks
 * can't show, an empty My team) show as they come. The wording is Al-khair's to change.
 *
 * The words Today already has (Done, Undo, Open in HubSpot, a task's kind for a screen reader, the
 * toasts after a Done) come from `../today/words.ts`, so a task reads the same on both pages.
 */
import type { TaskGroup, TaskKind, TasksView } from '@/api/types'
import { dayText } from '@/apps/companies/meetings/words'
import { formatNumber, melbourneDate, pluralise } from '@/lib/format'

// --- The filters (choice 17) ---------------------------------------------------------------------

export const VIEW_WORDS: Readonly<Record<TasksView, string>> = {
  mine: 'Mine',
  team: 'My team',
  assigned: 'Assigned by me',
}

/** HubSpot's task type, as the filters say it. */
export const KIND_FILTER_WORDS: Readonly<Record<TaskKind, string>> = {
  call: 'Calls',
  email: 'Emails',
  todo: 'To-dos',
}

/** The two filters' names, for a screen reader (TBC). */
export const WHOSE_LABEL = 'Whose tasks'
export const KINDS_LABEL = 'Task type'

export const SEARCH_TASKS = 'Search tasks or companies'

/** Assigned by me: what it shows, and what it can't (choice 17). */
export const ASSIGNED_NOTE =
  "Tasks you gave through Contour. Tasks made in HubSpot itself don't show here."

// --- The groups (choice 16) ----------------------------------------------------------------------

export const GROUP_WORDS: Readonly<Record<TaskGroup, string>> = {
  overdue: 'Overdue',
  today: 'Today',
  this_week: 'This week',
  later: 'Later',
  no_date: 'No date',
  done: 'Done lately',
}

export const DONE_LATELY = GROUP_WORDS.done

/** "Done lately (3)": the folded group's button (TBC: folded until opened). */
export function doneLatelyWords(count: number): string {
  return `${DONE_LATELY} (${String(count)})`
}

/** A group's count, for a screen reader after its title: "3 tasks". */
export function countWords(count: number): string {
  return pluralise(count, 'task')
}

/** At the cap (500, TBC): HubSpot has more open tasks than the page lists. */
export function capWords(cap: number): string {
  return `Showing the first ${formatNumber(cap)} tasks.`
}

// --- Empty ---------------------------------------------------------------------------------------

export const NO_OPEN_TASKS = 'No open tasks.'
export const NO_TASKS_MATCH = 'No tasks match.'
/** Under "No tasks match.": what it looked for (TBC). */
export const NO_MATCH_NEXT = 'Clear the filters to see every task here.'
/** Clears the type filter and the search (TBC, as Meetings' "Show all meetings"). */
export const SHOW_ALL_TASKS = 'Show all tasks'

/** Under "No open tasks.", by view (TBC). */
export const EMPTY_NEXT: Readonly<Record<TasksView, string>> = {
  mine: 'Your HubSpot tasks show here, with a due date or without.',
  team: 'The open tasks of the people in your HubSpot teams show here.',
  assigned: 'A task you give a teammate through Contour shows here until it is done.',
}

/** Someone with no HubSpot user has no tasks of their own (as Today, PLAN-V23 choice 16, TBC). */
export const NO_HUBSPOT_USER_TITLE = 'No tasks of your own to show.'
export const NO_HUBSPOT_USER_NEXT =
  'Your account has no HubSpot user, so Mine and My team are empty. Assigned by me shows the tasks you gave through Contour.'

// --- A task (choice 18) --------------------------------------------------------------------------

/** "Overdue, due Tue 17 Nov", "Due today", "Due Fri 4 Dec", "No due date", "Done Tue 1 Dec". */
export function dueLineWords(group: TaskGroup, day: string | null): string {
  if (group === 'done') return day ? `Done ${day}` : 'Done'
  if (!day || group === 'no_date') return 'No due date'
  if (group === 'overdue') return `Overdue, due ${day}`
  if (group === 'today') return 'Due today'
  return `Due ${day}`
}

/** "Overdue, due Tue 17 Nov", "Due today", "No due date", "Done Tue 1 Dec". */
export function dueText(
  group: TaskGroup,
  due: string | null,
  doneAt: string | null,
  today: string,
): string {
  const day =
    group === 'done'
      ? doneAt
        ? dayText(melbourneDate(doneAt), today)
        : null
      : due
        ? dayText(due, today)
        : null
  return dueLineWords(group, day)
}

/** A teammate's task is read-only (choice 17). */
export function onlyOwnerWords(name: string): string {
  return `Only ${name} can change this task.`
}

/** A task with no owner in HubSpot is read-only too (TBC). */
export const NO_OWNER_READ_ONLY = 'This task has no owner in HubSpot, so it can only be read here.'

/** "For Jo Sample": a row's owner, in My team and Assigned by me. */
export function forWords(name: string): string {
  return `For ${name}`
}

// --- The panel's buttons (choice 18) -------------------------------------------------------------

export const LOG_A_CALL = 'Log a call'
export const WRITE_THE_EMAIL = 'Write the email'
export const OPEN_THE_COMPANY = 'Open the company'
export const OPEN_AGAIN = 'Open again'
export const MOVE_IT_TO = 'Move it to'
export const TOMORROW = 'Tomorrow'
export const NEXT_MONDAY = 'Next Monday'
export const PICK_A_DAY = 'Pick a day'
/** The calendar's name, for a screen reader (TBC). */
export const PICK_A_DAY_LABEL = 'Pick a day to move the task to'
export const CLOSE = 'Close'

// --- The panel's facts (choice 18) ---------------------------------------------------------------

export const NOTE = 'Note'
export const NO_NOTE = 'No note in HubSpot.'
export const COMPANY = 'Company'
export const LAST_CONTACT = 'Last contact'
export const NO_CONTACT = 'No contact on record'
export const DEAL = 'Deal'
export const OWNER = 'Owner'
export const NO_OWNER = 'Nobody in HubSpot'
export const MADE = 'Made'
export const DUE = 'Due'
export const TYPE = 'Type'

/** Who made it in Contour, and when: "Jo Sample in Contour, Tue 1 Dec". */
export function madeWords(name: string, day: string | null): string {
  return day ? `${name} in Contour, ${day}` : `${name} in Contour`
}

/** "3 weeks ago", from `agoWords`, as Today's deals say it. */
export function lastContactWords(ago: string): string {
  return ago === 'today' ? 'Today' : `${ago.charAt(0).toUpperCase()}${ago.slice(1)}`
}

export const LOADING_TASK = 'Loading the task.'
/** The facts couldn't be read: the task's own line still shows, and so do its buttons. */
export const TASK_FACTS_FAILED = "The task's note and facts couldn't be loaded."

// --- After a change (choice 19: at once, with Undo) ----------------------------------------------

const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const

/** "Wednesday 9 Dec": a whole weekday, then the short day, as the server's toast says it. */
export function longDayWords(weekday: number, shortDay: string): string {
  return `${WEEKDAYS[weekday - 1] ?? ''} ${shortDay}`.trim()
}

/** The toast after a move, at once: "Moved to Wednesday 9 Dec." (the server's own words follow). */
export function movedWords(day: string): string {
  return `Moved to ${day}.`
}

/** After Undo on a move (TBC). */
export function movedBackWords(day: string): string {
  return `Moved back to ${day}.`
}

/** A move that didn't go: the task is back where it was, and the toast says why (TBC). */
export const NOT_MOVED = "The task wasn't moved"
/** An Undo of a move that didn't go (TBC). */
export const NOT_MOVED_BACK = "The task wasn't moved back"

/**
 * HubSpot writing is off (409 `hubspot_writing_off`): what to do instead, by the change (TBC).
 * Done keeps Today's words ("Tick it in HubSpot.").
 */
export const WRITING_OFF_OPEN =
  'Changing HubSpot from Contour is off for now. Open it again in HubSpot.'
export const WRITING_OFF_MOVE =
  'Changing HubSpot from Contour is off for now. Change its due date in HubSpot.'

/** The task is gone from HubSpot (404 `task_not_found`), on this page. */
export const TASK_GONE = "That task isn't in HubSpot any more. Your tasks are read again."

// --- Plan my day (PLAN-V41 T3-5) -----------------------------------------------------------------

export const PLAN_MY_DAY = 'Plan my day'
export const PLAN_THE_REST = 'Plan the rest of my day'
export const DID_NOT_FIT = "Didn't fit today"
/** No plan yet today: the job is off, or it hasn't run (TBC). */
export const NOT_PLANNED = "Today isn't planned yet."
/** Said once, to a screen reader, as a plan that was being made is ready (TBC). */
export const PLAN_READY = 'Your plan is ready.'
/** While the plan is on its way (TBC). */
export const LOADING_PLAN = 'Loading your plan for today.'
/** A plan that couldn't be read, with Try again (TBC). */
export const PLAN_FAILED = "Your plan for today couldn't be loaded."

/** Under the title: "Written by AI at 6:56 am", or, in code's own order, "Made at 6:56 am". */
export function plannedAtWords(aiWritten: boolean, time: string): string {
  return `${aiWritten ? 'Written by AI' : 'Made'} at ${time}`
}

/** Folded, the line says what comes next: "Next: 9:10 am, Email Sam the floor plan" (TBC). */
export function nextWords(time: string, subject: string): string {
  return `Next: ${time}, ${subject}`
}

/** How long the plan keeps for a task. */
export function minutesWords(minutes: number): string {
  return `${formatNumber(minutes)} min`
}

/** A meeting in the plan: "Meeting, Sample Health". */
export function planMeetingWords(company: string | null | undefined): string {
  return company ? `Meeting, ${company}` : 'Meeting'
}

/** Time taken in the person's Outlook calendar. What it is isn't said (TBC). */
export const BUSY = 'Busy'
/** Time with nothing in it, in a plan that has no task (TBC). */
export const FREE = 'Free'

/** "Until 11:00 am", under a meeting, a busy time or a free one. */
export function untilWords(time: string): string {
  return `Until ${time}`
}

/** What has happened to a task since the plan was made. Its row stays (TBC). */
export const PLANNED_DONE = 'Done'
export const PLANNED_MOVED = 'Moved to a later day'

/** "Move to tomorrow". On a Friday the next working day is a Monday, so "Move to Monday". */
export function moveToWords(day: 'tomorrow' | number): string {
  return `Move to ${day === 'tomorrow' ? day : (WEEKDAYS[day - 1] ?? 'tomorrow')}`
}

/** A plan takes 15 tasks at most: how many late ones are only in the list (TBC). */
export function moreTasksWords(count: number): string {
  return count === 1
    ? '1 more late task is in your list below.'
    : `${formatNumber(count)} more late tasks are in your list below.`
}

// --- Loading and failing -------------------------------------------------------------------------

export const LOADING_TASKS = 'Loading your tasks.'
export const TASKS_FAILED = "Your tasks couldn't be loaded."
