/**
 * Money on the meeting screen. Its routes send whole cents, which the app's one helper turns into
 * the decimal string the money parts read (`centsOrNull`, `src/lib/money.ts`). Australian dollars
 * throughout.
 */
import { centsOrNull, formatMoney } from '@/lib/money'

/** "A$2.4M": short, for a total read across a room. */
export function shortAud(cents: number | null | undefined): string {
  return formatMoney(centsOrNull(cents), { currency: 'AUD', compact: true })
}
