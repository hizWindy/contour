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
import type { DealOwners, DealPage, DealRating, DealRow, Schemas } from '@/api/types'
import { agoWords, daysBetween } from '@/apps/companies/dates'
import { formatNumber, pluralise } from '@/lib/format'
import { formatMoney, parseMoney } from '@/lib/money'

/**
 * The list's orders (PLAN-V31 choice 32, PLAN-V40 choice 19): newest first (the default), by
 * rating, and the lowest Admin or Engagement score first.
 */
export type DealSort = 'newest' | 'rating' | 'admin' | 'engagement'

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

/**
 * A deal's two scores (PLAN-V40 choices 1 to 3, "Words on screen"): Admin, the share of its HubSpot
 * checklist that's done, and Engagement, how much the client talks to us. Each is out of 100, in a
 * band: Strong from 75, Fair from 50, Weak below (TBC).
 */
export type ScoreName = 'admin' | 'engagement'
export type ScoreBand = NonNullable<Schemas['ScoreMark']['band']>
export const SCORE_NAMES: Record<ScoreName, string> = { admin: 'Admin', engagement: 'Engagement' }
export const BAND_WORDS: Record<ScoreBand, string> = {
  strong: 'Strong',
  fair: 'Fair',
  weak: 'Weak',
}
/** A score the server can't judge yet, like Engagement with no calls or meetings in our copy. */
export const NOT_KNOWN = 'not known'

/** A score on a deal's page: "Admin 70 · Fair", "Engagement not known". */
export function scoreWords(
  name: ScoreName,
  mark: { value: number | null; band: ScoreBand | null },
): string {
  if (mark.value === null) return `${SCORE_NAMES[name]} ${NOT_KNOWN}`
  const band = mark.band ? ` · ${BAND_WORDS[mark.band]}` : ''
  return `${SCORE_NAMES[name]} ${formatNumber(mark.value)}${band}`
}

/** A score on a list row (PLAN-V40 choice 19): "Admin 70", "Engagement not known". */
export function rowScoreWords(name: ScoreName, mark: { value: number | null }): string {
  return `${SCORE_NAMES[name]} ${mark.value === null ? NOT_KNOWN : formatNumber(mark.value)}`
}

/** The Order menu (choice 32; PLAN-V40 choice 19), and its name for a screen reader. */
export const SORT_WORDS: Record<DealSort, string> = {
  newest: 'Newest first',
  rating: 'By rating',
  admin: 'Lowest admin first',
  engagement: 'Lowest engagement first',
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
  // PLAN-V40 T1-3: the three engagement checks. They never count toward the rating.
  no_meeting: 'Only deals with no recent meeting.',
  one_person: 'Only deals where one person was reached.',
  close_after_lease: 'Only deals whose close date is after the lease ends.',
}
export const SHOW_ALL_DEALS = 'Show all deals'

export const NEXT_DEAL = 'Next deal'
export const PREVIOUS_DEAL = 'Previous deal'
export const THIS_WEEK = 'This week on this deal'
export const UPDATE_HUBSPOT = 'Update HubSpot'
export const MAKE_TASK = 'Make it a task'
export const REVIEW_AGAIN = 'Review again'
export const REVIEW_ANYWAY = 'Review anyway'
export const UNDO = 'Undo'

/**
 * What the review works on when the deal has no company: "Reviewing this deal" (PLAN-V31 T2-3).
 * Claude's review is marked with the shared AI-made mark (T2-5).
 */
export const THIS_DEAL = 'this deal'
/**
 * The quick review's mark (PLAN-V31 choice 9): while Claude's review is running or about to start,
 * and when none will come (reviews off, a Viewer, the day's limit, or it failed). Since PLAN-V40 the
 * screen says "AI", never "Claude"; the verdict block has the second one too.
 */
export const QUICK_COMING = "From the deal's checks. The AI review is on its way."
export const QUICK_ONLY = "From the deal's checks."
/** A quick review with no flag, no step and nothing missing. */
export const QUICK_NOTHING = 'The checks found nothing to act on.'
/** Why no review comes, when the server gives no reason of its own. */
export const NOT_REVIEWED = "AI hasn't reviewed this deal."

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
 * The list's column heads on a wide box (`row.tsx`, `ColumnHeads`). The same words label each
 * part of a deal's card on a narrow one, so a part is called the same at every width.
 */
export const COLUMN_HEADS = {
  deal: 'Deal',
  status: 'Status',
  stage: 'Stage',
  amount: 'Amount',
  timing: 'Timing',
  step: 'Next step',
  owner: 'Owner',
} as const

/**
 * How long the deal has sat in its stage, under the stage's name: "52 days in stage", "3 months
 * in stage" (the checks' span), "In stage since today". Nothing when its days aren't known.
 */
export function inStageWords(days: number | null): string | null {
  if (days === null) return null
  if (days <= 0) return 'In stage since today'
  return `${spanWords(days)} in stage`
}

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

/** The hold's line, counting down: "Updating HubSpot in 5 s." */
export function updatingIn(seconds: number): string {
  return `Updating HubSpot in ${formatNumber(seconds)} s.`
}

/** The task's hold: "Adding the task in 5 s." */
export function addingIn(seconds: number): string {
  return `Adding the task in ${formatNumber(seconds)} s.`
}
