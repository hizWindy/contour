/**
 * The words of Calendar's Summary (PLAN-V41 T2-7, "Words on screen"), in one place. They load with
 * the panel. The server writes the week's line, each meeting's lines and every line that says what
 * is missing, so none of those are here.
 *
 * Plain, sentence case, and no em dash. **TBC** at Al-khair's look.
 */
import { longDay, shortDay, shortWeekWords, shortWeekday, timeWords, wallTime } from './time'

export const WHAT_ITS_ABOUT = "What it's about"
export const SUGGESTION = 'Suggestion'
/** Code's own line in the suggestion's place: the last contact, or that nothing is saved yet. */
export const WHAT_WE_KNOW = 'What we know'

/** After a source that opens its client's page here, for a screen reader: "Promise, 2 Jan". */
export const ON_THE_CLIENTS_PAGE = "(on the client's page)"

export const MEETINGS_CHANGED = 'Meetings changed since this was written.'
export const WRITE_IT_AGAIN = 'Write it again'
/** The same button before there is a first one. */
export const WRITE_IT_NOW = 'Write it now'
/** Said once to a screen reader, when one that was being written is there. */
export const SUMMARY_READY = 'The summary is ready.'

export const LOADING_SUMMARY = 'Getting your summary ready'
export const SUMMARY_FAILED = "We couldn't load your summary."

/** "Your week, 4 to 10 Jan". `today` is the person's own: another year is said. */
export function summaryTitle(monday: string, today: string): string {
  return `Your week, ${shortWeekWords(monday, today)}`
}

/** "the week of 4 January", as the top bar names it. */
export function weekOf(monday: string): string {
  const [, ...rest] = longDay(monday).split(' ')
  return `the week of ${rest.join(' ')}`
}

/** "Tue 10:00 am", in the person's own time zone. */
export function dayAndTime(moment: string, zone: string): string {
  const wall = wallTime(moment, zone)
  return wall ? `${shortWeekday(wall.day)} ${timeWords(wall.minutes)}` : ''
}

/**
 * "Written by AI at 6:41 am from your calls, meetings and deals.", with its day when it wasn't
 * written today: "Written by AI on Fri 8 Jan at 6:41 am from ...".
 */
export function writtenLine(moment: string, zone: string, today: string): string | null {
  const wall = wallTime(moment, zone)
  if (!wall) return null
  const on = wall.day === today ? '' : ` on ${shortDay(wall.day)}`
  const at = timeWords(wall.minutes)
  return `Written by AI${on} at ${at} from your calls, meetings and deals.`
}

/** A week with no client meeting. */
export function nothingToSumUp(thisWeek: boolean): string {
  return `No client meetings ${thisWeek ? 'this' : 'that'} week, so there's nothing to sum up.`
}
