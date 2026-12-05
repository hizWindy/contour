/**
 * The Deals tab's words (PLAN-V29 "Words on screen": "This week on this deal: …", "Missing: …",
 * "Update HubSpot", "Make it a task", "Next deal"; PLAN-V31 "Words on screen": "Newest first", "By
 * rating", "Created 3 days ago", "Overdue 19 days", "Closes in 8 days", "Last contact 3 months
 * ago", "All 12"). The checks' own words ("Not contacted for 3 months: the CFO") come from the
 * backend. All of it is TBC at Al-khair's look, and the ratings' rules are TBC with Levi (L8).
 *
 * **A rating in plain words** (PLAN-V32 T1-1, choices 8 and 9, TBC A2): Off track, Needs a look
 * and On track, never the colours' names, and never "At risk", which Reporting already says for
 * quiet or overdue deals. The codes (`red`, `amber`, `green`) stay where nobody reads them: the
 * API, the address (`rating=red`), the ticks and the tests' data.
 *
 * The list's dates in words count from the day the server checked the deals (`checked_on`, a
 * Melbourne day), so they agree with the checks' flags.
 */
import type {
  DealOwners,
  DealPage,
  DealPerson,
  DealRating,
  DealRow,
  SinceItem,
  SinceLastContact,
} from '@/api/types'
import { agoWords, daysBetween } from '@/apps/companies/dates'
// Read only: the Research tab's names for a report's sources (lane E's file).
import { SOURCE_WORDS } from '@/apps/research/words'
import { formatNumber, formatShortDate, formatTime, melbourneDate, pluralise } from '@/lib/format'
import { formatMoney, parseMoney } from '@/lib/money'
import { hostOf } from '@/lib/safe-href'

/** The list's two orders (PLAN-V31 choice 32). Newest first is the default. */
export type DealSort = 'newest' | 'rating'

/** One of the deal checks' ids, like `close_date_passed`: the list's `flag` filter. */
export type DealFlagId = NonNullable<DealRow['flag_ids']>[number]

/** Each rating group's count and open value, for the whole list (`DealPage.groups`). */
export type DealGroups = NonNullable<DealPage['groups']>
export type DealGroupTotal = DealGroups['all']

export const DEALS = 'Deals'
export const DEALS_PURPOSE =
  'See which active deals are off track or need a look, and what to do next.'
export const DEALS_DESCRIPTION =
  'Every active deal in HubSpot, newest first. Open one to see what to do this week.'

export const WHOSE = 'Whose deals'
export const ME = 'Me'
export const EVERYONE = 'Everyone'
/** The value the list takes for my deals, and for every deal. */
export const ME_ID = 'me'
export const EVERYONE_ID = 'everyone'

/**
 * A rating in words (choice 8): 2 flags or more are Off track (Terracotta, the octagon), 1 is Needs
 * a look (Ochre, the triangle) and none is On track (Olive, the circle with a tick, like
 * Reporting's On track).
 */
export const RATING_WORDS: Record<DealRating, string> = {
  red: 'Off track',
  amber: 'Needs a look',
  green: 'On track',
}

/** A rating group's list, by name, for a screen reader: "Deals off track". */
export const RATING_GROUP: Record<DealRating, string> = {
  red: 'Deals off track',
  amber: 'Deals that need a look',
  green: 'Deals on track',
}

/** The sort switch (choice 32), and its name for a screen reader. */
export const SORT_WORDS: Record<DealSort, string> = {
  newest: 'Newest first',
  rating: 'By rating',
}
export const ORDER = 'Order'

/**
 * The `flag` filter's line (PLAN-V31 T4-2 and T5-3), in plain words with the way back: "Only
 * deals whose close date passed." Reporting's Fix close dates opens the list so.
 */
