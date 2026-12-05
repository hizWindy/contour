/**
 * Next up's list (PLAN-V33 T4-2, choice 22), with no screen: each step of its order, each item's
 * main button, Not now and its Undo (kept in this browser for the day, Melbourne time), the phone
 * Home's big number, Home's top 3 and an empty day. Made-up names only: Sample Logistics Pty Ltd,
 * Vitera Pty Ltd, Northwind Pty Ltd, Jo Sample, Sam Sample.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Today } from '@/api/types'
import { THREE_PICKS } from '@/apps/research/test-accounts'
import { amberStep, meeting, move, SAMPLE, step, task, TEST_DAY, TEST_NOW, today } from './fixtures'
import { bringBackToday, notNowToday, putOffToday, useNotNowToday } from './not-now-today'
import {
  needsYouCount,
  nextUpList,
  nextUpOf,
  startsSoon,
  topOfToday,
  type NextUpItem,
  type NextUpOptions,
  type TodayPreRead,
} from './rows'

const KEY = 'assistant.next-up.not-now'
const FORM = '7a1c2b3d-1111-2222-3333-444444444444'
const PRE_READ: TodayPreRead = {
  form_id: FORM,
  title: 'Design review',
  starts_at: '2026-11-20T14:00:00+11:00',
  company: SAMPLE,
  sent_by: 'Sam Sample',
}

/** 00:00 on Friday 20 November in Melbourne (AEDT, UTC+11): still the 19th in UTC. */
const MELBOURNE_MIDNIGHT = new Date('2026-11-19T13:00:00Z')
const LAST_SECOND = new Date('2026-11-19T12:59:59Z')

/** Jo Sample's busy day: one of each kind, sent in the wrong order, so the order is Next up's. */
function busy(change: Partial<Today> = {}): Today {
  return today({
    parts: ['tasks', 'meetings', 'pre_reads', 'calls', 'deals'],
    tasks: [
      task({
        id: 't2',
        subject: 'Email the floor plan',
        group: 'today',
        overdue: false,
        due: '2026-11-19',
        due_at: '2026-11-19T09:00:00+11:00',
      }),
      task({ id: 't3', group: 'soon', overdue: false, due: '2026-11-24' }),
      task({ id: 't1' }),
      task({ id: 't0', due: '2026-11-10', due_at: '2026-11-10T09:00:00+11:00' }),
    ],
    pre_reads: [PRE_READ],
    deal_steps: [amberStep(), step()],
    calls: { to_confirm: 2, needs_look: 1 },
    moves: [move()],
    ...change,
  })
}

function list(day: Today, options: NextUpOptions = {}): NextUpItem[] {
  return nextUpList(day, { picks: THREE_PICKS, now: TEST_NOW, ...options })
}

const ids = (items: readonly NextUpItem[]): string[] => items.map((item) => item.id)

const EVERY_KIND = [
  'task:t0',
  'task:t1',
  'meeting:m1',
  'step:501',
  'task:t2',
  'calls:to_confirm',
  `pre-read:${FORM}`,
  'pick:9001',
]

/** A day with nothing in it, for someone who sees every part. */
const EMPTY = today({
  parts: ['tasks', 'meetings', 'pre_reads', 'calls', 'deals'],
  tasks: [],
  meetings: [],
  calls: { to_confirm: 0, needs_look: 0 },
  deals: [],
})

