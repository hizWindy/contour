/**
 * A job's money (PLAN-V35 Part 4). The server keeps every amount as whole cents, an integer, and
 * so does this page: an amount is never a float. Reading a typed amount and writing one out are
 * done on the digits themselves, with no division.
 *
 * - **Writing:** `A$1,250,000`, or `A$1,250.50` when it has cents. A credit is `-A$5,000`.
 * - **Reading forgives** (DESIGN.md "Fields forgive"): "$1.5M", "1,500,000", "1.5m" and
 *   "A$1500000" are the same budget. Only a value it truly can't read gets an error, in plain
 *   words. An amount finer than a cent is one of those: it is never rounded on the quiet.
 * - **A share of the work done** is a whole number from 0 to 100: "60" or "60%".
 *
 * Pure code, tested without a page (`money.test.ts`).
 */
import { formatMoney } from '@/lib/money'

/** The most the server keeps: A$1,000,000,000, in cents (`CENTS_MAX` in `apps/ops/tables.py`). */
export const CENTS_MAX = 100_000_000_000

/** Whole cents as a Decimal string, the form `formatMoney` reads: 125050 gives "1250.50". */
export function centsToDecimal(cents: number): string {
  const whole = Math.trunc(cents)
  const digits = Math.abs(whole).toString().padStart(3, '0')
  const sign = whole < 0 ? '-' : ''
  return `${sign}${digits.slice(0, -2)}.${digits.slice(-2)}`
}

/** `A$1,250,000`, or `A$1,250.50` when the amount has cents. Never rounded. */
export function audText(cents: number): string {
  return formatMoney(centsToDecimal(cents), {
    currency: 'AUD',
    decimals: Math.trunc(cents) % 100 === 0 ? 0 : 2,
  })
}

/** An amount as a field shows it for editing: "1,250,000" or "1,250.50". Empty for none. */
export function audField(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return ''
  return formatMoney(centsToDecimal(cents), {
    currency: 'AUD',
    bare: true,
    decimals: Math.trunc(cents) % 100 === 0 ? 0 : 2,
  })
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

export const MONEY_HELP = 'Type an amount in dollars, like 1,250,000 or 1.25m.'
const TOO_FINE = 'Use dollars and cents, like 1,250.50.'
const TOO_BIG = 'That is more than A$1,000,000,000. Check the amount.'
const NOT_BELOW_ZERO = "This can't be below zero."

/** How many zeros each ending adds to dollars. */
const ENDINGS: Readonly<Record<string, number>> = { '': 0, k: 3, m: 6, b: 9 }

/**
 * A typed amount as whole cents. Empty gives `null` (no amount). `signed` lets a minus through,
 * for a variation that is a credit.
 */
export function parseAud(text: string, signed = false): Parsed<number | null> {
  const typed = text.trim()
  if (typed === '') return { ok: true, value: null }
  const plain = typed
    .toLowerCase()
    .replace(/−/g, '-') // a typed minus sign
    .replace(/aud|a\$|\$|,|\s/g, '')
    .replace(/million$/, 'm')
    .replace(/thousand$/, 'k')
  const match = /^(-?)(\d*)(?:\.(\d*))?([kmb]?)$/.exec(plain)
  const [, minus = '', whole = '', part = '', ending = ''] = match ?? []
  if (!match || (whole === '' && part === '')) return { ok: false, error: MONEY_HELP }
  if (minus !== '' && !signed) return { ok: false, error: NOT_BELOW_ZERO }
  // Dollars to cents is two more places, and an ending adds its zeros: the point moves right.
  const places = (ENDINGS[ending] ?? 0) + 2
  const kept = part.replace(/0+$/, '')
  if (kept.length > places) return { ok: false, error: TOO_FINE }
  const digits = `${whole}${kept.padEnd(places, '0')}`.replace(/^0+(?=\d)/, '')
  if (digits.length > 13) return { ok: false, error: TOO_BIG }
  const cents = Number(digits)
  if (cents > CENTS_MAX) return { ok: false, error: TOO_BIG }
  return { ok: true, value: minus !== '' && cents !== 0 ? -cents : cents }
}

export const PERCENT_HELP = 'Type a whole number from 0 to 100.'

/** "60" or "60%" as a whole number from 0 to 100. Empty gives `null`. */
export function parsePercent(text: string): Parsed<number | null> {
  const typed = text.trim().replace(/\s*%$/, '')
  if (typed === '') return { ok: true, value: null }
  if (!/^\d{1,3}$/.test(typed)) return { ok: false, error: PERCENT_HELP }
  const value = Number(typed)
  return value <= 100 ? { ok: true, value } : { ok: false, error: PERCENT_HELP }
}

/**
 * Spent as a share of what it is held against, as a whole per cent, for the row's small bar and
 * its words. Null with nothing to hold it against (no budget, or one of zero or less).
 */
export function spentShare(spent: number, against: number | null): number | null {
  if (against === null || against <= 0) return null
  // Whole cents in, a whole per cent out: an integer division, rounded half up.
  return Math.floor((spent * 200 + against) / (against * 2))
}
