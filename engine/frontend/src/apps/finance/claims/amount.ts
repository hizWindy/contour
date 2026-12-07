/**
 * A claim's amount as the person types it (PLAN-V35 T2-3, DESIGN.md "Fields forgive"). The field
 * takes any reasonable way of writing dollars and cents ("84.5", "$84.50", "A$1,250", "1 250.00")
 * and gives one strict text, "84.50", which goes to the server as it is.
 *
 * **Never a number.** The text is only tidied here: digits are moved, not added up, so no amount
 * goes through a floating point number. The server reads the text as an exact decimal, and its
 * answer (the amount and its GST) is what the pages show.
 */
import { compareMoney } from '@/lib/money'

/** The most whole-dollar digits an amount may have: the server's limit is A$100,000.00. */
const WHOLE_DIGITS = 6

/**
 * "A$1,250.5" gives "1250.50". Null for anything that isn't dollars and at most two digits of
 * cents, like "12.345", "ten" or "-5".
 */
export function amountText(typed: string): string | null {
  const text = typed.trim().replace(/^a?\$/i, '').replace(/[\s,]/g, '')
  const match = new RegExp(`^(\\d{0,${WHOLE_DIGITS.toString()}})(?:\\.(\\d{0,2}))?$`).exec(text)
  if (!match) return null
  const whole = match[1] ?? ''
  const cents = match[2] ?? ''
  if (whole === '' && cents === '') return null
  return `${whole.replace(/^0+(?=\d)/, '') || '0'}.${cents.padEnd(2, '0')}`
}

export type AmountCheck =
  { ok: true; text: string } | { ok: false; why: 'unreadable' | 'zero' | 'too_big' }

/** The typed amount, checked against the most one claim can be for (the server's `amount_max`). */
export function checkAmount(typed: string, max: string | null): AmountCheck {
  const text = amountText(typed)
  if (text === null) return { ok: false, why: 'unreadable' }
  if (compareMoney(text, '0') <= 0) return { ok: false, why: 'zero' }
  if (max !== null && compareMoney(text, max) > 0) return { ok: false, why: 'too_big' }
  return { ok: true, text }
}

/** True when the typed amount is more than the claim limit: the approver will see a flag. */
export function isOverLimit(typed: string, limit: string | null | undefined): boolean {
  const text = amountText(typed)
  return text !== null && !!limit && compareMoney(text, limit) > 0
}

/** True when a claim's GST is nothing: the "No GST" tick starts on. */
export function isNoGst(gst: string): boolean {
  return compareMoney(gst, '0') === 0
}
