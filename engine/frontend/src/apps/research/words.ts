/**
 * The Research tab's words (PLAN-V29 T3-3, "Words on screen"). The plan's own sentences are kept:
 * "Research a company", the server's question ("Research Northwind? About US$0.40.") and
 * "Research: 3 days ago". Every other line here is new, so it is TBC until Al-khair's look. Plain,
 * sentence case, no em dash, and no setting's name.
 *
 * PLAN-V32 T3-4 reads a report as a brief: its words are in "One report, read as a brief" below,
 * with the plan's own words named there. The report's old parts (Why now's likely next step, the
 * question to ask, "Left out") made way for the brief's.
 */
import type { LeadResult, ReportRow, ReportSource, ReportWho } from '@/api/types'
import { formatRelative, pluralise } from '@/lib/format'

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
export { OPEN_REPORT, RESEARCH_AGAIN, researchedWords } from './link-words'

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
/**
 * One row a company (PLAN-V36 T4-2): its newest research, with its earlier tries inside, like a
 * retry after one that didn't finish. "3 earlier tries" opens them (new words, TBC at the look).
 */
export function earlierTriesWords(count: number): string {
  return pluralise(count, 'earlier try', 'earlier tries')
}
export function earlierTriesLabel(company: string): string {
  return `Earlier tries for ${company}`
}
/** More tries than the list sends: the server sends the 10 newest. */
export function olderTriesWords(count: number): string {
  return `And ${pluralise(count, 'older try', 'older tries')}.`
}
/**
 * On an earlier try whose city, website or HubSpot mark differs from the newest one's, what it had
 * instead (PLAN-V36 T4-4), so two companies with one name in one row can be told apart.
 */
export const TRY_NO_CITY = 'No city'
export const TRY_NO_WEBSITE = 'No website'
export const TRY_IN_HUBSPOT = 'In HubSpot'
export const TRY_NOT_IN_HUBSPOT = 'Not in HubSpot'
export const TRY_OTHER_HUBSPOT = 'Another HubSpot company'

// --- One report ----------------------------------------------------------------------------------

export const REPORT_LOAD_FAILED = "This report couldn't be loaded."
export const LOADING_REPORT = 'Loading the report.'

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

// --- One report, read as a brief (PLAN-V32 T3-4, choices 24 to 31) -------------------------------
//
// The plan's own words ("Words on screen" and its examples): the four verdicts, "How they'd buy a
// fit-out", the six rows' names, "Not found", "Who to call", "In HubSpot · last call 3 Nov, no
// answer", "Not in HubSpot yet", "No name found yet", "A guide, not a quote.", "Size not known yet",
// "Not known yet:", "How we scored it", "All sources", "What changed" and "Research again to add
// who to call and how they'd buy.". The rest are new here, so TBC at Al-khair's look.

export const OPEN_CALL_PREP = 'Open call prep'

/** The header's line ends "researched 2 Dec by Jo Sample" (choice 24). */
export function researchedOnWords(day: string, by: string | null): string {
  return by ? `researched ${day} by ${by}` : `researched ${day}`
}
/** "about 320 staff": a count no source confirmed is an estimate (DESIGN.md "Words on screen"). */
export function staffWords(count: string, estimated: boolean): string {
  return `${estimated ? 'about ' : ''}${count} staff`
}

/** The plain verdict beside the result's badge, which keeps Contour's word (choice 25, A3, L2). */
export const VERDICTS: Readonly<Record<LeadResult, string>> = {
  pass: 'Worth a call now',
  director_review: 'Check with a director first',
  watch: 'Not yet, check again later',
  drop: 'Not a fit for now',
}
/** The answer box, as a region's name for a screen reader. */
export const ANSWER_LABEL = 'The answer'

export const LIKELY_PROJECT = 'Likely project'
export const SIZE_NOT_KNOWN = 'Size not known yet'
export const A_GUIDE = 'A guide, not a quote.'
/** "About 3,400 m² · about A$5.1M": the m² and the fit-out value the score used. */
export function projectWords(m2: string, estimated: boolean, fitout: string): string {
  return `${estimated ? 'About ' : ''}${m2} m² · about ${fitout}`
}
/** How the size was worked out, under it: from the staff, the office's own size, the growth. */
export function staffBasisWords(staff: string, perStaff: string, rate: string): string {
  return `${staff} staff × ${perStaff} m² × ${rate} per m².`
}
export function researchBasisWords(rate: string): string {
  return `The office's own size × ${rate} per m².`
}
export function growthBasisWords(rate: string, by: string | null): string {
  return `The size it says it will need${by ? ` by ${by}` : ''} × ${rate} per m².`
}
export const OTHER_BASIS = 'An estimate.'

/** A report saved before PLAN-V32 has none of the new parts (choice 30). */
export const RESEARCH_AGAIN_TO_ADD = "Research again to add who to call and how they'd buy."

