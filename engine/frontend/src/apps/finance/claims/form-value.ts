/**
 * What the claim form holds and how it is checked (PLAN-V35 T2-3, choices 12 to 14), apart from
 * the form's own drawing (`form.tsx`), so each rule has a test of its own.
 *
 * - **Money is text.** The amount is typed as dollars and cents and tidied to one strict text
 *   (`amount.ts`); the server reads it. GST isn't worked out here: left alone, the server takes the
 *   amount divided by 11, and "No GST on this receipt" sends 0.00.
 * - **A change sends only what changed** (`patchOf`). A new amount goes with no GST beside it, so
 *   the server works the GST out again.
 */
import { fieldErrorMap, type ApiProblem } from '@/api/client'
import type { Claim, ClaimFormInfo, ClaimPatch, JobKind } from '@/api/hooks/finance'
import { melbourneDate } from '@/lib/format'
import { compareMoney, formatMoney } from '@/lib/money'
import { amountTooBig, FIELD_WORDS, NO_CLIENT } from '../words'
import { checkAmount, isNoGst } from './amount'
import type { PickedReceipt } from './receipt'

/** The job a claim has, or will have. */
export interface PickedJob {
  kind: JobKind
  id: string | null
  label: string
}

export const NO_JOB: PickedJob = { kind: 'none', id: null, label: NO_CLIENT }

/** The most letters each text takes (the server's limits). */
export const WHAT_FOR_MAX = 200
export const NOTE_MAX = 2000

/** What the form holds, as typed. */
export interface FormValue {
  receipt: PickedReceipt | null
  day: string
  whatFor: string
  category: string
  amount: string
  noGst: boolean
  job: PickedJob
  note: string
}

/** A new claim's start: today in Melbourne, no client, nothing typed. */
export function emptyForm(today: string = melbourneDate()): FormValue {
  return {
    receipt: null,
    day: today,
    whatFor: '',
    category: '',
    amount: '',
    noGst: false,
    job: NO_JOB,
    note: '',
  }
}

/** A claim's own values, to change. */
export function formOf(claim: Claim): FormValue {
  return {
    receipt: null,
    day: claim.spent_on,
    whatFor: claim.what_for,
    category: claim.category.key,
    amount: claim.amount,
    noGst: isNoGst(claim.gst),
    job: { kind: claim.job.kind, id: claim.job.id ?? null, label: claim.job.label },
    note: claim.note ?? '',
  }
}

export type FieldName = 'receipt' | 'day' | 'whatFor' | 'category' | 'amount' | 'job' | 'note'
export type Errors = Partial<Record<FieldName, string>>

/** The server's field names, as the form's. */
const SERVER_FIELDS: Readonly<Record<string, FieldName>> = {
  file: 'receipt',
  spent_on: 'day',
  what_for: 'whatFor',
  category: 'category',
  amount: 'amount',
  gst: 'amount',
  job_kind: 'job',
  job_id: 'job',
  note: 'note',
}

/** The fields in the order they are on screen: the first wrong one takes the focus. */
export const ORDER: readonly FieldName[] = [
  'receipt',
  'day',
  'whatFor',
  'category',
  'amount',
  'job',
  'note',
]

/** Whether a field's own value differs between two forms. The amount's error is the GST tick's
 *  too: the server names both `amount`. */
const CHANGED: Readonly<Record<FieldName, (before: FormValue, after: FormValue) => boolean>> = {
  receipt: (before, after) => before.receipt !== after.receipt,
  day: (before, after) => before.day !== after.day,
  whatFor: (before, after) => before.whatFor !== after.whatFor,
  category: (before, after) => before.category !== after.category,
  amount: (before, after) => before.amount !== after.amount || before.noGst !== after.noGst,
  job: (before, after) => before.job.kind !== after.job.kind || before.job.id !== after.job.id,
  note: (before, after) => before.note !== after.note,
}

/**
 * The errors still to show after a change: a field that was just changed loses its error, since
 * what it said is about the old value. The other fields keep theirs until the next Send. Nothing
 * to clear gives the same object back.
 */
export function clearChanged(errors: Errors, before: FormValue, after: FormValue): Errors {
  const kept = ORDER.filter((name) => name in errors && !CHANGED[name](before, after))
  if (kept.length === Object.keys(errors).length) return errors
  const left: Errors = {}
  for (const name of kept) {
    const words = errors[name]
    if (words !== undefined) left[name] = words
  }
  return left
}

/** What is wrong with the form, field by field, and the amount as one strict text when it reads. */
export function checkForm(
  value: FormValue,
  info: Pick<ClaimFormInfo, 'amount_max'>,
  today: string = melbourneDate(),
): { errors: Errors; amount: string | null } {
  const errors: Errors = {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.day)) errors.day = FIELD_WORDS.day
  else if (value.day > today) errors.day = FIELD_WORDS.dayLate
  if (value.whatFor.trim() === '') errors.whatFor = FIELD_WORDS.whatFor
  if (value.category === '') errors.category = FIELD_WORDS.category
  const amount = checkAmount(value.amount, info.amount_max)
  if (!amount.ok) {
    errors.amount =
      amount.why === 'zero'
        ? FIELD_WORDS.amountZero
        : amount.why === 'too_big'
          ? amountTooBig(formatMoney(info.amount_max, { currency: 'AUD' }))
          : FIELD_WORDS.amount
  }
  return { errors, amount: amount.ok ? amount.text : null }
}

/** The server's wrong fields (a 422), as the form's. */
export function serverErrors(problem: ApiProblem): Errors {
  const errors: Errors = {}
  for (const [name, message] of Object.entries(fieldErrorMap(problem))) {
    const field = Object.hasOwn(SERVER_FIELDS, name) ? SERVER_FIELDS[name] : undefined
    if (field && !(field in errors)) errors[field] = message
  }
  return errors
}

/** Only what changed goes to the server. The money goes as text. */
export function patchOf(claim: Claim, value: FormValue, amount: string): ClaimPatch {
  const patch: ClaimPatch = {}
  if (value.day !== claim.spent_on) patch.spent_on = value.day
  if (value.whatFor.trim() !== claim.what_for) patch.what_for = value.whatFor.trim()
  if (value.category !== claim.category.key) patch.category = value.category
  // A new amount with no GST beside it is the usual eleventh, by the server; "No GST" sends 0.
  if (compareMoney(amount, claim.amount) !== 0 || value.noGst !== isNoGst(claim.gst)) {
    patch.amount = amount
    if (value.noGst) patch.gst = '0.00'
  }
  if (value.job.kind !== claim.job.kind || value.job.id !== (claim.job.id ?? null)) {
    patch.job_kind = value.job.kind
    if (value.job.kind !== 'none' && value.job.id !== null) patch.job_id = value.job.id
  }
  if (value.note.trim() !== (claim.note ?? '')) patch.note = value.note.trim()
  return patch
}