export const FLAG_ONLY: Record<DealFlagId, string> = {
  close_date_passed: 'Only deals whose close date passed.',
  no_next_step: 'Only deals with no next step.',
  no_contact: 'Only deals with no recent contact.',
  stuck_in_stage: 'Only deals stuck in one stage.',
  senior_not_contacted: 'Only deals with a senior contact not contacted lately.',
  no_decision_maker: 'Only deals with no decision maker tagged.',
  incumbent_or_competitor: 'Only deals with a strong incumbent or a competitor named.',
  few_contacts: 'Only deals with one contact or none.',
}
export const SHOW_ALL_DEALS = 'Show all deals'

export const NEXT_DEAL = 'Next deal'
export const PREVIOUS_DEAL = 'Previous deal'
export const THIS_WEEK = 'This week on this deal'
export const UPDATE_HUBSPOT = 'Update HubSpot'
export const MAKE_TASK = 'Make it a task'
export const REVIEW_AGAIN = 'Review again'
export const UNDO = 'Undo'

/**
 * What the review works on when the deal has no company: "Reviewing this deal" (PLAN-V31 T2-3).
 * Claude's review is marked with the shared AI-made mark (T2-5).
 */
export const THIS_DEAL = 'this deal'
/**
 * The quick review's mark (PLAN-V31 choice 9): while Claude's review is running or about to start,
 * and when none will come (reviews off, a Viewer, the day's limit, or it failed).
 */
export const QUICK_COMING = "From the deal's checks. Claude's review is on its way."
export const QUICK_ONLY = "From the deal's checks."
/** A quick review with no flag, no step and nothing missing. */
export const QUICK_NOTHING = 'The checks found nothing to act on.'
/** Why no review comes, when the server gives no reason of its own. */
export const NOT_REVIEWED = "Claude hasn't reviewed this deal."

/** Sentence case for a field's label: Contour's own HubSpot fields come as "strong incumbent". */
export function firstUpper(label: string): string {
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** Who a picked owner is, on the picker's button. */
export function ownerWords(owner: string, owners: DealOwners | undefined): string {
  if (owner === ME_ID) return ME
  if (owner === EVERYONE_ID) return EVERYONE
  return owners?.owners.find((item) => item.owner_id === owner)?.name ?? 'An owner'
}

/**
 * The list's counts in one sentence (DESIGN.md "Explain the numbers"): "You have 20 active deals:
 * 3 off track, 5 need a look and 12 on track." The counts are the owner's, before the rating and
 * the search. Since PLAN-V31 (choice 36) only a screen reader hears it: the rating switch shows the
 * counts.
 */
export function countsSentence(page: DealPage): string {
  const { red, amber, green } = page.counts
  const all = red + amber + green
  const look = `${formatNumber(amber)} ${amber === 1 ? 'needs' : 'need'} a look`
  const split = `${formatNumber(red)} off track, ${look} and ${formatNumber(green)} on track`
  const deals = pluralise(all, 'active deal')
  if (page.owner === ME_ID) return `You have ${deals}: ${split}.`
  if (page.owner === EVERYONE_ID || page.owner_name === null) return `${deals}: ${split}.`
  return `${page.owner_name} has ${deals}: ${split}.`
}

/**
 * The rating switch's words, with the whole list's count once it is known: "All 12", "Off track
 * 3".
 */
export function withCount(label: string, total: DealGroupTotal | undefined): string {
  return total === undefined ? label : `${label} ${formatNumber(total.count)}`
}

/** A rating group's head: "3 deals worth A$1.25M", or "3 deals" when none has an amount. */
export function groupWords(total: DealGroupTotal): string {
  const deals = pluralise(total.count, 'deal')
  const value = formatMoney(total.value_aud, { currency: 'AUD', decimals: 0, compact: true })
  return (parseMoney(total.value_aud) ?? 0n) > 0n ? `${deals} worth ${value}` : deals
}

/**
 * "12 days in stage". The list says the stage with its days now (`stageWords`); this stays for a
 * page that still says the days alone.
 */
export function daysInStage(days: number | null): string {
  return days === null ? 'Days in stage not known' : `${pluralise(days, 'day')} in stage`
}

/**
 * How long, as the checks say it (`checks.py` `span`): "1 day", "19 days", then months from 60
 * days ("3 months"). The same words as the flags', so "Overdue 3 months" and "The close date
 * passed 3 months ago" agree.
 */
export function spanWords(days: number): string {
  if (days >= 60) return `${formatNumber(Math.floor(days / 30))} months`
  return pluralise(days, 'day')
}

/**
 * The stage and how long the deal has sat in it, in one part (PLAN-V32 T1-4, choice 10): "Proposal
 * for 52 days", "Proposal for 3 months" (the checks' span, as "In this stage for 3 months" says
 * it), "Proposal since today". The stage alone when its days aren't known, and "Stage not known"
 * with no stage.
 */
export function stageWords(stage: string | null | undefined, days: number | null): string {
  const name = stage?.trim()
  if (!name) return 'Stage not known'
  if (days === null) return name
  if (days <= 0) return `${name} since today`
  return `${name} for ${spanWords(days)}`
}

/**
 * The owner's name, short (PLAN-V32 T1-4, choice 10): their first name and the first letter of
 * their last, "Priya N." for "Priya Nair". One name stays as it is. Initials alone said too little.
 */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const first = words[0] ?? ''
  const last = words.length > 1 ? words.at(-1) : undefined
  const letter = last ? Array.from(last.replace(/[^\p{L}\p{N}]/gu, ''))[0] : undefined
  return letter ? `${first} ${letter.toUpperCase()}.` : first
}

