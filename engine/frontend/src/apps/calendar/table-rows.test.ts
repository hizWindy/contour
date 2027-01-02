/** Table's rows: which show, in what order, and the address's words for both (PLAN-V41 T2-3). */
import { describe, expect, it } from 'vitest'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { boardRows } from './board-lists'
import { MELBOURNE } from './fixtures'
import {
  clientMeeting,
  HEALTH_CANCELLED,
  HEALTH_MONDAY,
  LABS_LAST_FRIDAY,
  LABS_THURSDAY,
  LOGISTICS_MONDAY,
  LOGISTICS_WEDNESDAY,
  MEETINGS,
  NORTHWIND_TODAY,
  rangeOf,
} from './fixtures-meetings'
import {
  filterRows,
  sortRows,
  SOONEST_FIRST,
  tableRows,
  tableViewFrom,
  withTableView,
  type SortKey,
  type TableFilter,
} from './table-rows'
import { periodOf, type Span } from './view'

const keys = (items: readonly MeetingRangeItem[]): string[] => items.map((item) => item.title)
const sorted = (items: readonly MeetingRangeItem[], key: SortKey, desc = false): string[] =>
  keys(sortRows(items, { key, desc }))

describe('the rows that show', () => {
  it('are all but the cancelled ones at the start', () => {
    const shown = filterRows(MEETINGS, null)
    expect(shown).toHaveLength(MEETINGS.length - 1)
    expect(shown).not.toContain(HEALTH_CANCELLED)
  })

  it('are one step’s with a filter on', () => {
    expect(filterRows(MEETINGS, 'needs_pre_read')).toEqual([LOGISTICS_WEDNESDAY])
    expect(filterRows(MEETINGS, 'needs_follow_up').map((item) => item.company_name)).toEqual([
      'Sample Labs',
      'Sample Health',
    ])
    expect(filterRows(MEETINGS, 'cancelled')).toEqual([HEALTH_CANCELLED])
    expect(filterRows([], 'cancelled')).toEqual([])
  })
})

describe('the rows of the days on the screen', () => {
  const TODAY = '2026-12-08'
  const rows = (
    filter: TableFilter | null,
    span: Span,
    day: string,
    meetings = MEETINGS,
  ): MeetingRangeItem[] => {
    const period = periodOf(span, day, TODAY)
    const range = rangeOf(meetings, { start: period.from, days: period.asked })
    return tableRows(range, period, MELBOURNE, filter)
  }

  it.each<[string, Span, string]>([
    ['today, with yesterday’s and last Friday’s', 'day', TODAY],
    ['this week, with last Friday’s', 'week', TODAY],
    ['this month, each one once', 'month', TODAY],
  ])('with "Needs follow-up" on are Board’s list: %s', (_, span, day) => {
    const period = periodOf(span, day, TODAY)
    const range = rangeOf(MEETINGS, { start: period.from, days: period.asked })
    const board = boardRows(range, period, MELBOURNE).needs_follow_up
    expect(board).toEqual([LABS_LAST_FRIDAY, HEALTH_MONDAY])
    expect(sortRows(rows('needs_follow_up', span, day), SOONEST_FIRST)).toEqual(board)
  })

  it('without today, "Needs follow-up" has those days’ own only', () => {
    expect(rows('needs_follow_up', 'week', '2026-11-30')).toEqual([LABS_LAST_FRIDAY])
    expect(rows('needs_follow_up', 'day', '2026-12-07')).toEqual([HEALTH_MONDAY])
    expect(rows('needs_follow_up', 'week', '2026-12-14')).toEqual([])
  })

  it('keep an older one of this month whose notes wait to be sent', () => {
    const older = clientMeeting({
      key: 'meeting:1',
      starts_at: '2026-12-01T00:00:00Z',
      step: 'needs_follow_up',
      follow_up: 'not_sent',
    })
    const period = periodOf('month', TODAY, TODAY)
    const range = {
      ...rangeOf([older, ...MEETINGS], { start: period.from, days: period.asked }),
      follow_ups: [LABS_LAST_FRIDAY, HEALTH_MONDAY],
    }
    const shown = tableRows(range, period, MELBOURNE, 'needs_follow_up')
    expect(sortRows(shown, SOONEST_FIRST)).toEqual([older, LABS_LAST_FRIDAY, HEALTH_MONDAY])
  })

  it('with no filter, or another one, are those days’ own', () => {
    expect(rows(null, 'week', TODAY)).toEqual([
      LOGISTICS_MONDAY,
      HEALTH_MONDAY,
      NORTHWIND_TODAY,
      LOGISTICS_WEDNESDAY,
      LABS_THURSDAY,
    ])
    expect(rows('needs_pre_read', 'week', TODAY)).toEqual([LOGISTICS_WEDNESDAY])
    expect(rows('cancelled', 'day', TODAY)).toEqual([])
  })
})

