/**
 * The kit's words (PLAN-V38 "Words on screen"), in one place. The pages pass their own lines
 * ("Save 2 updates to HubSpot", "Started 9:00 am"); these are the kit's own: its column heads, its
 * labels and the meeting screen's frame. Every word is Al-khair's to change at the look (A2).
 */
import { formatShortDate, pluralise } from '@/lib/format'
import { KEY_PROJECTS } from '../names'

/** The table's heads, over each column on a wide box. BD and CR differ in two of them. */
export const COLUMN_HEADS = {
  project: 'Project',
  value: 'Value',
  dates: { bd: 'Key dates', cr: 'Contract by' },
  rating: 'Rating',
  status: 'Status update',
  rep: { bd: 'BD rep', cr: 'CR rep' },
  next: 'Next action',
} as const

export const STRATEGY = 'Strategy'
export const CONTRACT = 'Contract'
export const CONTRACT_BY = 'Contract by'
export const NOT_SET = 'Not set'
export const NO_VALUE = 'No value'
export const NO_STATUS = 'No update yet'
export const DRAFT_READY = 'Your update: draft ready'
export const NO_REP = 'No rep'
export const NO_NEXT = 'No next action'
export const LATE = 'Late'

/** The save bar's progress line. */
export const YOUR_PROJECTS = 'Your projects'
/** This quarter's key projects, as Key projects' tile and Home's card name them. */
export const QUARTER_TITLE = 'This quarter, BD and CR'
export const SAVE_YOUR_UPDATES = 'Save your updates'

/** The meeting screen's frame (the prototype's "in the meeting" frame). Its way back is the
 * menu's own name for Key projects (`names.ts`). */
export { KEY_PROJECTS }
export const MENU_HIDDEN = 'The menu is hidden so the list fills a shared screen.'
export const AGENDA = 'Agenda'
export const SO_FAR = 'So far'

/** "7 projects", "1 project". */
export function projectsWords(count: number): string {
  return pluralise(count, 'project')
}

/** "2 of 7 shown", while a filter hides some of a section's projects. */
export function shownOfWords(shown: number, of: number): string {
  return `${String(shown)} of ${String(of)} shown`
}

/** "2 of 4 ready". */
export function readyWords(ready: number, total: number): string {
  return `${String(ready)} of ${String(total)} ready`
}

/** "Updated 10 Dec". */
export function updatedWords(date: string, today: string): string {
  return `Updated ${formatShortDate(date, today)}`
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** "Fri 18 Dec", or "Mon 11 Jan 2027" in another year. A date as the API sends it, YYYY-MM-DD. */
export function dayWords(date: string, today: string): string {
  const [year, month, day] = date.split('-').map(Number)
  if (year === undefined || month === undefined || day === undefined) return NOT_SET
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? ''
  return `${weekday} ${formatShortDate(date, today)}`.trim()
}

/** A next action's date and owner: "Fri 18 Dec · Sam", or "Late · due 5 Dec · Jo". */
export function dueWords(
  due: string | null,
  owner: string | null,
  late: boolean,
  today: string,
): string {
  const when = due ? (late ? `due ${formatShortDate(due, today)}` : dayWords(due, today)) : null
  const parts = [late ? LATE : null, when, owner ? firstName(owner) : null].filter(
    (part): part is string => Boolean(part),
  )
  return parts.join(' · ')
}

/** "Sam" from "Sam Sample". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? ''
}

/** "SS" from "Sam Sample", "J" from "Jo": a person's first and last initials. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const first = words[0]?.[0] ?? ''
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : ''
  return `${first}${last}`.toUpperCase()
}
