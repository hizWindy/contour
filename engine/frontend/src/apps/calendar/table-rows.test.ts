/** Table's rows: which show, in what order, and the address's words for both (PLAN-V41 T2-3). */
import { describe, expect, it } from 'vitest'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import {
  clientMeeting,
  HEALTH_CANCELLED,
  HEALTH_MONDAY,
  LABS_THURSDAY,
  LOGISTICS_MONDAY,
  LOGISTICS_WEDNESDAY,
  MEETINGS,
  NORTHWIND_TODAY,
} from './fixtures-meetings'
import {
  filterRows,
  sortRows,
  SOONEST_FIRST,
  tableViewFrom,
  withTableView,
  type SortKey,
} from './table-rows'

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
