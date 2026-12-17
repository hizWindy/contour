/**
 * Money in cents, as the meeting's routes send it, for the money parts: `Money` and
 * `formatMoney` read a decimal string ("2400000"), never a number. Australian dollars throughout.
 */
import { formatMoney, moneyToString } from '@/lib/money'

/** A cents amount as the decimal string the money parts read, or null for none. */
export function centsToMoney(cents: number | null | undefined): string | null {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return null
  return moneyToString(BigInt(Math.round(cents)) * 10_000n)
}

/** "A$2.4M": short, for a total read across a room. */
export function shortAud(cents: number | null | undefined): string {
  return formatMoney(centsToMoney(cents), { currency: 'AUD', compact: true })
}
