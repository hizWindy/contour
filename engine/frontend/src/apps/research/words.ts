/**
 * The Research tab's words (PLAN-V29 T3-3, "Words on screen"). The plan's own sentences are kept:
 * "Research a company", the server's question ("Research Northwind? About US$0.40.") and
 * "Research: 3 days ago". Every other line here is new, so it is TBC until Al-khair's look. Plain,
 * sentence case, no em dash, and no setting's name.
 */
import type { ReportRow, ReportSource, ReportWho } from '@/api/types'
import { formatRelative } from '@/lib/format'

export {
  BOX_TITLE,
  FAILED_WORD,
  HOME_FAILED,
  HOME_NEWEST,
  HOME_NONE,
  LOADING_REPORTS,
  NAME_LABEL,
  OPEN_RESEARCH,
  REPORT_CRUMB,
  RESEARCH_DESCRIPTION,
  RESEARCH_KEYWORDS,
  RESEARCH_NAME,
  RESEARCH_PURPOSE,
  RUNNING_WORD,
} from './names'
export { OPEN_REPORT, researchedWords } from './link-words'

// --- The box -------------------------------------------------------------------------------------

export const CITY_LABEL = 'City, if known'
export const WEBSITE_LABEL = 'Website, if known'
/** The search bar's words while it is empty: its label is for a screen reader (PLAN-V32 T3-5). */
export const NAME_PLACEHOLDER = 'Company name, like Northwind'
/** The city and the website, folded under the search bar (PLAN-V32 T3-5, choice 33). */
export const MORE_DETAILS = 'More details'

/** What "More details" holds while it is folded, so nothing it asks with is out of sight. */
export function foldedWords(city: string, website: string): string {
  return [city.trim(), website.trim()].filter(Boolean).join(', ')
}
export const CITY_PLACEHOLDER = 'Like Melbourne'
export const WEBSITE_PLACEHOLDER = 'Like northwind.com.au'
/** Before a name is typed. */
export const BOX_HINT = "Type a company's name to see what we already have. It's free."
/** While the box reads what we have. */
export const CHECKING = 'Checking what we already have.'
/** What we know, as a region's name for a screen reader. */
export const WHAT_WE_KNOW = 'What we already have'
/** The lines of what we know of the company (T3-4's `known`), as a list's name. */
export const KNOWN_LABEL = 'What we know'
export const NOTHING_YET = 'No research of this company yet.'
export const READ_FAILED = "What we have couldn't be read. Try again in a minute."

/** After an older report's line. */
export function olderWords(days: number): string {
  return `Older than ${String(days)} days.`
}
/** A research of the company going now. */
export function goingWords(row: Pick<ReportRow, 'created_at' | 'started_by'>): string {
  const by = row.started_by ? ` by ${row.started_by}` : ''
  return `Being researched now: started ${formatRelative(row.created_at)}${by}.`
}
export const FOLLOW_IT = 'Follow it'
export const START_RESEARCH = 'Start research'
export const STARTING = 'Starting'
/** Said once to a screen reader, as a research starts. */
export function startedWords(name: string): string {
  return `Researching ${name}. Each finding shows as it arrives.`
}

// --- Reports -------------------------------------------------------------------------------------

export const REPORTS_TITLE = 'Reports'
/** The two views' tabs, as a list's name for a screen reader (T4-2). */
export const VIEWS_LABEL = 'What to show'
export const REPORTS_LABEL = 'Research reports'
export const WHO_LABEL = 'Whose reports'
export const WHO_WORDS: Record<ReportWho, string> = { all: 'All', mine: 'Mine', team: 'My team' }
export const SEARCH_LABEL = 'Find a report'
export const SEARCH_PLACEHOLDER = 'Company or website'
export const LOAD_FAILED = "The reports couldn't be loaded."
export const SHOW_ALL = 'Show all reports'

export interface Empty {
  title: string
  description: string
}

export const EMPTY: Empty = {
  title: 'No reports yet.',
  description: 'Research a company above, and its report shows here.',
}
export const EMPTY_MINE: Empty = {
  title: 'No reports of yours yet.',
  description: "The ones you start show here. All shows everyone's.",
}
export const EMPTY_TEAM: Empty = {
  title: 'No reports from your team yet.',
  description: "The ones your HubSpot team starts show here. All shows everyone's.",
}
/** Mine or My team can't pick anything out: the server's sentence says why. */
export function notPickedWords(reason: string): Empty {
  return { title: 'No reports to show here.', description: reason }
}
export function noMatchWords(q: string): Empty {
  return {
    title: `No report matches "${q.trim()}".`,
    description: 'Check the spelling, or search by the website.',
  }
}

export const COLUMN_COMPANY = 'Company'
export const COLUMN_RESULT = 'Result'
export const COLUMN_BY = 'Started by'
export const COLUMN_WHEN = 'Started'
export const COLUMN_COST = 'Cost'
/** Who started a report the server can't name: sign-in was off, or the account is gone. */
export const NOT_KNOWN = 'Not known'

// --- One report ----------------------------------------------------------------------------------

