/**
 * Other projects' items on Today (PLAN-V35 T1-4, choice 7), with no screen: where a made-up
 * project's items go in Next up's list and in Waiting on you, that nothing moves with none, the
 * link's guard, Not now, the phone Home's count and line, and each item's words. Made-up names
 * only: the project "sample", Sample Logistics Pty Ltd, Vitera Pty Ltd, Northwind Pty Ltd.
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { Today } from '@/api/types'
import { THREE_PICKS } from '@/apps/research/test-accounts'
import { lineOf, needsYouLines, thingsLine } from '../needs-you-lines'
import { itemDue, nextUpSays } from './context'
import { item, meeting, step, task, TEST_DAY, TEST_NOW, today, waitingItem } from './fixtures'
import { putOffToday } from './not-now-today'
import {
  itemDueSoon,
  itemHref,
  itemsAsNextUp,
  needsYouCount,
  nextUpList,
  nextUpOf,
  nothingToday,
  quietWordsOf,
  rowsOf,
  seesWaiting,
  topOfToday,
  waitingRows,
  type NextUpItem,
} from './rows'

const OPTIONS = { now: TEST_NOW, picks: THREE_PICKS }

/** A day with one of each of Next up's kinds: 9:00 am, a meeting at 10:00 am. */
function busy(change: Partial<Today> = {}): Today {
  return today({
    parts: ['tasks', 'meetings', 'pre_reads', 'calls', 'deals'],
    tasks: [
      task({ id: 't1' }),
      task({ id: 't2', subject: 'Email the floor plan', group: 'today', overdue: false }),
    ],
    meetings: [meeting()],
    deal_steps: [step()],
    calls: { to_confirm: 2, needs_look: 0 },
    pre_reads: [],
    ...change,
  })
}

const ids = (items: readonly NextUpItem[]): string[] => items.map((one) => one.id)

afterEach(() => {
  window.localStorage.clear()
})

