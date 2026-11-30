/**
 * The words of My accounts (PLAN-V29 T4-2, choices 26 and 27): Research's My accounts view, Today's
 * "Worth a call this month" and Companies' "Worth a call" filter. "Worth a call this month" and
 * "Jump on this now" are the plan's own; every other line here is new, so it is TBC until
 * Al-khair's look. A small file of its own, so Today and Companies don't load the Research tab's
 * words with it.
 */
import { formatDate, formatMonthYear, formatNumber, pluralise } from '@/lib/format'

export const MY_ACCOUNTS = 'My accounts'
export const WORTH_A_CALL = 'Worth a call'
export const WORTH_A_CALL_THIS_MONTH = 'Worth a call this month'
export const JUMP_NOW = 'Jump on this now'

/** "50 companies worth a call in December 2026." */
export function pickedWords(total: number, month: string | null): string {
  const what = `${pluralise(total, 'company', 'companies')} worth a call`
  return month ? `${what} in ${formatMonthYear(month)}.` : `${what}.`
}
/** "2 to jump on now." */
export function jumpWords(count: number): string {
  return `${formatNumber(count)} to jump on now.`
}
export const SCAN_OFF = "The monthly scan is off, so this list won't be renewed."
export function nextScanWords(day: string): string {
  return `Next scan: ${formatDate(day)}.`
}

export const PICKS_LABEL = 'Your accounts worth a call'
export const LOADING_PICKS = 'Loading your accounts.'
export const PICKS_FAILED = "Your accounts couldn't be loaded."
export const NO_PICKS = 'No accounts to call yet.'
/** When the server gives no reason (it always should). */
export const NO_PICKS_WHY = 'The monthly scan picks them from your HubSpot companies.'
export function whyWords(company: string): string {
  return `Why ${company}`
}
export function staffWords(staff: number): string {
  return `${formatNumber(staff)} staff`
}
export function lastActivityWords(day: string | null): string {
  return day ? `Last activity ${formatDate(day)}` : 'No activity on record'
}
export function rankWords(rank: number): string {
  return `Number ${formatNumber(rank)}`
}
/** Today's part, under its top 5: the rest are in Research. */
export function seeAllWords(total: number): string {
  return `See all ${formatNumber(total)} in My accounts`
}

// Companies' filter (choice 27)
export const WORTH_HINT = 'Only your HubSpot companies picked for a call this month.'
export const WORTH_EMPTY = 'None of your companies is picked to call this month.'
export const WORTH_EMPTY_WHY = 'My accounts in Research says why.'
export const OPEN_MY_ACCOUNTS = 'Open My accounts'
