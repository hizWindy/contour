/**
 * The kit's words (PLAN-V38 "Words on screen"), in one place. The pages pass their own lines
 * ("Save 2 updates to HubSpot", "Started 9:00 am"); these are the kit's own: its column heads, its
 * labels and the meeting screen's frame. Every word is Al-khair's to change at the look (A2).
 */
import type { StrategyChange, StrategySectionKey } from '@/api/hooks/strategy-projects'
import { formatShortDate, pluralise } from '@/lib/format'
import { centsToDecimal, formatMoney } from '@/lib/money'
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

/**
 * Part 6's texts, on a project's panel and on the meeting screen (T6-1, T6-4): the win plan's
 * names and news that matters. The grid's "In the news" mark says the same words as the part it
 * points to.
 */
export const WIN_PLAN = 'Win plan'
export const ASK_IN_THE_MEETING = 'Ask in the meeting'
export const IN_THE_NEWS = 'In the news'
export const WHY_IT_MATTERS = 'Why it matters'

/** A news item's kind and day: "Lease · 14 Dec". */
export function newsWhenWords(kind: string, day: string, today: string): string {
  return `${kind} · ${formatShortDate(day, today)}`
}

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

// --- Since the last meeting: Key projects' panel and the meeting screen say it the same way ------

export const SINCE_LAST_MEETING = 'Since the last meeting'

/** "No changes since 15 Dec". */
export function noChangesSince(sinceOn: string, today: string): string {
  return `No changes since ${formatShortDate(sinceOn, today)}`
}

function shortMoney(cents: number | null): string {
  return cents === null
    ? NOT_SET
    : formatMoney(centsToDecimal(cents), { currency: 'AUD', compact: true, decimals: 0 })
}

function shortDay(value: string | null, today: string): string {
  return value ? formatShortDate(value, today) : NOT_SET
}

/**
 * One change to a project since the last meeting, in a line: "Value went from A$1.1M to A$1.5M".
 * `sections`: each section's name, as the page shows it.
 */
export function listChangeWords(
  change: StrategyChange,
  sinceOn: string | null,
  sections: Partial<Record<StrategySectionKey, string>>,
  today: string,
): string {
  switch (change.kind) {
    case 'new':
      return sinceOn
        ? `New on the list since ${formatShortDate(sinceOn, today)}`
        : 'New on the list'
    case 'value':
      return `Value went from ${shortMoney(change.from_cents)} to ${shortMoney(change.to_cents)}`
    case 'strategy_on':
      return `Strategy date moved from ${shortDay(change.from_on, today)} to ${shortDay(change.to_on, today)}`
    case 'close_on':
      return `Contract by moved from ${shortDay(change.from_on, today)} to ${shortDay(change.to_on, today)}`
    case 'section': {
      const from = change.from_section ? (sections[change.from_section] ?? null) : null
      const to = change.to_section ? (sections[change.to_section] ?? null) : null
      return from && to ? `Moved from ${from} to ${to}` : 'Moved to another section'
    }
  }
}