/** A row's owner, when HubSpot names none. */
export const NO_OWNER = 'No owner'

/**
 * The quiet header row over line 2's parts, on a laptop (PLAN-V32 T1-4): what each lined-up part
 * is. The owner's only in the Everyone view.
 */
export const LINE_TWO_HEADS = {
  stage: 'Stage',
  amount: 'Amount',
  close: 'Close date',
  step: 'Next step',
  owner: 'Owner',
} as const

/** "Created 3 days ago", "Created today". An export's deal has no created date. */
export function createdWords(date: string | null | undefined, today: string): string {
  return date ? `Created ${agoWords(date, today)}` : 'No created date'
}

/** "Last contact 3 months ago", "Last contact today". */
export function lastContactWords(date: string | null, today: string): string {
  return date ? `Last contact ${agoWords(date, today)}` : 'No contact on record'
}

/** The close date in words, and whether it has passed (a Terracotta badge). */
export interface CloseWords {
  words: string
  overdue: boolean
}

/**
 * "Overdue 19 days", "Closes today", "Closes tomorrow", "Closes in 8 days", "Closes in 3 months",
 * "No close date". The date passed when it is before the day of the checks, as the
 * `close_date_passed` check says.
 */
export function closeWords(date: string | null, today: string): CloseWords {
  if (!date) return { words: 'No close date', overdue: false }
  const days = daysBetween(today, date)
  if (days < 0) return { words: `Overdue ${spanWords(-days)}`, overdue: true }
  if (days === 0) return { words: 'Closes today', overdue: false }
  if (days === 1) return { words: 'Closes tomorrow', overdue: false }
  return { words: `Closes in ${spanWords(days)}`, overdue: false }
}

/** "Deal 3 of 20". */
export function placeWords(position: number | null, total: number): string | null {
  return position === null ? null : `Deal ${formatNumber(position)} of ${formatNumber(total)}`
}

/*
 * A deal's page that starts with the action (PLAN-V32 Part 2, choices 11 to 18, "Words on
 * screen"). All of it is TBC at Al-khair's look. Words the plan doesn't give are marked "(ours)".
 */

/** The top bar (choice 11): "← Deals", then "Deal 3 of 20", Previous and Next. */
export const BACK_TO = 'Back to'
export const PREVIOUS = 'Previous'
export const NEXT = 'Next'

/** The box at the top (choice 13), and its right half. */
export const DO_THIS_WEEK = 'Do this week'
export const WHERE_IT_STANDS = 'Where it stands'
/** The left column (choice 14). */
export const NEXT_STEPS = 'Next steps'
export const ASK_NEXT = 'Ask on the next call'
/** The side panel (choice 15). */
export const PEOPLE = 'People'
export const IN_HUBSPOT = 'In HubSpot'
/** The bottom (choice 16). */
export const SUGGESTED_EMAIL = 'Suggested email'
/** Since your last contact (choice 17): the report it comes from. */
export const RESEARCH_REPORT = 'Research report'