describe("Next up's order (choice 22)", () => {
  it('goes overdue tasks, a meeting soon, Off track steps, then today’s tasks, calls, a pre-read and a company', () => {
    expect(ids(list(busy()))).toEqual(EVERY_KIND)
  })

  it('1. puts the overdue tasks first, the most overdue first', () => {
    const [first, second] = list(busy())
    expect(first).toMatchObject({ id: 'task:t0', kind: 'overdue_task' })
    expect(second).toMatchObject({ id: 'task:t1', kind: 'overdue_task' })
  })

  it('2. then a meeting that starts within 2 hours, the soonest first', () => {
    const meetings = [
      meeting({ id: 'm3', starts_at: '2026-11-19T10:30:00+11:00' }),
      meeting({ id: 'm1' }),
      meeting({ id: 'm4', starts_at: '2026-11-19T11:01:00+11:00' }),
    ]
    expect(ids(list(busy({ tasks: [], meetings })))).toEqual([
      'meeting:m1',
      'meeting:m3',
      'step:501',
      'calls:to_confirm',
      `pre-read:${FORM}`,
      'pick:9001',
    ])
  })

  it('2. counts a meeting from 2 hours before it starts until it ends', () => {
    const at = (starts_at: string, ends_at: string | null) =>
      startsSoon({ starts_at, ends_at }, TEST_NOW)
    expect(at('2026-11-19T11:00:00+11:00', null)).toBe(true)
    expect(at('2026-11-19T11:00:01+11:00', null)).toBe(false)
    // On now, and over.
    expect(at('2026-11-19T08:30:00+11:00', '2026-11-19T09:30:00+11:00')).toBe(true)
    expect(at('2026-11-19T08:00:00+11:00', '2026-11-19T08:45:00+11:00')).toBe(false)
    // Started, with no end: it can't be told from one that ended.
    expect(at('2026-11-19T08:30:00+11:00', null)).toBe(false)
    expect(at('not a time', null)).toBe(false)
    // Tomorrow's meeting is not next up today.
    expect(ids(list(busy())).some((id) => id === 'meeting:m2')).toBe(false)
  })

  it('3. then an Off track deal step, and not one that needs a look', () => {
    const items = list(busy({ tasks: [], meetings: [] }))
    expect(items[0]).toMatchObject({ id: 'step:501', kind: 'off_track_step' })
    expect(ids(items)).not.toContain('step:502')
  })

  it('4. then a task due today, calls to confirm, a pre-read and the first company worth a call', () => {
    const items = list(busy({ meetings: [], deal_steps: [], tasks: busy().tasks.slice(0, 2) }))
    expect(ids(items)).toEqual(['task:t2', 'calls:to_confirm', `pre-read:${FORM}`, 'pick:9001'])
    expect(items.map((item) => item.kind)).toEqual(['today_task', 'calls', 'pre_read', 'company'])
  })

  it('leaves out the next 7 days, the deals to nudge, calls that need a look and Core Signal’s moves', () => {
    const shown = ids(list(busy()))
    for (const left of ['task:t3', 'deal:d1', 'calls:needs_look', 'move:41:new_leader']) {
      expect(shown).not.toContain(left)
    }
  })

  it('shows only the parts this person sees, and the company only with picks', () => {
    expect(ids(list(busy({ parts: ['tasks'] }), { picks: [] }))).toEqual([
      'task:t0',
      'task:t1',
      'task:t2',
    ])
    expect(ids(list(busy({ parts: ['meetings', 'deals'] }), { picks: [] }))).toEqual([
      'meeting:m1',
      'step:501',
    ])
  })
})

describe("each item's main button (choice 22)", () => {
  it('is Log a call, a pre-read, Open the deal or Confirm, then Done or Not now', () => {
    const buttons = list(busy()).map(({ id, action, then, count }) => [id, action, then, count])
    expect(buttons).toEqual([
      ['task:t0', 'log_call', 'done', 1],
      ['task:t1', 'log_call', 'done', 1],
      ['meeting:m1', 'draft_pre_read', 'not_now', 1],
      ['step:501', 'open_deal', 'not_now', 1],
      ['task:t2', 'log_call', 'done', 1],
      ['calls:to_confirm', 'confirm', null, 2],
      [`pre-read:${FORM}`, 'open_pre_read', null, 1],
      ['pick:9001', 'log_call', null, 1],
    ])
  })

  it('opens the pre-read of a meeting that has one', () => {
    const form = {
      id: FORM,
      status: 'draft' as const,
      sent_at: null,
      sent_count: 0,
      sent_names: [],
    }
    const [first] = list(busy({ tasks: [], meetings: [meeting({ form })] }))
    expect(first).toMatchObject({ id: 'meeting:m1', action: 'open_pre_read', then: 'not_now' })
  })

  it('carries the row Today draws, with its task, meeting, step, calls, pre-read or company', () => {
    const rows = list(busy()).map((item) => item.row)
    expect(rows.map((row) => row.kind)).toEqual([
      'task',
      'task',
      'meeting',
      'step',
      'task',
      'calls',
      'pre_read',
      'pick',
    ])
    expect(rows.map((row) => row.id)).toEqual(EVERY_KIND)
  })
})

describe('Next up and "Then:"', () => {
  it('is the first item, then the next two', () => {
    const { next, then } = nextUpOf(list(busy()))
    expect(next?.id).toBe('task:t0')
    expect(ids(then)).toEqual(['task:t1', 'meeting:m1'])
  })

  it('has no "Then:" with one item, and nothing with none', () => {
    expect(nextUpOf(list(EMPTY, { picks: THREE_PICKS.slice(0, 1) }))).toMatchObject({ then: [] })
    expect(nextUpOf([])).toEqual({ next: null, then: [] })
  })
})

describe('Not now (choice 22)', () => {
  it('moves an item to the end of the list, in the order things were put off', () => {
    const items = list(busy(), { notNow: ['meeting:m1', 'task:t0'] })
    expect(ids(items)).toEqual([
      'task:t1',
      'step:501',
      'task:t2',
      'calls:to_confirm',
      `pre-read:${FORM}`,
      'pick:9001',
      'meeting:m1',
      'task:t0',
    ])
    expect(items.filter((item) => item.notNow).map((item) => item.id)).toEqual([
      'meeting:m1',
      'task:t0',
    ])
  })

  it('forgets an item that has left the list, like a task marked done', () => {
    expect(ids(list(busy(), { notNow: ['task:gone', 'step:501'] })).at(-1)).toBe('step:501')
    expect(list(busy(), { notNow: ['task:gone'] }).some((item) => item.notNow)).toBe(false)
  })

  it("follows Home's top 3, so Home and Today agree", () => {
    expect(
      ids(topOfToday(busy(), { picks: THREE_PICKS, now: TEST_NOW, notNow: ['task:t0'] })),
    ).toEqual(['task:t1', 'meeting:m1', 'step:501'])
  })
})