describe("a project's items in Next up's list", () => {
  it('changes nothing with no items: none sent, or an empty list', () => {
    const before = busy()
    const { items: _none, ...older } = before
    expect(_none).toBeUndefined()
    const list = nextUpList(older, OPTIONS)
    expect(nextUpList({ ...before, items: [] }, OPTIONS)).toEqual(list)
    expect(ids(list)).toEqual([
      'task:t1',
      'meeting:m1',
      'step:501',
      'task:t2',
      'calls:to_confirm',
      `pick:${THREE_PICKS[0]?.hubspot_id ?? ''}`,
    ])
    expect(waitingRows({ ...before, items: [] })).toEqual(waitingRows(before))
    expect(rowsOf({ ...before, items: [] }, { next: null, tomorrowOpen: false })).toEqual(
      rowsOf(before, { next: null, tomorrowOpen: false }),
    )
  })

  it("puts an item with no due time after today's tasks, before the calls to confirm", () => {
    const list = nextUpList(busy({ items: [item()] }), OPTIONS)
    expect(ids(list)).toEqual([
      'task:t1',
      'meeting:m1',
      'step:501',
      'task:t2',
      'item:sample:claim_sent_back:7f3a',
      'calls:to_confirm',
      `pick:${THREE_PICKS[0]?.hubspot_id ?? ''}`,
    ])
    const added = list[4]
    expect(added).toMatchObject({ kind: 'item', action: 'open_item', then: 'not_now', count: 1 })
  })

  it('puts an item that is late, or due within 2 hours, among the soon meetings by its time', () => {
    // Melbourne is 11 hours ahead: 22:00 UTC on the 18th is 9:00 am on the 19th, which is now.
    const late = item({ id: 'sample:late', due_at: '2026-11-18T22:00:00Z' }) // 9:00 am: due now
    const early = item({ id: 'sample:early', due_at: '2026-11-18T21:30:00Z' }) // 8:30 am: late
    const soon = item({ id: 'sample:soon', due_at: '2026-11-18T23:30:00Z' }) // 10:30 am
    const sameMinute = item({ id: 'sample:same', due_at: '2026-11-18T23:00:00Z' }) // 10:00 am
    const later = item({ id: 'sample:later', due_at: '2026-11-19T02:00:00Z' }) // 1:00 pm
    // The server's order: the soonest due first.
    const list = nextUpList(busy({ items: [early, late, sameMinute, soon, later] }), OPTIONS)
    expect(ids(list)).toEqual([
      'task:t1',
      'item:sample:early',
      'item:sample:late',
      'meeting:m1',
      'item:sample:same',
      'item:sample:soon',
      'step:501',
      'task:t2',
      'item:sample:later',
      'calls:to_confirm',
      `pick:${THREE_PICKS[0]?.hubspot_id ?? ''}`,
    ])
  })

  it('knows soon from later: 2 hours, as a meeting, and never with no due time', () => {
    expect(itemDueSoon(item({ due_at: '2026-11-19T00:00:00Z' }), TEST_NOW)).toBe(true) // 11:00 am
    expect(itemDueSoon(item({ due_at: '2026-11-19T00:01:00Z' }), TEST_NOW)).toBe(false)
    expect(itemDueSoon(item({ due_at: '2026-11-01T00:00:00Z' }), TEST_NOW)).toBe(true)
    expect(itemDueSoon(item({ due_at: null }), TEST_NOW)).toBe(false)
    expect(itemDueSoon(item({ due_at: 'not a time' }), TEST_NOW)).toBe(false)
  })

  it("keeps the server's order among the items that aren't due soon", () => {
    const first = item({ id: 'sample:a', due_at: '2026-11-20T00:00:00Z' })
    const second = item({ id: 'sample:b', due_at: null, weight: 90 })
    const third = item({ id: 'sample:c', due_at: null, weight: 10 })
    const list = nextUpList(today({ parts: [], items: [first, second, third] }), { now: TEST_NOW })
    expect(ids(list)).toEqual(['item:sample:a', 'item:sample:b', 'item:sample:c'])
  })

  it('leaves an item that waits on me out of the list: it is a row of Waiting on you', () => {
    const day = busy({ items: [item(), waitingItem()] })
    expect(ids(nextUpList(day, OPTIONS))).not.toContain('item:sample:claims_to_approve')
    expect(waitingRows(day).map((row) => row.id)).toEqual([
      'calls:to_confirm',
      'count:deal_steps',
      'item:sample:claims_to_approve',
    ])
    // J and K reach it, after the tile's own numbers.
    const rows = rowsOf(day, { next: null, tomorrowOpen: false }).map((row) => row.id)
    expect(rows.indexOf('item:sample:claims_to_approve')).toBe(rows.indexOf('count:deal_steps') + 1)
  })

  it('shows Waiting on you for an item, even to someone who sees none of its parts', () => {
    expect(seesWaiting(today({ parts: ['tasks'] }))).toBe(false)
    expect(seesWaiting(today({ parts: ['tasks'], items: [item()] }))).toBe(false)
    expect(seesWaiting(today({ parts: ['tasks'], items: [waitingItem()] }))).toBe(true)
  })

  it('can lead Next up, with "Then:" after it', () => {
    const day = today({
      parts: ['tasks'],
      tasks: [task({ id: 't2', group: 'today', overdue: false })],
      items: [item({ due_at: '2026-11-18T21:00:00Z' })],
    })
    const { next, then } = nextUpOf(nextUpList(day, { now: TEST_NOW }))
    expect(next?.id).toBe('item:sample:claim_sent_back:7f3a')
    expect(ids(then)).toEqual(['task:t2'])
  })

  it('goes last with Not now, by its own id, and Home follows', () => {
    const day = busy({ items: [item({ due_at: '2026-11-18T21:00:00Z' })] })
    expect(ids(topOfToday(day, { now: TEST_NOW }))).toEqual([
      'task:t1',
      'item:sample:claim_sent_back:7f3a',
      'meeting:m1',
    ])
    putOffToday('item:sample:claim_sent_back:7f3a', TEST_NOW)
    const list = nextUpList(day, { now: TEST_NOW, notNow: ['item:sample:claim_sent_back:7f3a'] })
    expect(list.at(-1)).toMatchObject({ id: 'item:sample:claim_sent_back:7f3a', notNow: true })
    expect(
      ids(topOfToday(day, { now: TEST_NOW, notNow: ['item:sample:claim_sent_back:7f3a'] })),
    ).toEqual(['task:t1', 'meeting:m1', 'step:501'])
  })

  it('counts an item by its own count in the phone Home’s big number', () => {
    const day = today({
      parts: ['calls'],
      calls: { to_confirm: 2, needs_look: 0 },
      items: [item(), item({ id: 'sample:statement', title: 'Code the card statement', count: 3 })],
    })
    const list = nextUpList(day, { now: TEST_NOW })
    expect(needsYouCount(list)).toBe(1 + 3 + 2)
    expect(thingsLine(list)).toBe(
      'Fix the claim sent back, 3 Code the card statement, 2 calls to confirm',
    )
  })

  it("means the day isn't clear, in either place", () => {
    const clear = today({ parts: ['tasks'], tasks: [] })
    expect(nothingToday(clear)).toBe(true)
    expect(nothingToday({ ...clear, items: [] })).toBe(true)
    expect(nothingToday({ ...clear, items: [item()] })).toBe(false)
    expect(nothingToday({ ...clear, items: [waitingItem()] })).toBe(false)
    // Only something waiting: Next up is empty, and says so for now, not for the day.
    expect(quietWordsOf({ ...clear, items: [waitingItem()] })).toBe('Nothing needs you right now.')
  })
})

