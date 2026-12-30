/**
 * The words of a deal's page that starts with the action (PLAN-V32 Part 2, choices 11 to 18,
 * "Words on screen"), apart from the Deals tab's (`words.ts`): only the deal's page loads them, so
 * the first visit doesn't, nor the Research tab's names for a report's sources they use. All of it
 * is TBC at Al-khair's look. Words the plan doesn't give are marked "(ours)".
 *
 * PLAN-V40 ("Words on screen"): the verdict block, the scores' lost points, the gaps and Send to
 * {owner}, and Ask {owner}.
 */
import type { DealPerson, SinceItem, SinceLastContact } from '@/api/types'
import { daysBetween } from '@/apps/companies/dates'
// Read only: the Research tab's names for a report's sources (lane E's file).
import { SOURCE_WORDS } from '@/apps/research/words'
import { formatNumber, formatShortDate, formatTime, melbourneDate, pluralise } from '@/lib/format'
import { hostOf } from '@/lib/safe-href'
import { spanWords, type DealFlagId, type ScoreName } from './words'

/** The top bar (choice 11): "← Deals", then "Deal 3 of 20", Previous and Next. */
export const BACK_TO = 'Back to'
export const PREVIOUS = 'Previous'
export const NEXT = 'Next'

/**
 * The verdict block at the top (PLAN-V40 choice 15): its name for a screen reader, as it has no
 * heading on screen (ours), and its reasons' list (ours).
 */
export const VERDICT = 'Verdict'
export const REASONS = 'Reasons'

/**
 * What a score counted, at the top of its lost points (choice 16, ours): "7 of 10 checklist items
 * done." for Admin, an item each; "35 of 100 points." for Engagement, or "of 75" when our copy has
 * no meetings, which its note says.
 */
export function scoreSummary(name: ScoreName, got: number, of: number): string {
  return name === 'admin'
    ? `${formatNumber(got)} of ${pluralise(of, 'checklist item')} done.`
    : `${formatNumber(got)} of ${formatNumber(of)} points.`
}
/** A score that lost nothing (ours). */
export const NOTHING_LOST = 'Nothing is missing.'
/** One line's points: "10 of 40". */
export function pointsWords(got: number, of: number): string {
  return `${formatNumber(got)} of ${formatNumber(of)}`
}
/** The lost points' table, for a screen reader (ours): it shows no heads. */
export const LOST_HEADS = {
  caption: 'What it lost',
  what: 'What',
  found: 'Found',
  points: 'Points',
} as const

/**
 * The three checks that never count toward the rating (PLAN-V40 T1-3, `counts: false`), said
 * where the page lists checks (ours).
 */
export const NOT_IN_RATING = "Doesn't count toward the rating."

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

/**
 * The gaps (PLAN-V40 choice 17, "Words on screen"): the one line is the server's ("HubSpot needs 4
 * fixes: …", "HubSpot is up to date."); Show opens the three groups, in its order. "Hide" closes
 * them (ours).
 */
export const GAP_GROUPS = {
  missing: 'Missing',
  not_updated: 'Not updated for a while',
  doesnt_match: "Doesn't match",
} as const
export const SHOW = 'Show'
export const HIDE = 'Hide'
/**
 * A review's fill for an empty field this stage doesn't need, which isn't a gap: it keeps its row,
 * so Fill in HubSpot still offers it (ours, TBC at the look).
 */
export const ALSO_FROM_CALLS = 'Also from the calls'
/** A missing field's line from the calls, under its row (ours): "From the calls: …". */
export const FROM_THE_CALLS = 'From the calls:'

/** The deal's owner by first name, "Priya", or "the owner" when HubSpot has no name (ours). */
export function ownerFirstName(owner: string | null | undefined): string {
  const first = owner?.trim().split(/\s+/)[0]
  return first ? first : 'the owner'
}
/** Ask {owner} (PLAN-V40 choice 12): "Ask Priya", on someone else's deal. */
export function askOwnerTitle(owner: string | null | undefined): string {
  return `Ask ${ownerFirstName(owner)}`
}
/** Send to {owner} (choice 18): "Send to Priya". */
export function sendToWords(owner: string | null | undefined): string {
  return `Send to ${ownerFirstName(owner)}`
}
/** Its hold's line, counting down (ours): "Sending to Priya in 5 s." */
export function sendingToIn(owner: string | null | undefined): (seconds: number) => string {
  const name = ownerFirstName(owner)
  return (seconds) => `Sending to ${name} in ${formatNumber(seconds)} s.`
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
  // PLAN-V40 T1-3: the three engagement checks.
  no_meeting: 'A meeting was held lately',
  one_person: 'Not just one person reached',
  close_after_lease: 'The close date fits the lease end',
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

/** "Nothing new since the review on 3 Dec." when Review again finds nothing changed (PLAN-V40 choice 29). */
export function nothingNewWords(at: string, today: string = melbourneDate()): string {
  const day = melbourneDate(at)
  if (day === today) return "Nothing new since today's review."
  return `Nothing new since the review on ${formatShortDate(day, today)}.`
}

/** "2 lines left out: they had no source." (choice 16, kept from PLAN-V29). */
export function droppedWords(dropped: number): string {
  return `${pluralise(dropped, 'line')} left out: ${dropped === 1 ? 'it' : 'they'} had no source.`
}
