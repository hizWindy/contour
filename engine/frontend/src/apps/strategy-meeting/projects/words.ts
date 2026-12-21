/**
 * Key projects' words (PLAN-V38 "Words on screen"): the prototype's, with "AI" for "Claude", and
 * this plan's own where the prototype has none. The kit's column heads and labels are the kit's
 * (`../kit/words.ts`). Every word is Al-khair's to change at the look (A2).
 */
import { formatShortDate, formatTime, melbourneDate, pluralise } from '@/lib/format'
import { formatMoney } from '@/lib/money'
import { dayWords, firstName, projectsWords, shownOfWords } from '../kit/words'

export const PAGE_LABEL = 'Key projects'
export const LOADING_PROJECTS = 'Loading the key projects.'
export const PROJECTS_FAILED = "The key projects couldn't be loaded right now."

/** The header (choice 18). */
export const START_MEETING = 'Start meeting'
export const MEETING_SETTINGS = 'Meeting settings'
export const NOT_COPIED_YET = 'Not copied from HubSpot yet'

/** "Up to date: today, 6:00 am", from the last HubSpot copy. */
export function upToDateWords(copiedAt: string | null, today: string): string {
  if (!copiedAt) return NOT_COPIED_YET
  const day = melbourneDate(copiedAt)
  const time = formatTime(copiedAt)
  if (day === today) return `Up to date: today, ${time}`
  if (day === dayBefore(today)) return `Up to date: yesterday, ${time}`
  return `Up to date: ${formatShortDate(copiedAt, today)}, ${time}`
}

/** "For the strategy meeting on Tue 22 Dec, 9:00 am · 18 projects, filled from HubSpot". */
export function meetingLine(meetingOn: string, meetingAt: string, count: number, today: string) {
  const when = `${dayWords(meetingOn, today)}, ${formatTime(meetingAt)}`
  return `For the strategy meeting on ${when} · ${projectsWords(count)}, filled from HubSpot`
}

/** The day before `day` (YYYY-MM-DD). */
function dayBefore(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  if (year === undefined || month === undefined || date === undefined) return ''
  return new Date(Date.UTC(year, month - 1, date - 1)).toISOString().slice(0, 10)
}

/** HubSpot down: the copy is older than a missed 6:00 am copy (TBC at the look). */
export const STALE_AFTER_HOURS = 26

export function hubspotDownTitle(copiedAt: string | null, today: string): string {
  if (!copiedAt) return 'Nothing has been copied from HubSpot yet.'
  const when = `${dayWords(melbourneDate(copiedAt), today)}, ${formatTime(copiedAt)}`
  return `HubSpot hasn't been copied since ${when}.`
}

export const HUBSPOT_DOWN_LINE =
  'The list shows HubSpot as it was then. It updates by itself once the copy runs again.'
export const NEVER_COPIED_LINE = 'The list fills once the first copy from HubSpot is done.'

/** The tiles (choice 15). */
export { QUARTER_TITLE } from '../kit/words'
export const LAST_MEETING = 'the last meeting'
export const NO_MEETING_YET = 'No meeting yet.'
export const NO_MEETING_FIGURE = 'No meeting yet'
export const CHANGES_AFTER_FIRST = 'What changed shows after the first meeting.'
export const NO_CHANGES = 'No changes'
export const SHOW_ONLY_THESE = 'Show only these'
export const SHOW_ALL_PROJECTS = 'Show all projects'

/** "Changed since 9 Dec", or "Changed since the last meeting" before the first. */
export function changedTitle(sinceOn: string | null, today: string): string {
  return `Changed since ${sinceOn ? formatShortDate(sinceOn, today) : LAST_MEETING}`
}

/** A change in money, short and signed: "+A$2.62M", "-A$400K". */
export function signedShort(decimal: string): string {
  const words = formatMoney(decimal, { currency: 'AUD', compact: true, decimals: 0 })
  return words.startsWith('-') ? words : `+${words}`
}

