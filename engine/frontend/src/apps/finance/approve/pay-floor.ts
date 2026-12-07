/**
 * The earliest day a pay date can be (PLAN-V35 T2-6), worked out from what the page holds, so the
 * pay dialog's date field stops where the server would. The server checks it again.
 */
import type { Claim } from '@/api/hooks/finance'
import { melbourneDate } from '@/lib/format'

/** The earliest pay date a claim, or every one of a few, can take, and which day that is. */
export interface PayFloor {
  /** A day, YYYY-MM-DD. */
  day: string
  why: 'sent' | 'spent'
}

/**
 * The server's own floor for a pay date, from what the page holds: never before a claim's day of
 * the spend, and never before the Melbourne day it was last sent. For a few claims it is the
 * latest of theirs, so one date suits them all. Null with no claims.
 */
export function payFloor(claims: readonly Pick<Claim, 'spent_on' | 'sent_at'>[]): PayFloor | null {
  let floor: PayFloor | null = null
  for (const claim of claims) {
    const sent = melbourneDate(claim.sent_at)
    const own: PayFloor =
      claim.spent_on > sent ? { day: claim.spent_on, why: 'spent' } : { day: sent, why: 'sent' }
    if (floor === null || own.day > floor.day) floor = own
  }
  return floor
}