export const REPORT_LOAD_FAILED = "This report couldn't be loaded."
export const LOADING_REPORT = 'Loading the report.'
export const RESEARCH_AGAIN = 'Research again'

/** "Started 2 minutes ago by Jo Sample." */
export function startedByWords(row: Pick<ReportRow, 'created_at' | 'started_by'>): string {
  const by = row.started_by ? ` by ${row.started_by}` : ''
  return `Started ${formatRelative(row.created_at)}${by}.`
}
export function startedLine(row: Pick<ReportRow, 'created_at' | 'started_by'>): string {
  return `${startedByWords(row)} Each finding shows here as it arrives, then the report.`
}
/** In the five verbs of AI work (PLAN-V31 choice 15). */
export const FIRST_FINDING = 'Checking the web. The first finding shows here as it arrives.'
export const FINDINGS_SO_FAR = 'Findings so far'
/** The stream ended and the report isn't in yet: it is being filled. */
export const FILLING = 'The research is done. Its report is on its way.'
/** The report can't be read any more while it runs. */
export const LOST = "This research can't be followed here. Open Research to see it in the list."
export function readyWords(name: string): string {
  return `The report on ${name} is ready.`
}
export function notFinishedWords(name: string): string {
  return `The research of ${name} didn't finish.`
}

/** "Found: ..." and "Now checking: ..." (PLAN-V27's words for a finding as it arrives). */
export function foundWords(text: string): string {
  return `Found: ${text.trim().replace(/[.\s]+$/, '')}`
}
export function checkingWords(next: string): string {
  return `Now checking: ${next.trim()}`
}
export function couldNotWords(name: string, reason: string): string {
  const why = reason.trim().replace(/[.\s]+$/, '')
  return why ? `${name} couldn't be researched: ${why}.` : `${name} couldn't be researched.`
}

/** Under the result: when, who, what it cost. */
export function doneLine(
  row: Pick<ReportRow, 'finished_at' | 'created_at' | 'started_by'>,
): string {
  const by = row.started_by ? ` by ${row.started_by}` : ''
  return `Researched ${formatRelative(row.finished_at ?? row.created_at)}${by}.`
}
export function costWords(money: string): string {
  return `Cost ${money}.`
}
export const DEEP_WORDS = 'Deep research.'

const DAY_MS = 24 * 60 * 60 * 1000

/** How many whole days old a report is, from when it finished. */
export function ageInDays(finishedAt: string | null, now: Date = new Date()): number {
  const at = finishedAt ? Date.parse(finishedAt) : Number.NaN
  return Number.isFinite(at) ? Math.max(0, Math.floor((now.getTime() - at) / DAY_MS)) : 0
}
/** A report past the days it stays fresh, by its own age. */
export function olderReportWords(days: number): string {
  const age = days === 1 ? '1 day' : `${String(days)} days`
  return `This report is ${age} old. Research again for today's view.`
}
export const LEFT_OUT = 'Left out'
/** The link to a company's other reports (its history, PLAN-V29 choice 19). */
export function historyWords(name: string): string {
  return `All reports of ${name}`
}

export const WHY_NOW = 'Why now'
export const LIKELY_NEXT = 'Likely next: '
export const FROM = 'From'
export const WHEN = 'When'
export const SIZE = 'Size'
export const MISSING = 'Missing'
export const ASK = 'Ask'
export const NOTHING_KEY = 'Nothing key.'
export const NO_QUESTION = 'No question was written.'
export const NOT_WRITTEN = 'Not written for this report.'
/** A Why now of low confidence, as the lead card says it. */
export const THIN_LEAD = 'Thin lead:'
export const THIN_LEAD_NEXT = 'check the sources before you call.'

export const SIGNS = 'Signs of growth or an office change'
export const NO_SIGN = 'No sign that counts was found.'
export const DATE_NOT_KNOWN = 'Date not known'
export function pointsWords(points: number): string {
  return points === 1 ? '1 point' : `${String(points)} points`
}
/** How much a sign counts, as the Start page's groups say it ("Very strong signs"). */
export const STRENGTH_WORDS: Record<string, string> = {
  very_high: 'Very strong',
  high: 'Strong',
  medium: 'Medium',
  low: 'Weak',
}

export const FACTS = 'Facts'
export const NO_FACT = 'No fact was found.'
export const CERTAINTY_WORDS: Record<string, string> = {
  confirmed: 'Confirmed',
  estimated: 'Estimated',
  guessed: 'Guessed',
}

export const FINDINGS = 'What each source said'
export const FINDINGS_NOTE = "A summary of each page in Claude's words, not a quote."
export const NO_FINDINGS = 'No source was saved with this report.'
export const FROM_MEMORY = 'From saved notes'

/** Where a value came from. */
export const SOURCE_WORDS: Record<ReportSource, string> = {
  web: 'Web research',
  hubspot: 'HubSpot',
  signalhire: 'Signal Hire',
  property_daily: 'Property Daily',
  arealytics: 'Arealytics',
  core_signal: 'Core Signal',
}