/** A button for each action (choice 18), and the missing fields' two (choice 14). */
export const DRAFT_EMAIL = 'Draft the email'
export const CALL = 'Call'
export const FILL_IN_HUBSPOT = 'Fill in HubSpot'
export const OPEN_IN_HUBSPOT = 'Open in HubSpot'
/** A link that leaves Contour, for a screen reader (ours, as the rest of the site says it). */
export const NEW_TAB = '(opens in a new tab)'

/** "Missing for the Proposal stage" (choice 14); "Missing for this stage" with no stage (ours). */
export function missingTitle(stage: string | null | undefined): string {
  const name = stage?.trim()
  return name ? `Missing for the ${name} stage` : 'Missing for this stage'
}

/** "Risks · 2" (choice 15); "Risks" alone when no check flags the deal (ours). */
export function risksTitle(flags: number): string {
  return flags > 0 ? `Risks · ${formatNumber(flags)}` : 'Risks'
}

/**
 * The clear checks in one line (choice 15): "6 other checks clear" beside the risks, and with
 * none, "All 8 checks clear", or "6 checks clear" when some can't say yet (ours).
 */
export function clearWords(clear: number, flags: number, total: number): string {
  if (flags > 0) return `${pluralise(clear, 'other check')} clear`
  if (clear === total) return `All ${pluralise(clear, 'check')} clear`
  return `${pluralise(clear, 'check')} clear`
}

/** "All checks · 8" and "All HubSpot fields · 14" (choice 16): the deal's own counts. */
export function allChecksTitle(count: number): string {
  return `All checks · ${formatNumber(count)}`
}
export function allFieldsTitle(count: number): string {
  return `All HubSpot fields · ${formatNumber(count)}`
}

/**
 * A clear check's name (ours), for "All checks": the check's own words say only what it found,
 * and a clear check found nothing.
 */
export const CHECK_CLEAR: Readonly<Record<DealFlagId, string>> = {
  close_date_passed: 'The close date is still ahead',
  no_next_step: 'A next step is set',
  no_contact: 'Contacted lately',
  stuck_in_stage: 'Not stuck in its stage',
  senior_not_contacted: 'Senior contacts reached lately',
  no_decision_maker: 'A decision maker is tagged',
  incumbent_or_competitor: 'No strong incumbent or competitor named',
  few_contacts: 'Two contacts or more',
}

/**
 * The close date in words, for the header (choice 12): "closes 19 Dec, in 15 days", "closes
 * today", "closes 1 Dec, tomorrow", and when it passed, "close date passed 11 Nov, 19 days ago"
 * (the check's own words, with the day). Null with no close date: the part is left out.
 */
export function closeLine(
  date: string | null,
  today: string,
): { words: string; overdue: boolean } | null {
  if (!date) return null
  const days = daysBetween(today, date)
  const day = formatShortDate(date, today)
  if (days < 0) return { words: `close date passed ${day}, ${spanWords(-days)} ago`, overdue: true }
  if (days === 0) return { words: 'closes today', overdue: false }
  if (days === 1) return { words: `closes ${day}, tomorrow`, overdue: false }
  return { words: `closes ${day}, in ${spanWords(days)}`, overdue: false }
}

/** A word that starts a phrase inside a line: "No answer" reads "no answer" after a comma. */
function firstLower(words: string): string {
  return words.charAt(0).toLowerCase() + words.slice(1)
}

/**
 * A contact's last call and how it went (choice 15), from `last_call` and `last_call_outcome`:
 * "last call 2 Nov, connected" when HubSpot's outcome says Connected, "last tried 2 Nov, no
 * answer" for any other, "last call 2 Nov" with none. With no call: today's "last contact 2 Nov",
 * or "no contact on record".
 */
