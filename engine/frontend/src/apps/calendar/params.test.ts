/**
 * The Calendar tab's address (PLAN-V41 choice 10): the look, the time and the days, read and
 * written. Old links with only `?week=` open what they always did.
 */
import { describe, expect, it } from 'vitest'
import { viewFrom, whoFrom, withDaysOnly, withView, withWho } from './params'

const view = (search: string) => viewFrom(new URLSearchParams(search))
const written = (search: string, ...rest: [Parameters<typeof withView>[1]]): string =>
  withView(new URLSearchParams(search), ...rest).toString()

describe('reading the address', () => {
  it('a plain address names no view', () => {
    expect(view('')).toBeNull()
    expect(view('book=1')).toBeNull()
    expect(view('meeting=meeting%3A9005')).toBeNull()
  })

  it('an old link opens its week on the Calendar look', () => {
    expect(view('week=2026-12-14')).toEqual({ look: 'calendar', span: 'week', at: '2026-12-14' })
    // Any day of it, from its Monday.
    expect(view('week=2026-12-17')).toEqual({ look: 'calendar', span: 'week', at: '2026-12-14' })
  })

  it.each([
    ['look=table&time=day&day=2026-12-09', { look: 'table', span: 'day', at: '2026-12-09' }],
    ['look=board&time=month&month=2027-01', { look: 'board', span: 'month', at: '2027-01-01' }],
    ['look=table', { look: 'table', span: 'week', at: null }],
    ['time=month', { look: 'calendar', span: 'month', at: null }],
    // The days say the time when the address doesn't.
    ['day=2026-12-09', { look: 'calendar', span: 'day', at: '2026-12-09' }],
    ['month=2027-01', { look: 'calendar', span: 'month', at: '2027-01-01' }],
    // Days of another time are not these days.
    ['time=day&week=2026-12-14', { look: 'calendar', span: 'day', at: null }],
  ])('%s', (search, expected) => {
    expect(view(search)).toEqual(expected)
  })

  it.each([
    'look=timeline',
    'time=year',
    'week=next',
    'week=2026-02-30',
    'day=8',
    'month=2026-13',
    'month=2026-12-08',
  ])('a word it doesn’t know counts as left out: %s', (search) => {
    expect(view(search)).toBeNull()
  })
})

describe('writing the address', () => {
  it('says both switches, so the link is the same for everyone', () => {
    expect(written('', { look: 'calendar', span: 'week', at: null })).toBe(
      'look=calendar&time=week',
    )
  })

  it.each([
    [{ look: 'table', span: 'day', at: '2026-12-09' }, 'look=table&time=day&day=2026-12-09'],
    [{ look: 'board', span: 'week', at: '2026-12-14' }, 'look=board&time=week&week=2026-12-14'],
    [
      { look: 'calendar', span: 'month', at: '2027-01-01' },
      'look=calendar&time=month&month=2027-01',
    ],
  ] as const)('%o', (next, expected) => {
    expect(written('', next)).toBe(expected)
    // And it reads back as the same view.
    expect(view(expected)).toEqual(next)
  })

  it('has one period at a time, and keeps what else is there', () => {
    expect(
      written('who=team&week=2026-12-14&time=week', { look: 'calendar', span: 'day', at: null }),
    ).toBe('who=team&time=day&look=calendar')
  })

  it('a week is enough on its own while the address names no switch, as it always was', () => {
    const first = { look: 'calendar', span: 'week' } as const
    const only = (search: string, at: string | null): string =>
      withDaysOnly(new URLSearchParams(search), first, at).toString()
    expect(only('', '2026-12-14')).toBe('week=2026-12-14')
    expect(only('week=2026-12-14', null)).toBe('')
    expect(only('time=week&look=calendar', '2026-12-14')).toBe(
      'time=week&look=calendar&week=2026-12-14',
    )
    expect(
      withDaysOnly(new URLSearchParams(), { look: 'table', span: 'week' }, '2026-12-14').toString(),
    ).toBe('look=table&time=week&week=2026-12-14')
  })
})

describe('whose meetings Table and Board show', () => {
  const who = (search: string) => whoFrom(new URLSearchParams(search))

  it('is mine, unless the address says my team’s or everyone’s', () => {
    expect(who('')).toBe('mine')
    expect(who('who=team')).toBe('team')
    expect(who('who=all&look=board')).toBe('all')
    expect(who('who=mine')).toBe('mine')
    expect(who('who=everyone')).toBe('mine')
  })

  it('has no word for mine, and is no view of its own', () => {
    const params = new URLSearchParams('look=table&who=team&show=cancelled')
    expect(withWho(params, 'mine').toString()).toBe('look=table&show=cancelled')
    expect(withWho(params, 'all').toString()).toBe('look=table&who=all&show=cancelled')
    expect(view('who=team')).toBeNull()
  })
})
