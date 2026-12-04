/**
 * Today's rules (PLAN-V22 T2-2, choices 6 and 8): the parts a person sees, the tasks' groups, the
 * order J and K move through, when the day is empty, and a row's company for L and V. PLAN-V29
 * T5-6: the Deals part's lines, before the nudges, and a nudge left out for a deal with a line.
 * Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import { THREE_PICKS } from '@/apps/research/test-accounts'
import { amberStep, deal, meeting, move, NORTHWIND, step, task, today, VITERA } from './fixtures'
import {
  callsRows,
  companyOf,
  dealStepsOf,
  nextRowId,
  nothingToday,
  nudgesOf,
  onPageOfRow,
  rowsOf,
  taskGroups,
  topOfToday,
  type TodayRow,
} from './rows'
import {
  backOnTodayWords,
  dealsMoreWords,
  dueWords,
  notNowWords,
  soonWords,
  STILL_OFF_TODAY,
  STILL_ON_TODAY,
  tasksMoreWords,
} from './words'

describe('the rows J and K move through', () => {
  it('go tasks, meetings, calls, then deals, the most urgent first', () => {
    expect(rowsOf(today(), { soonOpen: true }).map((row) => row.id)).toEqual([
      'task:t1',
      'task:t2',
      'task:t3',
      'meeting:m1',
      'meeting:m2',
      'calls:to_confirm',
      'calls:needs_look',
      'deal:d1',
    ])
  })

  it('leave out the folded next 7 days', () => {
    expect(rowsOf(today(), { soonOpen: false }).map((row) => row.id)).not.toContain('task:t3')
  })

  it('leave out the parts a person doesn’t see', () => {
    const ids = rowsOf(today({ parts: ['meetings', 'deals'] }), { soonOpen: true }).map(
      (row) => row.id,
    )
    expect(ids).toEqual(['meeting:m1', 'meeting:m2', 'deal:d1'])
  })

  it('end with the companies worth a call this month (PLAN-V29 T4-2), Today’s parts or none', () => {
    const picks = THREE_PICKS.slice(0, 2)
    expect(
      rowsOf(today({ parts: ['deals'] }), { soonOpen: false, picks }).map((row) => row.id),
    ).toEqual(['deal:d1', 'pick:9001', 'pick:9002'])
    expect(rowsOf(today({ parts: [] }), { soonOpen: false, picks }).map((row) => row.id)).toEqual([
      'pick:9001',
      'pick:9002',
    ])
  })

  it('give a meeting typed in for a pre-read its pre-read’s id', () => {
    const typed = meeting({
      id: null,
      form: { id: 'f9', status: 'drafting', sent_at: null, sent_count: 0, sent_names: [] },
    })
    expect(rowsOf(today({ meetings: [typed] }), { soonOpen: false })).toContainEqual(
      expect.objectContaining({ id: 'meeting:f9' }),
    )
  })
})

describe("the Deals part's lines (PLAN-V29 T5-6)", () => {
  it('come before the nudges, red first as the server sends them', () => {
    const day = today({ parts: ['deals'], deal_steps: [step(), amberStep()] })
    expect(rowsOf(day, { soonOpen: false }).map((row) => row.id)).toEqual([
      'step:501',
      'step:502',
      'deal:d1',
    ])
  })

  it('leave the companies worth a call this month last, after the nudges (PLAN-V29 T4-2)', () => {
    const day = today({ parts: ['deals'], deal_steps: [step()] })
    const picks = THREE_PICKS.slice(0, 1)
    expect(rowsOf(day, { soonOpen: false, picks }).map((row) => row.id)).toEqual([
      'step:501',
      'deal:d1',
      'pick:9001',
    ])
  })

  it('leave out the nudge of a deal that has a line (TBC), and keep the others', () => {
    const lined = deal({ id: '501', company: NORTHWIND, name: 'Northwind fitout' })
    const day = today({ deals: [lined, deal()], deal_steps: [step()] })
    expect(nudgesOf(day).map((one) => one.id)).toEqual(['d1'])
    expect(nudgesOf(today()).map((one) => one.id)).toEqual(['d1'])
  })

  it('are none from a server that sends none', () => {
    const day = today()
    delete day.deal_steps
    expect(dealStepsOf(day)).toEqual([])
    expect(rowsOf(day, { soonOpen: false }).filter((row) => row.kind === 'step')).toEqual([])
  })

  it("count in the day, and give L and V the deal's company", () => {
    const only = today({ parts: ['deals'], deals: [], deal_steps: [step()] })
    expect(nothingToday(only)).toBe(false)
    expect(nothingToday({ ...only, deal_steps: [] })).toBe(true)
    const [row] = rowsOf(only, { soonOpen: false })
    expect(companyOf(row)).toEqual(NORTHWIND)
    expect(onPageOfRow(row)).toEqual({ company_key: '301' })
  })

  it('say Not now and its Undo in plain words: the step is hidden, not the deal', () => {
    // The deal itself can still show as a nudge (the PLAN-V29 M1 browser check).
    expect(notNowWords('Northwind fitout')).toBe('Step hidden for 7 days: Northwind fitout')
    expect(backOnTodayWords('Northwind fitout')).toBe('Step back on Today: Northwind fitout')
    expect(STILL_ON_TODAY).toBe('The step is still on Today')
    expect(STILL_OFF_TODAY).toBe('The step is still hidden')
  })
})

describe('the tasks', () => {
  it('group overdue, today, then the next 7 days, keeping the server’s order inside', () => {
    const tasks = [
      task({ id: 'a', group: 'soon' }),
      task({ id: 'b', group: 'overdue' }),
      task({ id: 'c', group: 'today' }),
      task({ id: 'd', group: 'overdue' }),
    ]
    expect(
      taskGroups(tasks).map(({ group, tasks: inGroup }) => [group, inGroup.map((one) => one.id)]),
    ).toEqual([
      ['overdue', ['b', 'd']],
      ['today', ['c']],
      ['soon', ['a']],
    ])
  })

  it('say when each is due', () => {
    expect(dueWords({ group: 'overdue' }, 'Tue 17 Nov')).toBe('Overdue, due Tue 17 Nov')
    expect(dueWords({ group: 'today' }, 'Thu 19 Nov')).toBe('Due today')
    expect(dueWords({ group: 'soon' }, 'Tue 24 Nov')).toBe('Due Tue 24 Nov')
    expect(soonWords(5)).toBe('Next 7 days (5)')
  })

  it('count the ones HubSpot has beyond the list', () => {
    expect(tasksMoreWords(1)).toBe('1 older overdue task is in HubSpot too.')
    expect(tasksMoreWords(3)).toBe('3 older overdue tasks are in HubSpot too.')
    expect(dealsMoreWords(4)).toBe('And 4 more deals that need a nudge.')
  })
})

describe('the calls', () => {
  it('show each kind of work waiting, only when there is some', () => {
    expect(callsRows(today({ calls: { to_confirm: 0, needs_look: 2 } }))).toEqual([
      { kind: 'calls', id: 'calls:needs_look', tab: 'needs_look', count: 2 },
    ])
    expect(callsRows(today({ calls: { to_confirm: 0, needs_look: 0 } }))).toEqual([])
  })
})

describe('nothing today', () => {
  const empty = today({
    tasks: [],
    meetings: [],
    calls: { to_confirm: 0, needs_look: 0 },
    deals: [],
  })

  it('is every part empty, with the tasks read', () => {
    expect(nothingToday(empty)).toBe(true)
    expect(nothingToday(today())).toBe(false)
  })

  it('isn’t known while the tasks can’t be read', () => {
    expect(
      nothingToday({ ...empty, tasks_state: 'no_owner', tasks_sentence: 'Link your account.' }),
    ).toBe(false)
  })

  it('counts only the parts a person sees', () => {
    expect(nothingToday({ ...today({ deals: [deal()] }), ...empty, parts: ['tasks'] })).toBe(true)
  })
})

describe('a row’s company, for L and V', () => {
  const rows = rowsOf(today(), { soonOpen: true })
  const byId = (id: string): TodayRow | undefined => rows.find((row) => row.id === id)

  it('is the task’s, the meeting’s or the deal’s, and none for the calls', () => {
    expect(companyOf(byId('task:t3'))).toEqual(VITERA)
    expect(companyOf(byId('task:t2'))).toBeNull()
    expect(companyOf(byId('calls:to_confirm'))).toBeNull()
  })

  it('puts the meeting and its pre-read on screen with its company', () => {
    expect(onPageOfRow(byId('meeting:m1'))).toEqual({ company_key: '202', meeting_id: 'm1' })
    expect(onPageOfRow(byId('meeting:m2'))).toEqual({
      company_key: '201',
      meeting_id: 'm2',
      form_id: '0f3c9a2e-1111-2222-3333-444444444444',
    })
    expect(onPageOfRow(byId('deal:d1'))).toEqual({ company_key: '201' })
    expect(onPageOfRow(undefined)).toBeNull()
  })

  it('is the company worth a call, by its HubSpot id', () => {
    const [northwind] = rowsOf(today({ parts: [] }), { soonOpen: false, picks: THREE_PICKS })
    expect(companyOf(northwind)).toEqual({ key: '9001', name: 'Northwind' })
    expect(onPageOfRow(northwind)).toEqual({ company_key: '9001' })
  })
})

describe('where the focus goes when a row leaves', () => {
  it('is the next row, or the one before the last', () => {
    expect(nextRowId(['a', 'b', 'c'], 'b')).toBe('c')
    expect(nextRowId(['a', 'b', 'c'], 'c')).toBe('b')
    expect(nextRowId(['a'], 'a')).toBeNull()
  })
})

describe("Home's top of Today (PLAN-V31 T3-2, choice 25)", () => {
  const ids = (rows: readonly TodayRow[]): string[] => rows.map((row) => row.id)
  const older = move({ id: 40, name: VITERA.name, hubspot_id: VITERA.key })

  it("is Today's first three rows, in Today's order, with the next 7 days folded", () => {
    expect(ids(topOfToday(today()))).toEqual(['task:t1', 'task:t2', 'meeting:m1'])
    expect(ids(topOfToday(today(), 5))).toEqual([
      'task:t1',
      'task:t2',
      'meeting:m1',
      'meeting:m2',
      'calls:to_confirm',
    ])
  })

  it("keeps Core Signal's newest big move, in its place right after the tasks", () => {
    expect(ids(topOfToday(today({ moves: [move(), older] })))).toEqual([
      'task:t1',
      'task:t2',
      'move:41:new_leader',
    ])
  })

  it('gives it the last place when the tasks fill the rows, and leaves the older moves out', () => {
    const tasks = [
      task(),
      task({ id: 't4', group: 'today', overdue: false }),
      task({ id: 't5', group: 'today', overdue: false }),
    ]
    expect(ids(topOfToday(today({ tasks, moves: [move(), older] })))).toEqual([
      'task:t1',
      'task:t4',
      'move:41:new_leader',
    ])
    expect(ids(topOfToday(today({ tasks, moves: [move(), older] }), 1))).toEqual([
      'move:41:new_leader',
    ])
  })

  it('is fewer rows on a quiet day, and none on an empty one', () => {
    const quiet = today({
      tasks: [],
      meetings: [],
      calls: { to_confirm: 0, needs_look: 0 },
      deals: [],
    })
    expect(topOfToday(quiet)).toEqual([])
    expect(ids(topOfToday({ ...quiet, moves: [move()] }))).toEqual(['move:41:new_leader'])
  })
})