describe('the order', () => {
  const rows = [
    LABS_THURSDAY,
    LOGISTICS_MONDAY,
    NORTHWIND_TODAY,
    LOGISTICS_WEDNESDAY,
    HEALTH_MONDAY,
  ]

  it('is the soonest first at the start, and never changes what it was given', () => {
    const given = [...rows]
    expect(keys(sortRows(given, SOONEST_FIRST))).toEqual([
      'Lease dates',
      'Sample Health site meeting',
      'Northwind fit-out meeting',
      'Sample Logistics growth plans',
      'Test fit for Sample Labs',
    ])
    expect(given).toEqual(rows)
    expect(sorted(rows, 'when', true)[0]).toBe('Test fit for Sample Labs')
  })

  it('by company is A to Z, the soonest first within one, and no name last both ways', () => {
    const nobody = clientMeeting({ key: 'meeting:1', title: 'Site questions', company_name: null })
    const lower = clientMeeting({
      key: 'meeting:2',
      title: 'Lower',
      company_name: 'adelaide Sample',
    })
    expect(sorted([nobody, ...rows, lower], 'company')).toEqual([
      'Lower',
      'Northwind fit-out meeting',
      'Sample Health site meeting',
      'Test fit for Sample Labs',
      'Lease dates',
      'Sample Logistics growth plans',
      'Site questions',
    ])
    expect(sorted([nobody, ...rows, lower], 'company', true)).toEqual([
      'Lease dates',
      'Sample Logistics growth plans',
      'Test fit for Sample Labs',
      'Sample Health site meeting',
      'Northwind fit-out meeting',
      'Lower',
      'Site questions',
    ])
  })

  it('by pre-read starts with what needs work', () => {
    const at = (title: string, changes: Partial<MeetingRangeItem>): MeetingRangeItem =>
      clientMeeting({ key: `meeting:${title}`, title, ...changes })
    const pre = (status: 'drafting' | 'draft' | 'sent' | 'failed') => ({
      pre_read: { id: 'f', status, sent_at: null },
    })
    const mixed = [
      at('none needed', { step: 'ready' }),
      at('sent', { step: 'ready', ...pre('sent') }),
      at('had none', { step: 'done' }),
      at('ready', { step: 'ready', ...pre('draft') }),
      at('drafting', pre('drafting')),
      at('failed', pre('failed')),
      at('not started', {}),
    ]
    expect(sorted(mixed, 'pre_read')).toEqual([
      'not started',
      'failed',
      'drafting',
      'ready',
      'sent',
      'none needed',
      'had none',
    ])
  })

  it('by follow-up starts with the ones waiting for it', () => {
    const order = [
      'waiting',
      'not_sent',
      'missed',
      'not_yet',
      'notes',
      'answered',
      'held',
      'no_show',
      'skipped',
      'none',
    ] as const
    const mixed = [...order]
      .reverse()
      .map((follow_up) =>
        clientMeeting({ key: `meeting:${follow_up}`, title: follow_up, follow_up }),
      )
    expect(sorted(mixed, 'follow_up')).toEqual([...order])
  })

  it('puts two of the same time in one order, whatever order they came in', () => {
    const [a, b] = ['B later', 'A first'].map((title) =>
      clientMeeting({ key: `meeting:${title}`, title }),
    ) as [MeetingRangeItem, MeetingRangeItem]
    expect(sorted([a, b], 'when')).toEqual(['A first', 'B later'])
    expect(sorted([b, a], 'when')).toEqual(['A first', 'B later'])
  })
})

describe('the address', () => {
  it('leaves out what opens by itself, and keeps the rest of it', () => {
    const params = new URLSearchParams('look=table&time=week&who=team&show=cancelled&order=desc')
    expect(tableViewFrom(params)).toEqual({
      filter: 'cancelled',
      sort: { key: 'when', desc: true },
    })
    expect(withTableView(params, { filter: null, sort: SOONEST_FIRST }).toString()).toBe(
      'look=table&time=week&who=team',
    )
  })

  it.each([
    [{ filter: 'needs_pre_read', sort: { key: 'when', desc: false } }, 'show=needs_pre_read'],
    [{ filter: null, sort: { key: 'company', desc: false } }, 'sort=company'],
    [
      { filter: 'needs_follow_up', sort: { key: 'pre_read', desc: true } },
      'show=needs_follow_up&sort=pre_read&order=desc',
    ],
  ] as const)('%o', (view, search) => {
    expect(withTableView(new URLSearchParams(), view).toString()).toBe(search)
    expect(tableViewFrom(new URLSearchParams(search))).toEqual(view)
  })

  it('counts a word it doesn’t know as left out', () => {
    expect(tableViewFrom(new URLSearchParams('show=late&sort=mood&order=up'))).toEqual({
      filter: null,
      sort: SOONEST_FIRST,
    })
  })
})