export const WHO_THEY_ARE = 'Who they are'
export const FITOUT_TITLE = "How they'd buy a fit-out"
export const NOT_FOUND = 'Not found'

/** The six rows that decide if Contour can win the fit-out (choice 26), in their order. */
export type FitoutRowId = 'office' | 'fitout' | 'advisors' | 'buying' | 'plans' | 'cares'
export const ROW_LABELS: Readonly<Record<FitoutRowId, string>> = {
  office: 'Office and lease',
  fitout: 'Last fit-out',
  advisors: 'Advisors',
  buying: 'How they buy',
  plans: 'Workplace plans',
  cares: 'They care about',
}
/** "about 10 m² a person": the room the office gives each person today. */
export function roomWords(m2PerPerson: string, estimated: boolean): string {
  return `${estimated ? 'about ' : ''}${m2PerPerson} m² a person`
}
export function leaseWords(when: string, past: boolean): string {
  return past ? `lease ended ${when}` : `lease ends ${when}`
}
/** How old a fit-out is, from its year: "8 years old". */
export function ageWords(years: number): string {
  if (years <= 0) return 'this year'
  return years === 1 ? '1 year old' : `${String(years)} years old`
}
export function sinceWords(when: string): string {
  return `in its office since ${when}`
}
/** Under a tenant rep or project manager already picked (choice 26). */
export const ADVISOR_NOTE =
  'One is already picked, so the clock is running. The way in may be through them.'
export const TENDER_ONLY = 'Buys fit-outs only through tender portals.'
export const NOT_TENDER_ONLY = 'Not only through tender portals.'
/** The rules' booster for it says the company hires firms directly. */
export const HIRES_DIRECT = 'Hires firms directly.'
export const NO_RED_FLAG = 'No red flag found in how they buy.'
/** Under a return to the office, or a search for space (choice 26). */
export const REFIT_NOTE = 'A refit where they are is a job too.'
/** "When an office change might happen: mid 2027." The fact's own name, then its value. */
export function factLineWords(label: string, value: string): string {
  return `${label}: ${value.replace(/[.\s]+$/, '')}.`
}

export const WHAT_CHANGED = 'What changed'
export const NOTHING_CHANGED = 'No dated change found.'

export const WHO_TO_CALL = 'Who to call'
export const IN_HUBSPOT = 'In HubSpot'
export const NOT_IN_HUBSPOT = 'Not in HubSpot yet'
export const NO_NAME = 'No name found yet'
/** Two or more of the company's HubSpot contacts have the name, so there is no link. */
export function sameNameWords(count: number): string {
  return `${String(count)} people with this name in HubSpot`
}
/** After "In HubSpot": "last call 3 Nov, no answer", or "no call yet". */
export function lastCallWords(day: string | null, outcome: string | null): string {
  if (!day) return 'no call yet'
  const how = outcome?.trim()
  return how
    ? `last call ${day}, ${how.charAt(0).toLowerCase()}${how.slice(1)}`
    : `last call ${day}`
}
export const OPEN_ROLES = 'Open roles'
export const MONEY_RAISED = 'Money raised'
export const OWNER = 'Owner'
export const NO_OWNER = 'No owner'
export const LAST_CONTACT = 'Last contact'
export const NO_CONTACT = 'None yet'
export const OPEN_DEALS = 'Open deals'
export const OPEN_IN_HUBSPOT = 'Open in HubSpot'
/** Said after a link that leaves Contour, for a screen reader. */
export const NEW_TAB = ' (opens in a new tab)'

export const NOT_KNOWN_YET = 'Not known yet:'
/** Why now's "missing" lines, as what is not known yet (the backend's own few lines). */
export const MISSING_WORDS: Readonly<Record<string, string>> = {
  'No lease end or move-in year found': 'the lease end or move-in year',
  'No staff count found': 'the staff count',
  'Staff count from LinkedIn only': 'a staff count from more than LinkedIn',
  'No office size found': 'the office size',
  'No sign of an office change': 'a sign of an office change',
  'The sign has no date': 'the date of its main sign',
  'No decision maker named': 'who decides',
}
/** "a, b and c". */
export function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`
}

export const SCORED_TITLE = 'How we scored it'
export const SOURCES_TITLE = 'All sources'
/** The lead card's words for the boosters and the dampeners (PLAN-V30 T2-4, PLAN-V16). */
export const IN_FAVOUR = 'In its favour'
export const DAMPENERS = 'Dampeners'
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

/** The quiet line at the bottom: what it cost. */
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
/** The link to a company's other reports (its history, PLAN-V29 choice 19). */
export function historyWords(name: string): string {
  return `All reports of ${name}`
}

/** Where a value came from. */
export const SOURCE_WORDS: Record<ReportSource, string> = {
  web: 'Web research',
  hubspot: 'HubSpot',
  signalhire: 'Signal Hire',
  property_daily: 'Property Daily',
  arealytics: 'Arealytics',
  core_signal: 'Core Signal',
}