export function personCallWords(
  person: Pick<DealPerson, 'last_call' | 'last_call_outcome' | 'last_contact'>,
  today: string,
): string {
  const call = person.last_call
  if (call) {
    const day = formatShortDate(call, today)
    const outcome = person.last_call_outcome?.trim()
    if (!outcome) return `last call ${day}`
    if (outcome.toLowerCase() === 'connected') return `last call ${day}, connected`
    return `last tried ${day}, ${firstLower(outcome)}`
  }
  return person.last_contact
    ? `last contact ${formatShortDate(person.last_contact, today)}`
    : 'no contact on record'
}

/**
 * "Since your last contact · call on 2 Nov" (choice 17), "· 2 Nov" when that contact wasn't a
 * call, and "· none on record" with no contact.
 */
export function sinceTitle(
  since: Pick<SinceLastContact, 'last_contact' | 'by_call'>,
  today: string,
): string {
  const day = since.last_contact ? formatShortDate(since.last_contact, today) : null
  const when = day ? (since.by_call ? `call on ${day}` : day) : 'none on record'
  return `Since your last contact · ${when}`
}

/**
 * A sign's date, short (choice 17): "2 Dec", and a month the report gives as `YYYY-MM` as "Nov",
 * each with the year only when it isn't this year. Never the raw date.
 */
export function sinceDate(date: string, today: string): string {
  if (/^\d{4}-\d{2}$/.test(date)) {
    // The month's 15th is in that month in every time zone; its day is dropped.
    return formatShortDate(`${date}-15`, today).replace(/^\d+ /, '')
  }
  return formatShortDate(date, today)
}

/**
 * A sign's source, by name (choice 17): Property Daily, Arealytics, Core Signal, HubSpot or Signal
 * Hire as the research report names them, and for a web page its site ("seek.com.au"). A source
 * this page has no name for yet goes by its site too. "Web page" when there is no link (ours).
 */
export function sinceSource(item: Pick<SinceItem, 'source' | 'source_url'>): string {
  const named =
    item.source === 'web'
      ? undefined
      : (SOURCE_WORDS as Partial<Record<string, string>>)[item.source]
  return named ?? hostOf(item.source_url) ?? 'Web page'
}

/**
 * What the review read, after the AI-made mark's "Written by AI" (choice 16, TBC with PLAN-V31
 * T2-5's look): "from the deal, its checks and 3 calls", "..., 3 calls and the research report".
 * The calls are those its lines cite, or the count the server sent while it read: said only when
 * known.
 */
export function readFromWords(calls: number | null, report: boolean): string {
  const parts = ['the deal', 'its checks']
  if (calls !== null && calls > 0) parts.push(pluralise(calls, 'call'))
  if (report) parts.push('the research report')
  const last = parts.pop() ?? ''
  return `from ${parts.join(', ')} and ${last}`
}

/** "Check it before you act." (choice 16): the AI-made mark's ask, for a review nobody sends. */
export const CHECK_BEFORE_ACT = 'Check it before you act.'

/**
 * When the review was made (choice 16): "Reviewed today, 7:02 am.", "Reviewed yesterday, 4:10
 * pm.", "Reviewed 28 Nov, 7:02 am.", in Melbourne time.
 */
export function reviewedWords(at: string, today: string = melbourneDate()): string {
  const day = melbourneDate(at)
  const time = formatTime(at)
  if (day === today) return `Reviewed today, ${time}.`
  if (daysBetween(day, today) === 1) return `Reviewed yesterday, ${time}.`
  return `Reviewed ${formatShortDate(day, today)}, ${time}.`
}

/** "2 lines left out: they had no source." (choice 16, kept from PLAN-V29). */
export function droppedWords(dropped: number): string {
  return `${pluralise(dropped, 'line')} left out: ${dropped === 1 ? 'it' : 'they'} had no source.`
}

/** The hold's line, counting down: "Updating HubSpot in 5 s." */
export function updatingIn(seconds: number): string {
  return `Updating HubSpot in ${formatNumber(seconds)} s.`
}

/** The task's hold: "Adding the task in 5 s." */
export function addingIn(seconds: number): string {
  return `Adding the task in ${formatNumber(seconds)} s.`
}
