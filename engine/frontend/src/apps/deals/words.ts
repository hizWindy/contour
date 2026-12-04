/**
 * The Deals tab's words (PLAN-V29 "Words on screen": "This week on this deal: …", "Missing: …",
 * "Update HubSpot", "Make it a task", "Next deal"). The checks' own words ("Not contacted for 3
 * months: the CFO") come from the backend. All of it is TBC at Al-khair's look, and the ratings'
 * rules are TBC with Levi (L8).
 */
import type { DealOwners, DealPage, DealRating } from '@/api/types'
import { formatNumber, pluralise } from '@/lib/format'

export const DEALS = 'Deals'
export const DEALS_PURPOSE = 'See each active deal rated red, amber or green, and what to do next.'
export const DEALS_DESCRIPTION =
  'Every active deal in HubSpot, red first. Open one to see what to do this week.'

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

/** "12 days in stage". */
export function daysInStage(days: number | null): string {
  return days === null ? 'Days in stage not known' : `${pluralise(days, 'day')} in stage`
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
