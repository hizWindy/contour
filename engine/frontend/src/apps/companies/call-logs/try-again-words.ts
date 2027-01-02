/**
 * The words of Call logs' Try again tab (PLAN-V41 T3-1, choices 31 to 33). The plan's own words are
 * "Good time now", "Nobody to try again." (`words.ts`), the four buttons, and "HubSpot's calls are
 * in up to 6:00 am today." The rest is a first draft, Al-khair's to change at his look (TBC).
 *
 * A file of its own, as `words.ts` also goes with the Assistant's card and Today, which don't show
 * this tab.
 */
import type { TryAgainItem } from '@/api/hooks/try-again'
import { sameClock, timeWords, wallTime } from '@/apps/calendar/time'
import { addDays } from '@/lib/due-date'
import { formatShortDate, formatTime, melbourneDate, TIME_ZONE } from '@/lib/format'
import { dayHeading, NO_ONE, weekdayShort } from './words'

export const GOOD_TIME_NOW = 'Good time now'
/** Everyone else on the list. Not "Later": that is a row's own button. */
export const ANOTHER_TIME = 'Another time'

export const PREP = 'Prep'
export const LATER = 'Later'
export const STOP_TRYING = 'Stop trying'
/**
 * The first button of a row that says "Try an email." Contour sends no email to a client, so it
 * makes a task for one, in the card Today's "Add task" opens.
 */
export const ADD_EMAIL_TASK = 'Add email task'
export const SHOW_MORE = 'Show more'

/** The list's name, for a screen reader. */
export const TRY_AGAIN_LIST = 'Who to ring again'
export const TRY_AGAIN_LOADING = 'Loading who to ring again.'
export const TRY_AGAIN_FAILED = "Who to ring again couldn't be loaded."
export const TRY_AGAIN_KEYS = "J and K move, and Enter presses a person's first button."
/** The same, for a Viewer, who has no buttons. */
export const TRY_AGAIN_KEYS_READ = 'J and K move.'

/** The server lists nobody on a Saturday or a Sunday (choice 31). */
export const WEEKEND = {
  title: "It's the weekend.",
  description: 'This list shows nobody on a Saturday or a Sunday. Look again on Monday.',
} as const

/** Who it is, in a toast and in a task: the person, or their company when the call named nobody. */
export function nameOf(item: Pick<TryAgainItem, 'person_name' | 'company_name'>): string {
  return item.person_name ?? item.company_name ?? NO_ONE
}

/** "Jo Sample, Sample Logistics", or the one we know. */
export function whoAndWhere(item: Pick<TryAgainItem, 'person_name' | 'company_name'>): string {
  return [item.person_name, item.company_name].filter(Boolean).join(', ') || NO_ONE
}

/**
 * When my last call was, short: "Tue 3:10 pm" in the last six days, else with its date, "Tue 22
 * Dec, 3:10 pm", and its year when it isn't this one. In Melbourne time, as on every page.
 */
function lastCallWhen(at: string, today: string): string {
  const day = melbourneDate(at)
  const time = formatTime(at)
  return day < addDays(today, -6)
    ? `${dayHeading(day, today)}, ${time}`
    : `${weekdayShort(day)} ${time}`
}

/** "12:10 pm Perth time", when their clock doesn't say what mine does. Else null. */
function timeThere(item: Pick<TryAgainItem, 'city' | 'time_zone' | 'last_at'>): string | null {
  if (item.city === null || sameClock(item.time_zone, TIME_ZONE, [item.last_at])) return null
  const there = wallTime(item.last_at, item.time_zone)
  return there ? `${timeWords(there.minutes)} ${item.city} time` : null
}

/**
 * "No answer, Tue 3:10 pm". For a company with another clock, what it said there too, so the row's
 * own line adds up ("You tried once at midday."): "No answer, Tue 3:10 pm (12:10 pm Perth time)".
 */
export function lastCallWords(
  item: Pick<TryAgainItem, 'last_outcome' | 'last_at' | 'city' | 'time_zone'>,
  today: string = melbourneDate(),
): string {
  const there = timeThere(item)
  const line = `${item.last_outcome}, ${lastCallWhen(item.last_at, today)}`
  return there ? `${line} (${there})` : line
}

/** A row with no city: HubSpot doesn't say where they are, so the parts of the day are ours. */
export const NO_CITY = 'Goes by Melbourne time, as HubSpot has no city for them.'

/**
 * How new HubSpot's own calls are: "HubSpot's calls are in up to 6:00 am today." A call logged in
 * HubSpot after that isn't counted yet; one logged here counts at once.
 */
export function copiedUntilWords(at: string | null, today: string = melbourneDate()): string {
  if (at === null) return "HubSpot's calls aren't in yet."
  const day = melbourneDate(at)
  const heading = dayHeading(day, today)
  const when =
    heading === 'Today' || heading === 'Yesterday' ? heading.toLowerCase() : `on ${heading}`
  return `HubSpot's calls are in up to ${formatTime(at)} ${when}.`
}

/**
 * On the row of someone with a task made from it in this visit: "Task added, due Tue 5 Jan", the
 * day its card had (PLAN-V41 T3-9, TBC).
 */
export function taskAddedWords(due: string, today: string = melbourneDate()): string {
  return `Task added, due ${weekdayShort(due)} ${formatShortDate(due, today)}`
}

// --- Stop trying, at once, with Undo ---------------------------------------------------------

/** "Stopped trying Jo Sample." */
export function stoppedWords(name: string): string {
  return `Stopped trying ${name}.`
}

/** After Undo. */
export function backWords(name: string): string {
  return `Undone. ${name} is back on the list.`
}

/** The server said no: the row is back, and the toast says why. */
export function notStoppedWords(name: string): string {
  return `Not saved. ${name} is still on the list.`
}

/** An Undo the server refused: the row goes again. */
export function notBackWords(name: string): string {
  return `Not undone. ${name} is still off the list.`
}

// --- The tasks the buttons make --------------------------------------------------------------

/** The email task's subject: "Email Jo Sample". The call's is the app's own "Follow up with". */
export function emailWords(name: string): string {
  return `Email ${name}`
}