/** "+A$2.62M since 9 Dec", or "No change since 9 Dec". */
export function quarterChangeWords(change: string, zero: boolean, sinceOn: string, today: string) {
  const since = formatShortDate(sinceOn, today)
  return zero ? `No change since ${since}` : `${signedShort(change)} since ${since}`
}

/** "9 projects", then how many add nothing to the total: "9 projects, 2 with no value". */
export function quarterLine(count: number, noValue: number): string {
  return noValue > 0
    ? `${projectsWords(count)}, ${String(noValue)} with no value`
    : projectsWords(count)
}

/** Talk about these first (choice 14). */
export const TALK_FIRST = 'Talk about these first'
export const TALK_FIRST_LINE = 'Each one needs a decision, so the meeting starts with them.'
export const NOTHING_FIRST = 'Nothing needs a decision first this week.'

/** "Ask Jo: Has the board signed off the budget?" */
export function askWords(name: string, question: string): string {
  return `Ask ${firstName(name)}: ${question}`
}

/** The list (choice 16). */
export const BUSINESS_DEVELOPMENT = 'Business development'
export const CLIENT_RELATIONS = 'Client relations'
export const GROUPS_LABEL = 'Key projects by group'
export const EVERYONE = 'Everyone'
export const MINE = 'Mine'
export const WHOSE = 'Whose projects'
export const SEARCH_LABEL = 'Search key projects'
export const SEARCH_PLACEHOLDER = 'Search projects, places or people'
export const SHOW_ALL = 'Show all'
export const NONE_MATCH = 'No projects here match what you picked.'
export const NONE_IN_SECTION = 'No projects here yet.'
export const MINE_NO_HUBSPOT =
  'Your account has no HubSpot user, so no key project is yours. Everyone shows them all.'

/** A tab's count: "14 projects", or "3 of 14 shown" while a filter hides some. */
export function shownWords(shown: number, of: number, filtered: boolean): string {
  return filtered ? shownOfWords(shown, of) : projectsWords(of)
}

/** "Showing 6 of 18 projects. The totals count only these." */
export function filterLine(shown: number, total: number): string {
  return `Showing ${String(shown)} of ${projectsWords(total)}. The totals count only these.`
}

/** A row's marks. */
export const NEW = 'New'
export const TALK_FIRST_MARK = 'Talk first'
export const DATE_PASSED = 'Date passed'

/** "Value +A$400K". */
export function valueChangeWords(change: string): string {
  return `Value ${signedShort(change)}`
}

/** "Moved twice", "Moved 3 times". */
export function movedWords(times: number): string {
  return times === 2 ? 'Moved twice' : `Moved ${pluralise(times, 'time')}`
}

/** The list's toolbar (Add, the Run tick) and the page's header (Export, either tick). */
export const ADD_TO_KEY_PROJECTS = 'Add to Key projects'
export const EXPORT_TO_EXCEL = 'Export to Excel'
export const EXPORTING = 'Exporting…'
export const EXPORTED = 'Key projects exported'
/** The page's last line: where a row is changed (PLAN-V40 choice 46: a card saves two fields). */
export const TO_CHANGE_A_ROW =
  "To change a row, use a card's button, save your update in Status updates, or change the deal in HubSpot."

/** "2 deals aren't shown: they have no company in HubSpot." */
export function notShownWords(count: number): string {
  return count === 1
    ? "1 deal isn't shown: it has no company in HubSpot."
    : `${pluralise(count, 'deal')} aren't shown: they have no company in HubSpot.`
}

/** The first visit (choice 37). */
export const NO_KEY_PROJECTS_YET = 'No key projects yet.'
export const SET_UP_KEY_PROJECTS = 'Set up Key projects'
export const EMPTY_RUN_LINE =
  "Start from the biggest open deals in HubSpot. You pick which go on the list, and each one's group."
export const EMPTY_JOIN_LINE =
  'The person who runs the strategy meeting sets up the list. It shows here once they do.'

/**
 * The Excel file's name, "key-projects-2026-12-21.xlsx", as the server names it (PLAN-V40 choice
 * 47): used only when the answer carries no name.
 */
export function exportName(today: string): string {
  return `key-projects-${today}.xlsx`
}
