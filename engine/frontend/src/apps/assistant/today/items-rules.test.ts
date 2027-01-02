/**
 * Other projects' items on Today (PLAN-V35 T1-4, choice 7), with no screen: where a made-up
 * project's items go in Next up's list and in Waiting on you, that nothing moves with none, the
 * link's guard, Not now, the phone Home's count and line, and each item's words. Made-up names
 * only: the project "sample", Sample Logistics Pty Ltd, Vitera Pty Ltd, Northwind Pty Ltd.
 */
import { CreditCard } from 'lucide-react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Today } from '@/api/types'
import { readCard } from '@/apps/finance/card/address'
import { THREE_PICKS } from '@/apps/research/test-accounts'
import { ITEM_ICON, itemIcon, lineOf, needsYouLines, thingsLine } from '../needs-you-lines'
import { itemDue, nextUpSays } from './context'
import { item, meeting, step, task, TEST_DAY, TEST_NOW, today, waitingItem } from './fixtures'
import { putOffToday } from './not-now-today'
import {
  itemDueSoon,
  itemHref,
  itemsAsNextUp,
  itemsLeftOver,
  needsYouCount,
  nextUpList,
  nextUpOf,
  nothingToday,
  onTileOf,
  quietWordsOf,
  rowsOf,
  seesWaiting,
  topOfToday,
  waitingRows,
  waitingShown,
  type NextUpItem,
  type TodayRow,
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
    // The item for Next up leads here (late), so the tile shows it.
    const day = busy({ items: [item({ due_at: '2026-11-18T21:00:00Z' }), waitingItem()] })
    const list = nextUpList(day, OPTIONS)
    expect(ids(list)).not.toContain('item:sample:claims_to_approve')
    const { next, then } = nextUpOf(list)
    expect(waitingRows(day, onTileOf(next, then)).map((row) => row.id)).toEqual([
      'calls:to_confirm',
      'count:deal_steps',
      'item:sample:claims_to_approve',
    ])
    // J and K reach it, after the tile's own numbers.
    const rows = rowsOf(day, { next, then, tomorrowOpen: false }).map((row) => row.id)
    expect(rows.indexOf('item:sample:claims_to_approve')).toBe(rows.indexOf('count:deal_steps') + 1)
  })

  it('shows Waiting on you for an item, even to someone who sees none of its parts', () => {
    expect(seesWaiting(today({ parts: ['tasks'] }))).toBe(false)
    expect(seesWaiting(today({ parts: ['tasks'], items: [waitingItem()] }))).toBe(true)
    // An item for Next up that its tile shows needs no row there.
    const day = today({ parts: ['tasks'], tasks: [], items: [item()] })
    const { next, then } = nextUpOf(nextUpList(day, { now: TEST_NOW }))
    expect(seesWaiting(day, onTileOf(next, then))).toBe(false)
    // Not told what the tile shows, it takes none as shown: twice is better than not at all.
    expect(seesWaiting(day)).toBe(true)
    expect(waitingRows(day).map((row) => row.id)).toEqual(['item:sample:claim_sent_back:7f3a'])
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

describe('an item for Next up that its tile has no room for', () => {
  /** Where each item of the day shows: on Next up's tile, or as a row of Waiting on you. */
  function placesOf(day: Today, notNow: readonly string[] = []) {
    const { next, then } = nextUpOf(nextUpList(day, { now: TEST_NOW, notNow }))
    const onTile = onTileOf(next, then)
    return {
      tile: ids(onTile),
      waiting: waitingRows(day, onTile).map((row) => row.id),
      rows: rowsOf(day, { next, then, tomorrowOpen: false }),
      shows: seesWaiting(day, onTile),
    }
  }

  /** Every item the server sent is on the tile or in Waiting on you, once. */
  function expectEachOnce(day: Today, notNow: readonly string[] = []) {
    const { tile, waiting } = placesOf(day, notNow)
    const shown = [...tile, ...waiting].filter((id) => id.startsWith('item:'))
    const sent = (day.items ?? []).map((one) => `item:${one.id}`)
    expect([...shown].sort()).toEqual([...sent].sort())
  }

  const HANDOVER = item({
    id: 'sample:handover',
    kind: 'handover',
    title: 'Finish the handover',
    line: null,
    link: '/sample/handover',
    // 1:00 pm: in 4 hours, so not as urgent as a meeting that starts soon.
    due_at: '2026-11-19T13:00:00+11:00',
  })

  /** PLAN-V35 T1-5's day: 1 overdue task, a meeting at 10:00 and a task due today. */
  function fullTile(change: Partial<Today> = {}): Today {
    return today({
      parts: ['tasks', 'meetings'],
      tasks: [
        task({ id: 't1' }),
        task({ id: 't2', subject: 'Email the floor plan', group: 'today', overdue: false }),
      ],
      meetings: [meeting()],
      deal_steps: [],
      calls: { to_confirm: 0, needs_look: 0 },
      items: [item(), HANDOVER],
      ...change,
    })
  }

  it('is a row of Waiting on you: behind an overdue task, a meeting at 10:00 and a task due today', () => {
    const day = fullTile()
    // Both items are in the list, after the three things the tile shows.
    expect(ids(nextUpList(day, { now: TEST_NOW }))).toEqual([
      'task:t1',
      'meeting:m1',
      'task:t2',
      'item:sample:claim_sent_back:7f3a',
      'item:sample:handover',
    ])
    const { tile, waiting, rows, shows } = placesOf(day)
    expect(tile).toEqual(['task:t1', 'meeting:m1', 'task:t2'])
    // So both are rows of Waiting on you, in the server's order, and its tile shows for them,
    // though this person sees none of its own parts.
    expect(waiting).toEqual(['item:sample:claim_sent_back:7f3a', 'item:sample:handover'])
    expect(shows).toBe(true)
    // J and K reach each, once.
    for (const id of waiting) {
      expect(rows.filter((row) => row.id === id)).toHaveLength(1)
    }
    expectEachOnce(day)
  })

  it('comes off Waiting on you as it comes up: once the overdue task is done, the first is in Then', () => {
    const day = fullTile({
      tasks: [task({ id: 't2', subject: 'Email the floor plan', group: 'today', overdue: false })],
    })
    const { tile, waiting } = placesOf(day)
    expect(tile).toEqual(['meeting:m1', 'task:t2', 'item:sample:claim_sent_back:7f3a'])
    expect(waiting).toEqual(['item:sample:handover'])
    expectEachOnce(day)
  })

  /** The most the server sends: 5 for Next up, then 5 that wait. */
  function tenItems() {
    const todo = ['a', 'b', 'c', 'd', 'e'].map((letter) =>
      item({ id: `sample:todo-${letter}`, title: `To do ${letter}`, link: `/sample/${letter}` }),
    )
    const waits = ['v', 'w', 'x', 'y', 'z'].map((letter) =>
      waitingItem({ id: `sample:wait-${letter}`, title: `Waits ${letter}` }),
    )
    return [...todo, ...waits]
  }
  const TODO = ['a', 'b', 'c', 'd', 'e'].map((letter) => `item:sample:todo-${letter}`)
  const WAITS = ['v', 'w', 'x', 'y', 'z'].map((letter) => `item:sample:wait-${letter}`)

  it('shows all of 5 for Next up and 5 that wait, each once, in the server’s order', () => {
    // Nothing else today: the tile takes the first 3, and the other 2 lead Waiting on you.
    const quiet = today({ parts: [], items: tenItems() })
    const alone = placesOf(quiet)
    expect(alone.tile).toEqual(TODO.slice(0, 3))
    expect(alone.waiting).toEqual([...TODO.slice(3), ...WAITS])
    expectEachOnce(quiet)

    // A full day: the tile has no room for any, so all 10 are rows, after its own numbers.
    const full = busy({ items: tenItems() })
    const crowded = placesOf(full)
    expect(crowded.tile).toEqual(['task:t1', 'meeting:m1', 'step:501'])
    expect(crowded.waiting).toEqual(['calls:to_confirm', 'count:deal_steps', ...TODO, ...WAITS])
    expectEachOnce(full)
    expect(new Set(crowded.rows.map((row) => row.id)).size).toBe(crowded.rows.length)
  })

  it('keeps an item put off with Not now on the page: it is a row until it comes up again', () => {
    const quiet = today({ parts: [], items: tenItems() })
    const [first = ''] = TODO
    const { tile, waiting } = placesOf(quiet, [first])
    expect(tile).toEqual(TODO.slice(1, 4))
    // In the server's order, not the order it was put off in.
    expect(waiting).toEqual([first, ...TODO.slice(4), ...WAITS])
    expectEachOnce(quiet, [first])
    expectEachOnce(fullTile(), ['item:sample:claim_sent_back:7f3a'])
  })

  it('shows the first 5 until they are opened, and never folds away just one', () => {
    const day = (items: number): TodayRow[] =>
      waitingRows(today({ parts: [], items: tenItems().slice(0, items) }))
    expect(waitingShown(day(6), false)).toHaveLength(6)
    expect(waitingShown(day(7), false)).toHaveLength(5)
    const full = waitingRows(busy({ items: tenItems() }))
    expect(waitingShown(full, false).map((row) => row.id)).toEqual(
      ['calls:to_confirm', 'count:deal_steps', ...TODO].slice(0, 5),
    )
    expect(waitingShown(full, true)).toBe(full)
    // J and K go through what shows.
    const rowsWhen = (waitingOpen: boolean) =>
      rowsOf(busy({ items: tenItems() }), { next: null, tomorrowOpen: false, waitingOpen })
    expect(rowsWhen(true).length - rowsWhen(false).length).toBe(full.length - 5)
  })

  it('is told by what the tile shows: only items, by their own ids', () => {
    const day = fullTile()
    const all = itemsAsNextUp(day.items ?? [])
    expect(itemsLeftOver(day, all)).toEqual([])
    expect(itemsLeftOver(day, all.slice(0, 1)).map((one) => one.id)).toEqual(['sample:handover'])
    expect(itemsLeftOver(day, []).map((one) => one.id)).toEqual([
      'sample:claim_sent_back:7f3a',
      'sample:handover',
    ])
    // A waiting item is never left over: it has its own row already.
    expect(itemsLeftOver(today({ items: [waitingItem()] }), [])).toEqual([])
    expect(itemsLeftOver(today(), [])).toEqual([])
    expect(onTileOf(null, all)).toEqual([])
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

  it("doesn't say a number twice when the project's title already has it", () => {
    // Finance's titles carry their own number, and send the count too (PLAN-V35 T2-5, T3-5).
    const [claims, card, other] = itemsAsNextUp([
      waitingItem({ id: 'claims', title: '4 claims to approve', count: 4 }),
      waitingItem({
        id: 'card',
        kind: 'card_statement',
        title: 'Card statement: 1,037 lines to code, due Tue',
        count: 1037,
      }),
      // Another number in the title isn't the count: "14" isn't "4".
      waitingItem({ id: 'other', title: 'Jobs due by 14 Dec', count: 4 }),
    ])
    if (!claims || !card || !other) throw new Error('no item')
    expect(nextUpSays(claims, TEST_DAY, TEST_NOW).title).toBe('4 claims to approve')
    expect(nextUpSays(card, TEST_DAY, TEST_NOW).title).toBe(
      'Card statement: 1,037 lines to code, due Tue',
    )
    expect(nextUpSays(other, TEST_DAY, TEST_NOW).title).toBe('4 Jobs due by 14 Dec')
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

  it("opens Card coding on the month and the step the card statement's item names", () => {
    // PLAN-V35 T3-5: the link is the server's own, and the page reads the same filter from it.
    const link = '/finance/card?month=2026-11&status=to_code'
    const card = waitingItem({
      id: 'finance:card_statement:2026-11',
      app: 'finance',
      kind: 'card_statement',
      title: 'Card statement: 12 lines to code, due Tue',
      line: '3 coded and ready to export',
      link,
      count: 12,
      button: 'Code',
    })
    const [row] = itemsAsNextUp([card])
    if (!row) throw new Error('no item')
    expect(lineOf(row.row, TEST_DAY, false, TEST_NOW)).toMatchObject({
      to: link,
      title: 'Card statement: 12 lines to code, due Tue',
    })
    expect(readCard(new URLSearchParams(link.split('?')[1]))).toMatchObject({
      month: '2026-11',
      statuses: ['to_code'],
    })
    // Its own icon, not the plain bell.
    expect(itemIcon(card)).toBe(CreditCard)
    expect(itemIcon(waitingItem())).toBe(ITEM_ICON)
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
