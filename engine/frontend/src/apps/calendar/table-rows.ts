/**
 * Table's rows (PLAN-V41 T2-3): which ones show, in what order, and the address's words for both.
 * Plain functions with no screen, so each rule has its test. Every row is on the page already, so
 * they are sorted here and not by the server.
 *
 * - **Cancelled meetings show only with their own filter** (choice 14).
 * - **"Needs follow-up" is Board's list while today is on the screen:** the last 7 days' too, so
 *   Monday has Friday's, and the line at the top, Board and Table give one number.
 * - **Pre-read and Follow-up sort by what needs work first,** then by the word in the cell, so the
 *   same words sit together.
 * - **The same in both directions:** rows that are equal come the soonest first, and a meeting with
 *   no company comes after the ones with a name.
 */
import type { MeetingFollowUp, MeetingRange, MeetingRangeItem } from '@/api/hooks/meetings'
import { boardRows } from './board-lists'
import { itemsOn } from './client-meetings'
import type { Period } from './view'

export const SORT_KEYS = ['when', 'company', 'pre_read', 'follow_up'] as const
export type SortKey = (typeof SORT_KEYS)[number]

export interface TableSort {
  key: SortKey
  desc: boolean
}

/** How Table opens. */
export const SOONEST_FIRST: TableSort = { key: 'when', desc: false }

export const TABLE_FILTERS = ['needs_pre_read', 'needs_follow_up', 'cancelled'] as const
export type TableFilter = (typeof TABLE_FILTERS)[number]

// --- The rows --------------------------------------------------------------------------------------

/** The rows a filter shows. With none, every meeting that wasn't called off. */
export function filterRows(
  items: readonly MeetingRangeItem[],
  filter: TableFilter | null,
): MeetingRangeItem[] {
  if (filter === 'needs_pre_read') return items.filter((item) => item.step === 'to_prepare')
  if (filter === null) return items.filter((item) => item.step !== 'cancelled')
  return items.filter((item) => item.step === filter)
}

/** The rows of the days on the screen, with this filter. */
export function tableRows(
  range: Pick<MeetingRange, 'items' | 'follow_ups'>,
  period: Pick<Period, 'days' | 'hasToday'>,
  zone: string,
  filter: TableFilter | null,
): MeetingRangeItem[] {
  const shown = filterRows(itemsOn(range.items, period.days, zone), filter)
  if (filter !== 'needs_follow_up' || !period.hasToday) return shown
  const here = new Set(shown.map(({ key }) => key))
  const waiting = boardRows(range, period, zone).needs_follow_up
  return [...waiting.filter(({ key }) => !here.has(key)), ...shown]
}

/** Not started, failed, being drafted, ready, sent, then the ones that need none or had none. */
function preReadRank({ step, pre_read: preRead }: MeetingRangeItem): number {
  if (preRead !== null) return { failed: 1, drafting: 2, draft: 3, sent: 4 }[preRead.status]
  return step === 'to_prepare' ? 0 : step === 'ready' ? 5 : 6
}

/** Waiting for one, written but not sent, never written, still to come, then how each one went. */
const FOLLOW_UP_RANK: Readonly<Record<MeetingFollowUp, number>> = {
  waiting: 0,
  not_sent: 1,
  missed: 2,
  not_yet: 3,
  notes: 4,
  answered: 5,
  held: 6,
  no_show: 7,
  skipped: 8,
  none: 9,
}

const names = new Intl.Collator('en-AU', { sensitivity: 'base', numeric: true })

/** By company, A to Z. One nobody knows the company of comes last, both ways. */
function byCompany(a: MeetingRangeItem, b: MeetingRangeItem, way: 1 | -1): number {
  const [first, second] = [a.company_name?.trim() ?? '', b.company_name?.trim() ?? '']
  if (first === '' || second === '') return Number(first === '') - Number(second === '')
  return way * names.compare(first, second)
}

const byTime = (a: MeetingRangeItem, b: MeetingRangeItem): number =>
  Date.parse(a.starts_at) - Date.parse(b.starts_at)

export function sortRows(
  items: readonly MeetingRangeItem[],
  { key, desc }: TableSort,
): MeetingRangeItem[] {
  const way = desc ? -1 : 1
  const compare = (a: MeetingRangeItem, b: MeetingRangeItem): number => {
    if (key === 'when') return way * byTime(a, b)
    if (key === 'company') return byCompany(a, b, way)
    if (key === 'pre_read') return way * (preReadRank(a) - preReadRank(b))
    return way * (FOLLOW_UP_RANK[a.follow_up] - FOLLOW_UP_RANK[b.follow_up])
  }
  return [...items].sort((a, b) => compare(a, b) || byTime(a, b) || names.compare(a.title, b.title))
}

// --- The address ------------------------------------------------------------------------------------

/** Table's own words in the address: `?show=needs_pre_read` and `?sort=company&order=desc`. */
const SHOW_PARAM = 'show'
const SORT_PARAM = 'sort'
const ORDER_PARAM = 'order'

export interface TableView {
  filter: TableFilter | null
  sort: TableSort
}

export function tableViewFrom(params: URLSearchParams): TableView {
  const filter = TABLE_FILTERS.find((value) => value === params.get(SHOW_PARAM)) ?? null
  const key = SORT_KEYS.find((value) => value === params.get(SORT_PARAM)) ?? SOONEST_FIRST.key
  return { filter, sort: { key, desc: params.get(ORDER_PARAM) === 'desc' } }
}

/** The address's search for these rows. What opens by itself is left out, and the rest stays. */
export function withTableView(
  params: URLSearchParams,
  { filter, sort }: TableView,
): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of [SHOW_PARAM, SORT_PARAM, ORDER_PARAM]) next.delete(name)
  if (filter !== null) next.set(SHOW_PARAM, filter)
  if (sort.key !== SOONEST_FIRST.key) next.set(SORT_PARAM, sort.key)
  if (sort.desc) next.set(ORDER_PARAM, 'desc')
  return next
}