describe('Not now, kept in this browser for the day, Melbourne time', () => {
  afterEach(() => {
    // Back to a browser with nothing kept: a write that works forgets this visit's list.
    vi.restoreAllMocks()
    putOffToday('reset', TEST_NOW)
    bringBackToday('reset', TEST_NOW)
    window.localStorage.clear()
  })

  it('keeps what was put off, in order, once each', () => {
    putOffToday('meeting:m1', TEST_NOW)
    putOffToday('step:501', TEST_NOW)
    putOffToday('meeting:m1', TEST_NOW)
    expect(notNowToday(TEST_NOW)).toEqual(['step:501', 'meeting:m1'])
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? 'null')).toEqual({
      day: TEST_DAY,
      ids: ['step:501', 'meeting:m1'],
    })
  })

  it('Undo puts the item back in its place', () => {
    putOffToday('meeting:m1', TEST_NOW)
    putOffToday('step:501', TEST_NOW)
    expect(ids(list(busy(), { notNow: notNowToday(TEST_NOW) })).slice(-2)).toEqual([
      'meeting:m1',
      'step:501',
    ])
    bringBackToday('meeting:m1', TEST_NOW)
    expect(notNowToday(TEST_NOW)).toEqual(['step:501'])
    bringBackToday('step:501', TEST_NOW)
    expect(notNowToday(TEST_NOW)).toEqual([])
    expect(ids(list(busy(), { notNow: notNowToday(TEST_NOW) }))).toEqual(EVERY_KIND)
    expect(window.localStorage.getItem(KEY)).toBeNull()
  })

  it('lasts until midnight in Melbourne, not in UTC, and a new day starts empty', () => {
    putOffToday('meeting:m1', TEST_NOW)
    expect(notNowToday(LAST_SECOND)).toEqual(['meeting:m1'])
    expect(notNowToday(MELBOURNE_MIDNIGHT)).toEqual([])
    // Put off on the new day: yesterday's list doesn't come back with it.
    putOffToday('step:501', MELBOURNE_MIDNIGHT)
    expect(notNowToday(MELBOURNE_MIDNIGHT)).toEqual(['step:501'])
    expect(notNowToday(TEST_NOW)).toEqual([])
    // Undo of yesterday's item on the new day changes nothing.
    bringBackToday('meeting:m1', MELBOURNE_MIDNIGHT)
    expect(notNowToday(MELBOURNE_MIDNIGHT)).toEqual(['step:501'])
  })

  it('counts junk in storage as nothing put off', () => {
    window.localStorage.setItem(KEY, 'not a list')
    expect(notNowToday(TEST_NOW)).toEqual([])
    window.localStorage.setItem(KEY, JSON.stringify({ day: TEST_DAY, ids: [7, '', 'task:t1'] }))
    expect(notNowToday(TEST_NOW)).toEqual(['task:t1'])
    window.localStorage.setItem(KEY, JSON.stringify(['task:t1']))
    expect(notNowToday(TEST_NOW)).toEqual([])
  })

  it('holds for this visit when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    putOffToday('meeting:m1', TEST_NOW)
    expect(notNowToday(TEST_NOW)).toEqual(['meeting:m1'])
    expect(window.localStorage.getItem(KEY)).toBeNull()
  })

  it('updates the screen on Not now, on Undo and from another tab', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const { result } = renderHook(() => useNotNowToday())
    expect(result.current).toEqual([])
    act(() => {
      putOffToday('step:501')
    })
    expect(result.current).toEqual(['step:501'])
    const kept = result.current
    act(() => {
      putOffToday('step:501')
    })
    // Nothing changed: the same list, so the screen doesn't draw again for it.
    expect(result.current).toBe(kept)
    act(() => {
      bringBackToday('step:501')
    })
    expect(result.current).toEqual([])
    act(() => {
      window.localStorage.setItem(KEY, JSON.stringify({ day: TEST_DAY, ids: ['task:t1'] }))
      window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
    })
    expect(result.current).toEqual(['task:t1'])
  })
})

describe("the phone Home's big number (choice 31)", () => {
  it('counts each thing in Next up’s list, each call to confirm, and not the company', () => {
    // 2 overdue tasks, a meeting, a deal step, a task today, 2 calls and a pre-read.
    expect(needsYouCount(list(busy()))).toBe(8)
    expect(needsYouCount(list(EMPTY))).toBe(0)
  })
})

describe('an empty day', () => {
  it('has an empty list, and no top 3', () => {
    expect(nextUpList(EMPTY, { now: TEST_NOW })).toEqual([])
    expect(topOfToday(EMPTY, { now: TEST_NOW })).toEqual([])
    expect(needsYouCount([])).toBe(0)
  })

  it('leaves Core Signal’s moves to "Jump on this now", and lists the company worth a call', () => {
    expect(nextUpList({ ...EMPTY, moves: [move()] }, { now: TEST_NOW })).toEqual([])
    expect(ids(list(EMPTY))).toEqual(['pick:9001'])
  })
})
