/**
 * The Card coding page's address (PLAN-V35 T3-4), so a link opens the same lines, and Back and a
 * reload keep them. The filters are the line list's own, by the same names and values as the
 * server's list takes (`GET /finance/card/lines`), so Today's and Reporting's links open the lines
 * their number counted (`engine/backend/apps/finance/links.py`):
 *
 *     /finance/card?month=2026-11&status=to_code
 *     /finance/card?month=2026-11&status=coded
 *     /finance/card?month=2026-11&receipt=missing
 *     /finance/card?month=2026-11&account=6-1200
 *
 * - `month` is YYYY-MM. With none, the page shows the newest month that has a statement, and
 *   leaves the address as it is.
 * - `status` may repeat. None is every step, as on the server.
 * - `sort` is left out for the oldest day first.
 * - `line=<id>` opens one line's panel, and `load=statement` or `load=accounts` opens that file's
 *   sheet (Ctrl+K's "Load a card statement" uses the first).
 *
 * An address that asks for something unknown gets the default, never an error: only values the
 * server would take are ever sent to it.
 */
import { CARD_PAGE, type CardLinesQuery, type CardLineStatus } from '@/api/hooks/finance-card'

export const CARD_STATUSES: readonly CardLineStatus[] = ['to_code', 'coded', 'exported']

export type SuggestionFilter = NonNullable<CardLinesQuery['suggestion']>
export const SUGGESTION_FILTERS: readonly SuggestionFilter[] = ['sure', 'question', 'none']

export type ReceiptFilter = NonNullable<CardLinesQuery['receipt']>
export const RECEIPT_FILTERS: readonly ReceiptFilter[] = ['missing', 'attached']

export type CardSort = NonNullable<CardLinesQuery['sort']>
export const CARD_SORTS: readonly CardSort[] = ['oldest', 'newest', 'biggest']

/** Which file's sheet is open. */
export type LoadSheet = 'statement' | 'accounts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** A month as the server takes it (its own pattern). */
const MONTH = /^20\d\d-(?:0[1-9]|1[0-2])$/
/** The server's limits for each typed filter. */
const ACCOUNT_MAX = 20
const HOLDER_MAX = 80
export const SEARCH_MAX = 120

export interface CardAddress {
  /** The statement month, YYYY-MM. Null: the newest month with a statement. */
  month: string | null
  /** Only this statement's lines. */
  statement: string | null
  /** Only these steps, in the steps' own order. None: every step. */
  statuses: CardLineStatus[]
  /** Only lines coded to this account, by its code. */
  account: string | null
  cardHolder: string | null
  suggestion: SuggestionFilter | null
  receipt: ReceiptFilter | null
  /** Words in the description. */
  q: string
  sort: CardSort
  page: number
  /** The line whose panel is open. */
  line: string | null
  /** The file sheet that is open. */
  load: LoadSheet | null
}

function idOf(value: string | null): string | null {
  return value !== null && UUID.test(value) ? value.toLowerCase() : null
}

/** A typed filter the server would take: some text, no longer than its limit, with no NUL in it. */
function textOf(value: string | null, max: number): string | null {
  if (value === null) return null
  const tidy = value.trim()
  return tidy !== '' && tidy.length <= max && !tidy.includes('\u0000') ? tidy : null
}

function pageOf(value: string | null): number {
  return value !== null && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : 1
}

export function readCard(params: URLSearchParams): CardAddress {
  const asked = params.getAll('status')
  const month = params.get('month')
  const suggestion = params.get('suggestion')
  const receipt = params.get('receipt')
  const sort = params.get('sort')
  const load = params.get('load')
  return {
    month: month !== null && MONTH.test(month) ? month : null,
    statement: idOf(params.get('statement')),
    statuses: CARD_STATUSES.filter((status) => asked.includes(status)),
    account: textOf(params.get('account'), ACCOUNT_MAX),
    cardHolder: textOf(params.get('card_holder'), HOLDER_MAX),
    suggestion: SUGGESTION_FILTERS.find((one) => one === suggestion) ?? null,
    receipt: RECEIPT_FILTERS.find((one) => one === receipt) ?? null,
    q: textOf(params.get('q'), SEARCH_MAX) ?? '',
    sort: CARD_SORTS.find((one) => one === sort) ?? 'oldest',
    page: pageOf(params.get('page')),
    line: idOf(params.get('line')),
    load: load === 'statement' || load === 'accounts' ? load : null,
  }
}

function put(next: URLSearchParams, name: string, value: string | null): void {
  if (value === null || value === '') next.delete(name)
  else next.set(name, value)
}

export function writeCard(params: URLSearchParams, changes: Partial<CardAddress>): URLSearchParams {
  const now = { ...readCard(params), ...changes }
  const next = new URLSearchParams(params)
  put(next, 'month', now.month)
  put(next, 'statement', now.statement)
  next.delete('status')
  for (const status of CARD_STATUSES) {
    if (now.statuses.includes(status)) next.append('status', status)
  }
  put(next, 'account', now.account)
  put(next, 'card_holder', now.cardHolder)
  put(next, 'suggestion', now.suggestion)
  put(next, 'receipt', now.receipt)
  put(next, 'q', textOf(now.q, SEARCH_MAX))
  put(next, 'sort', now.sort === 'oldest' ? null : now.sort)
  put(next, 'page', now.page <= 1 ? null : String(now.page))
  put(next, 'line', now.line)
  put(next, 'load', now.load)
  return next
}

/**
 * What the server is asked for: the address's filters, by the server's own names. `month` is the
 * month on screen (the address's, else the newest with a statement); with a statement picked and
 * no month, only the statement is sent.
 */
export function cardQuery(address: CardAddress, month: string | null): CardLinesQuery {
  return {
    ...(month ? { month } : {}),
    ...(address.statement ? { statement: address.statement } : {}),
    ...(address.statuses.length > 0 ? { status: address.statuses } : {}),
    ...(address.account ? { account: address.account } : {}),
    ...(address.cardHolder ? { card_holder: address.cardHolder } : {}),
    ...(address.suggestion ? { suggestion: address.suggestion } : {}),
    ...(address.receipt ? { receipt: address.receipt } : {}),
    ...(address.q ? { q: address.q } : {}),
    ...(address.sort === 'oldest' ? {} : { sort: address.sort }),
    limit: CARD_PAGE,
    offset: (address.page - 1) * CARD_PAGE,
  }
}

/** True when a filter narrows the month's lines (the month, the order and the page don't). */
export function isFiltered(address: CardAddress): boolean {
  return (
    address.statement !== null ||
    address.statuses.length > 0 ||
    address.account !== null ||
    address.cardHolder !== null ||
    address.suggestion !== null ||
    address.receipt !== null ||
    address.q !== ''
  )
}

/** The address with every filter off: the month and the order stay. */
export const NO_FILTERS: Pick<
  CardAddress,
  'statement' | 'statuses' | 'account' | 'cardHolder' | 'suggestion' | 'receipt' | 'q' | 'page'
> = {
  statement: null,
  statuses: [],
  account: null,
  cardHolder: null,
  suggestion: null,
  receipt: null,
  q: '',
  page: 1,
}
