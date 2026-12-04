/**
 * The Deals tab's words (PLAN-V29 "Words on screen": "This week on this deal: …", "Missing: …",
 * "Update HubSpot", "Make it a task", "Next deal"; PLAN-V31 "Words on screen": "Newest first", "By
 * rating", "Created 3 days ago", "Overdue 19 days", "Closes in 8 days", "Last contact 3 months
 * ago", "All 12", "Red 3"). The checks' own words ("Not contacted for 3 months: the CFO") come from
 * the backend. All of it is TBC at Al-khair's look, and the ratings' rules are TBC with Levi (L8).
 *
 * The list's dates in words count from the day the server checked the deals (`checked_on`, a
 * Melbourne day), so they agree with the checks' flags.
 */
import type { DealOwners, DealPage, DealRating, DealRow } from '@/api/types'
import { agoWords, daysBetween } from '@/apps/companies/dates'
import { formatNumber, pluralise } from '@/lib/format'
import { formatMoney, parseMoney } from '@/lib/money'

/** The list's two orders (PLAN-V31 choice 32). Newest first is the default. */
export type DealSort = 'newest' | 'rating'

/** One of the deal checks' ids, like `close_date_passed`: the list's `flag` filter. */
export type DealFlagId = NonNullable<DealRow['flag_ids']>[number]

/** Each rating group's count and open value, for the whole list (`DealPage.groups`). */
export type DealGroups = NonNullable<DealPage['groups']>
export type DealGroupTotal = DealGroups['all']

export const DEALS = 'Deals'
export const DEALS_PURPOSE = 'See each active deal rated red, amber or green, and what to do next.'
export const DEALS_DESCRIPTION =
  'Every active deal in HubSpot, newest first. Open one to see what to do this week.'

export const WHOSE = 'Whose deals'
export const ME = 'Me'
export const EVERYONE = 'Everyone'
/** The value the list takes for my deals, and for every deal. */
export const ME_ID = 'me'
export const EVERYONE_ID = 'everyone'

export const RATING_WORDS: Record<DealRating, string> = {
  red: 'Red',
  amber: 'Amber',
  green: 'Green',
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

/** What the review card says Claude's review is (PLAN-V29 choice 33). */
export const BY_CLAUDE =
  'Written by AI from the deal, its checks and its last calls. Check it before you act.'
/** What the review works on when the deal has no company: "Reviewing this deal" (PLAN-V31 T2-3). */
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
 * 3 red, 5 amber and 12 green." The counts are the owner's, before the rating and the search.
 * Since PLAN-V31 (choice 36) only a screen reader hears it: the rating switch shows the counts.
 */
export function countsSentence(page: DealPage): string {
  const { red, amber, green } = page.counts
  const all = red + amber + green
  const split = `${formatNumber(red)} red, ${formatNumber(amber)} amber and ${formatNumber(green)} green`
  const deals = pluralise(all, 'active deal')
  if (page.owner === ME_ID) return `You have ${deals}: ${split}.`
  if (page.owner === EVERYONE_ID || page.owner_name === null) return `${deals}: ${split}.`
  return `${page.owner_name} has ${deals}: ${split}.`
}

/** The rating switch's words, with the whole list's count once it is known: "All 12", "Red 3". */
export function withCount(label: string, total: DealGroupTotal | undefined): string {
  return total === undefined ? label : `${label} ${formatNumber(total.count)}`
}

/** A rating group's head: "3 deals worth A$1.25M", or "3 deals" when none has an amount. */
export function groupWords(total: DealGroupTotal): string {
  const deals = pluralise(total.count, 'deal')
  const value = formatMoney(total.value_aud, { currency: 'AUD', decimals: 0, compact: true })
  return (parseMoney(total.value_aud) ?? 0n) > 0n ? `${deals} worth ${value}` : deals
}

/** "12 days in stage". */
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