describe("an item's link", () => {
  it('is only a page of this app', () => {
    expect(itemHref(item())).toBe('/sample/claims/7f3a')
    expect(itemHref(item({ link: '/sample/approve?status=sent' }))).toBe(
      '/sample/approve?status=sent',
    )
    for (const link of [
      'https://example.test/claims',
      '//example.test/claims',
      '/\\example.test',
      'javascript:alert(1)',
      'sample/claims',
      '/sample claims',
      '',
    ]) {
      expect(itemHref(item({ link }))).toBeNull()
    }
  })
})

describe("an item's words", () => {
  it('says its title, its line and when it is due, over Next up', () => {
    const [next] = itemsAsNextUp([item({ due_at: '2026-11-19T05:00:00Z' })])
    if (!next) throw new Error('no item')
    expect(nextUpSays(next, TEST_DAY, TEST_NOW)).toMatchObject({
      eyebrow: 'Due today, 4:00 pm',
      late: false,
      offTrack: false,
      heard: null,
      title: 'Fix the claim sent back',
      sub: 'Add the receipt for the taxi',
      context: null,
    })
  })

  it('says Overdue once its time has passed, and the day for another day', () => {
    expect(itemDue(item({ due_at: '2026-11-18T21:30:00Z' }), TEST_DAY, TEST_NOW)).toBe(
      'Overdue, due today, 8:30 am',
    )
    expect(itemDue(item({ due_at: '2026-11-16T22:00:00Z' }), TEST_DAY, TEST_NOW)).toBe(
      'Overdue, due Tue 17 Nov',
    )
    expect(itemDue(item({ due_at: '2026-11-23T22:00:00Z' }), TEST_DAY, TEST_NOW)).toBe(
      'Due Tue 24 Nov',
    )
    expect(itemDue(item({ due_at: null }), TEST_DAY, TEST_NOW)).toBeNull()
    const [late] = itemsAsNextUp([item({ due_at: '2026-11-18T21:30:00Z' })])
    if (!late) throw new Error('no item')
    expect(nextUpSays(late, TEST_DAY, TEST_NOW).late).toBe(true)
  })

  it('puts its number first when it stands for more than one thing', () => {
    const [many, one] = itemsAsNextUp([waitingItem(), waitingItem({ id: 'sample:one', count: 1 })])
    if (!many || !one) throw new Error('no item')
    expect(nextUpSays(many, TEST_DAY, TEST_NOW).title).toBe('4 Claims to approve')
    expect(nextUpSays(one, TEST_DAY, TEST_NOW).title).toBe('Claims to approve')
    expect(many.count).toBe(4)
  })

  it("is a row of Home's Needs you today, to its own page", () => {
    const day = today({
      parts: [],
      items: [item({ due_at: '2026-11-18T21:30:00Z' }), waitingItem()],
    })
    const lines = needsYouLines(day, TEST_DAY, false, { now: TEST_NOW })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      id: 'item:sample:claim_sent_back:7f3a',
      to: '/sample/claims/7f3a',
      title: 'Fix the claim sent back',
      detail: [
        { text: 'Add the receipt for the taxi' },
        { text: 'Overdue, due today, 8:30 am', late: true },
      ],
    })
  })

  it('stays on Today when its link is not a page of this app', () => {
    const [bad] = itemsAsNextUp([item({ link: 'https://example.test/claims' })])
    if (!bad) throw new Error('no item')
    expect(lineOf(bad.row, TEST_DAY, false, TEST_NOW)?.to).toBe('/assistant')
  })

  it('has the plain icon for every kind, until a kind has its own', () => {
    const [known, unknown] = itemsAsNextUp([item(), item({ id: 'sample:x', kind: 'never_seen' })])
    if (!known || !unknown) throw new Error('no item')
    expect(lineOf(known.row, TEST_DAY, false, TEST_NOW)?.icon).toBe(
      lineOf(unknown.row, TEST_DAY, false, TEST_NOW)?.icon,
    )
  })
})
