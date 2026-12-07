/**
 * The addresses of Finance's two pages (PLAN-V35 T2-3), so a link opens the same list, and Back
 * and a reload keep it. An address that asks for something unknown gets the default, never an
 * error: only values the server would take are ever sent to it.
 *
 * - **My claims:** `/finance/claims?status=sent_back&page=2`, with `?claim=<id>` for one claim
 *   and `?new=1` for the New claim form.
 * - **Claims to approve:** `/finance/approve` with the list's own filters, by the same names and
 *   values as the server's list takes, so Today's and Reporting's links open the list that their
 *   number counted (`engine/backend/apps/finance/links.py`):
 *
 *       ?status=sent&status=approved&age=8%2B
 *       ?status=paid&paid_month=2026-12
 *       ?flag=any&status=sent&status=approved
 *       ?category=travel&month=2026-12&status=sent&status=approved&status=paid
 *
 *   No `status` is every step, as on the server. `sort` is left out for the longest wait first.
 *   `age=8+` typed by hand reads as "8 " (a plus is a space in an address): both mean 8 days or
 *   more.
 */
import type { ApproverQuery, ClaimStatus, MyClaimsQuery } from '@/api/hooks/finance'
import { CLAIMS_PAGE } from '@/api/hooks/finance'

export const CLAIM_STATUSES: readonly ClaimStatus[] = [
  'sent',
  'approved',
  'paid',
  'sent_back',
  'withdrawn',
]

export type FlagFilter = NonNullable<ApproverQuery['flag']>
export const FLAG_FILTERS: readonly FlagFilter[] = ['any', 'no_receipt', 'over_limit', 'waiting']

export type AgeFilter = NonNullable<ApproverQuery['age']>
export const AGE_FILTERS: readonly AgeFilter[] = ['0-2', '3-7', '8+']

export type ListOrder = NonNullable<ApproverQuery['sort']>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** A category's key, as the server takes it. */
const CATEGORY_KEY = /^[a-z][a-z0-9_]{1,39}$/
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/
/** The most days "paid in the last N days" takes (the server's limit). */
const PAID_DAYS_MAX = 366

function isStatus(value: string | null): value is ClaimStatus {
  return CLAIM_STATUSES.some((status) => status === value)
}

function idOf(value: string | null): string | null {
  return value !== null && UUID.test(value) ? value.toLowerCase() : null
}

/** The page asked for, from 1. Anything else is the first page. */
function pageOf(value: string | null): number {
  return value !== null && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : 1
}

function writePage(next: URLSearchParams, page: number): void {
  if (page <= 1) next.delete('page')
  else next.set('page', String(page))
}

// --- My claims ------------------------------------------------------------------------------------

export interface MyClaimsAddress {
  /** Only this step. Null: every step. */
  status: ClaimStatus | null
  page: number
  /** The claim whose panel is open. */
  claim: string | null
  /** The New claim form is open. */
  form: boolean
}

export function readMyClaims(params: URLSearchParams): MyClaimsAddress {
  const status = params.get('status')
  return {
    status: isStatus(status) ? status : null,
    page: pageOf(params.get('page')),
    claim: idOf(params.get('claim')),
    form: params.get('new') === '1',
  }
}

export function writeMyClaims(
  params: URLSearchParams,
  changes: Partial<MyClaimsAddress>,
): URLSearchParams {
  const now = { ...readMyClaims(params), ...changes }
  const next = new URLSearchParams(params)
  if (now.status === null) next.delete('status')
  else next.set('status', now.status)
  writePage(next, now.page)
  if (now.claim === null) next.delete('claim')
  else next.set('claim', now.claim)
  if (now.form) next.set('new', '1')
  else next.delete('new')
  return next
}

/** What the server is asked for. */
export function myClaimsQuery(address: MyClaimsAddress): MyClaimsQuery {
  return {
    ...(address.status ? { status: address.status } : {}),
    limit: CLAIMS_PAGE,
    offset: (address.page - 1) * CLAIMS_PAGE,
  }
}

// --- Claims to approve ----------------------------------------------------------------------------

