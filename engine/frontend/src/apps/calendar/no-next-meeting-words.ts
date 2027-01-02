/** The words of "Deals with no next meeting" (PLAN-V41 T2-10, choice 27). Simple functions only. */
import { pluralise } from '@/lib/format'
import { BOOK } from './view-words'

export const NO_NEXT_MEETING = 'Deals with no next meeting'
export const LOADING_DEALS = 'Loading your deals.'
export const DEALS_FAILED = "Your deals couldn't be loaded."
export const SEE_ALL_DEALS = 'See all your deals'

/**
 * "3 deals have no next meeting in the next 60 days." The days are how far ahead our copy of
 * HubSpot sees: a meeting later than that isn't known.
 */
export function dealsSentence(total: number, daysAhead: number): string {
  const have = total === 1 ? 'has' : 'have'
  return `${pluralise(total, 'deal')} ${have} no next meeting in the next ${String(daysAhead)} days.`
}

/** After it, when there are more than the list shows. */
export function closeFirst(shown: number): string {
  return `These ${String(shown)} close first.`
}

/** What the times in the list are, once for all of them, as a booking card says it of its own. */
export const TIMES_ARE_FREE = 'Each time is free in your Outlook.'

export const NOTHING_TO_BOOK = 'No deals to book for.'
export const NOTHING_TO_BOOK_WHY =
  'Each of your open deals has a meeting, a booking or a next activity.'

/** "Book", to a screen reader: "Book Northwind, Wed 9 Dec, 10:00 am". */
export function bookDeal(company: string, time: string | null | undefined): string {
  return time ? `${BOOK} ${company}, ${time}` : `${BOOK} ${company}`
}