export interface ApproveAddress {
  /** Only these steps, in the steps' own order. None: every step. */
  statuses: ClaimStatus[]
  person: string | null
  category: string | null
  flag: FlagFilter | null
  /** The day of the spend's month, YYYY-MM. */
  month: string | null
  /** The pay date's month, YYYY-MM. */
  paidMonth: string | null
  /** Paid in the last N days, today included. */
  paidDays: number | null
  age: AgeFilter | null
  sort: ListOrder
  page: number
  claim: string | null
}

function ageOf(value: string | null): AgeFilter | null {
  // "8+" typed by hand, not as "8%2B", arrives as "8 ".
  const tidy = value === '8 ' ? '8+' : value
  return AGE_FILTERS.find((age) => age === tidy) ?? null
}

function paidDaysOf(value: string | null): number | null {
  if (value === null || !/^[1-9]\d{0,2}$/.test(value)) return null
  const days = Number(value)
  return days <= PAID_DAYS_MAX ? days : null
}

export function readApprove(params: URLSearchParams): ApproveAddress {
  const asked = params.getAll('status')
  const flag = params.get('flag')
  const category = params.get('category')
  const month = params.get('month')
  const paidMonth = params.get('paid_month')
  return {
    statuses: CLAIM_STATUSES.filter((status) => asked.includes(status)),
    person: idOf(params.get('person')),
    category: category !== null && CATEGORY_KEY.test(category) ? category : null,
    flag: FLAG_FILTERS.find((one) => one === flag) ?? null,
    month: month !== null && MONTH.test(month) ? month : null,
    paidMonth: paidMonth !== null && MONTH.test(paidMonth) ? paidMonth : null,
    paidDays: paidDaysOf(params.get('paid_days')),
    age: ageOf(params.get('age')),
    sort: params.get('sort') === 'newest' ? 'newest' : 'oldest',
    page: pageOf(params.get('page')),
    claim: idOf(params.get('claim')),
  }
}

function put(next: URLSearchParams, name: string, value: string | null): void {
  if (value === null) next.delete(name)
  else next.set(name, value)
}

export function writeApprove(
  params: URLSearchParams,
  changes: Partial<ApproveAddress>,
): URLSearchParams {
  const now = { ...readApprove(params), ...changes }
  const next = new URLSearchParams(params)
  next.delete('status')
  for (const status of CLAIM_STATUSES) {
    if (now.statuses.includes(status)) next.append('status', status)
  }
  put(next, 'person', now.person)
  put(next, 'category', now.category)
  put(next, 'flag', now.flag)
  put(next, 'month', now.month)
  put(next, 'paid_month', now.paidMonth)
  put(next, 'paid_days', now.paidDays === null ? null : String(now.paidDays))
  put(next, 'age', now.age)
  put(next, 'sort', now.sort === 'newest' ? 'newest' : null)
  writePage(next, now.page)
  put(next, 'claim', now.claim)
  return next
}

/** What the server is asked for: the address's filters, by the server's own names. */
export function approveQuery(address: ApproveAddress): ApproverQuery {
  return {
    ...(address.statuses.length > 0 ? { status: address.statuses } : {}),
    ...(address.person ? { person: address.person } : {}),
    ...(address.category ? { category: address.category } : {}),
    ...(address.flag ? { flag: address.flag } : {}),
    ...(address.month ? { month: address.month } : {}),
    ...(address.paidMonth ? { paid_month: address.paidMonth } : {}),
    ...(address.paidDays !== null ? { paid_days: address.paidDays } : {}),
    ...(address.age ? { age: address.age } : {}),
    ...(address.sort === 'newest' ? { sort: 'newest' as const } : {}),
    limit: CLAIMS_PAGE,
    offset: (address.page - 1) * CLAIMS_PAGE,
  }
}

/** True when a filter narrows the list (the order and the page don't). */
export function isFiltered(address: ApproveAddress): boolean {
  return (
    address.statuses.length > 0 ||
    address.person !== null ||
    address.category !== null ||
    address.flag !== null ||
    address.month !== null ||
    address.paidMonth !== null ||
    address.paidDays !== null ||
    address.age !== null
  )
}

/** The address with every filter off: the order stays. */
export const NO_FILTERS: Pick<
  ApproveAddress,
  'statuses' | 'person' | 'category' | 'flag' | 'month' | 'paidMonth' | 'paidDays' | 'age' | 'page'
> = {
  statuses: [],
  person: null,
  category: null,
  flag: null,
  month: null,
  paidMonth: null,
  paidDays: null,
  age: null,
  page: 1,
}
