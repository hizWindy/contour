/**
 * Today's rules (PLAN-V22 T2-2; PLAN-V33 T4-3, choices 21 to 27): the rows J and K move through in
 * the tiles' order (a laptop's, and a phone's), Your day's meetings and its now line, the Tasks
 * tile's tasks, Waiting on you's numbers and their links, Worth a call this month, when the day is
 * empty, and a row's company for L and V. Next up's list (PLAN-V33 T4-2) has its own tests, in
 * `next-up.test.ts`. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { TodayMeeting } from '@/api/types'
import { THREE_PICKS } from '@/apps/research/test-accounts'
import {
  bentoDay,
  deal,
  meeting,
  move,
  SAMPLE,
  step,
  task,
  TEST_NOW,
  today,
  VITERA,
} from './fixtures'
import {
  callsRows,
  companyOf,
  dayMeetings,
  meetingNow,
  nextRowId,
  nextUpList,
  nextUpOf,
  nothingToday,
  nowLineAt,
  onPageOfRow,
  preReadStateOf,
  quietWordsOf,
  rowsOf,
  seesWaiting,
  showsTomorrow,
  tasksForToday,
  waitingRows,
  worthRows,
  type RowsOptions,
  type TodayRow,
} from './rows'
import { dueWords } from './words'

const FORM: NonNullable<TodayMeeting['form']> = {
  id: 'f9',
  status: 'draft',
  sent_at: null,
  sent_count: 0,
  sent_names: [],
}

function ids(rows: readonly (TodayRow | undefined)[]): (string | undefined)[] {
  return rows.map((row) => row?.id)
}

/** Today's rows, with Next up's item worked out at the test's moment. */
function rowsAt(day = bentoDay(), options: Partial<RowsOptions> = {}): (string | undefined)[] {
  const { next } = nextUpOf(nextUpList(day, { now: TEST_NOW }))
  return ids(rowsOf(day, { next, tomorrowOpen: false, ...options }))
}

describe('the rows J and K move through (choice 21)', () => {
  it('on a laptop: Next up, Your day, the Tasks tile, Waiting on you, then Worth a call', () => {
    expect(rowsAt()).toEqual([
      'next-up',
      'meeting:m1',
      // Tomorrow's, under the day's one meeting (PLAN-V41 choice 8).
      'meeting:m2',
      'task:t1',
      'task:t2',
      'calls:to_confirm',
      'calls:needs_look',
      'count:deal_steps',
      'count:pre_reads',
      'move:41:new_leader',
    ])
  })

  it.each([
    // No meeting today is one line, and three or more are a full tile: tomorrow's stay folded.
    [0, false],
    [1, true],
    [2, true],
    [3, false],
    [5, false],
  ])(
    'with %i meetings today, tomorrow’s show with no click: %s (PLAN-V41 choice 8)',
    (count, shown) => {
      expect(showsTomorrow(count)).toBe(shown)
      const day = bentoDay({
        meetings: [
          ...Array.from({ length: count }, (_, index) => meeting({ id: `now-${String(index)}` })),
          ...today().meetings.slice(1),
        ],
      })
      expect(rowsAt(day).includes('meeting:m2')).toBe(shown)
      // Unfolded, they are rows too.
      expect(rowsAt(day, { tomorrowOpen: true })).toContain('meeting:m2')
    },
  )

  it('on a phone: the Tasks tile is a number, and Your day comes after the small tiles', () => {
    expect(rowsAt(bentoDay(), { phone: true, tasksShown: 0 })).toEqual([
      'next-up',
      'calls:to_confirm',
      'calls:needs_look',
      'count:deal_steps',
      'count:pre_reads',
      'meeting:m1',
      'meeting:m2',
      'move:41:new_leader',
    ])
  })

  it('take the top 3 tasks of the Tasks tile', () => {
    const more = ['t4', 't5', 't6'].map((id) => task({ id, group: 'today', overdue: false }))
    const day = bentoDay({ tasks: [...bentoDay().tasks, ...more] })
    expect(rowsAt(day).filter((id) => id?.startsWith('task:'))).toEqual([
      'task:t1',
      'task:t2',
      'task:t4',
    ])
  })

  it('leave out the parts a person doesn’t see, and Next up with nothing in it', () => {
    const day = today({ parts: ['meetings'] })
    expect(ids(rowsOf(day, { next: null, tomorrowOpen: true }))).toEqual([
      'meeting:m1',
      'meeting:m2',
    ])
  })

  it('give a meeting typed in for a pre-read its pre-read’s id', () => {
    const day = today({ meetings: [meeting({ id: null, form: FORM })] })
    expect(ids(rowsOf(day, { next: null, tomorrowOpen: false }))).toContain('meeting:f9')
  })
})

describe('Your day (choice 21)', () => {
  it('has today’s meetings by time, and tomorrow’s apart, by time', () => {
    const late = meeting({ id: 'late', starts_at: '2026-11-19T15:00:00+11:00' })
    const early = meeting({ id: 'early', starts_at: '2026-11-19T08:00:00+11:00' })
    const days = dayMeetings(today({ meetings: [late, ...today().meetings, early] }))
    expect(days.today.map((one) => one.id)).toEqual(['early', 'm1', 'late'])
    expect(days.tomorrow.map((one) => one.id)).toEqual(['m2'])
    expect(dayMeetings(today({ parts: ['tasks'] }))).toEqual({ today: [], tomorrow: [] })
  })

  it('puts the now line before the first meeting that hasn’t started, or last', () => {
    const early = meeting({ id: 'early', starts_at: '2026-11-19T08:00:00+11:00' })
    expect(nowLineAt([early, meeting()], TEST_NOW)).toBe(1)
    expect(nowLineAt([meeting()], TEST_NOW)).toBe(0)
    expect(nowLineAt([early], TEST_NOW)).toBe(1)
    expect(nowLineAt([], TEST_NOW)).toBe(0)
  })

  it('says a meeting is on now only between its start and its end', () => {
    const on = { starts_at: '2026-11-19T08:30:00+11:00', ends_at: '2026-11-19T09:30:00+11:00' }
    expect(meetingNow(on, TEST_NOW)).toBe(true)
    expect(meetingNow({ ...on, ends_at: '2026-11-19T09:00:00+11:00' }, TEST_NOW)).toBe(false)
    expect(meetingNow({ ...on, ends_at: null }, TEST_NOW)).toBe(false)
    expect(meetingNow(meeting(), TEST_NOW)).toBe(false)
  })

  it('takes the pre-read’s state from the server, else from its form', () => {
    expect(preReadStateOf({ pre_read: 'ready', form: null })).toBe('ready')
    expect(preReadStateOf({ form: FORM })).toBe('ready')
    expect(preReadStateOf({ form: { ...FORM, status: 'sent' } })).toBe('ready')
    expect(preReadStateOf({ form: { ...FORM, status: 'drafting' } })).toBe('drafting')
    expect(preReadStateOf({ form: null })).toBe('not_started')
    // Being started from this page now.
    expect(preReadStateOf({ form: null }, true)).toBe('drafting')
  })
})

describe('the Tasks tile (choice 21)', () => {
  it('has the tasks overdue, the most overdue first, then today’s; not the next 7 days', () => {
    const older = task({ id: 'old', due: '2026-11-10', due_at: '2026-11-10T09:00:00+11:00' })
    const day = today({ tasks: [...today().tasks, older] })
    expect(tasksForToday(day).map((one) => one.id)).toEqual(['old', 't1', 't2'])
    expect(tasksForToday(today({ parts: ['calls'] }))).toEqual([])
  })

  it('says when each is due', () => {
    expect(dueWords({ group: 'overdue' }, 'Tue 17 Nov')).toBe('Overdue, due Tue 17 Nov')
    expect(dueWords({ group: 'today' }, 'Thu 19 Nov')).toBe('Due today')
    expect(dueWords({ group: 'soon' }, 'Tue 24 Nov')).toBe('Due Tue 24 Nov')
  })
})

describe('Waiting on you (choice 21)', () => {
  it('counts the calls, the deal steps and the pre-reads, each with its link', () => {
    expect(waitingRows(bentoDay())).toEqual([
      { kind: 'calls', id: 'calls:to_confirm', tab: 'to_confirm', count: 3 },
      { kind: 'calls', id: 'calls:needs_look', tab: 'needs_look', count: 1 },
      { kind: 'count', id: 'count:deal_steps', what: 'deal_steps', count: 1, to: '/deals/501' },
      {
        kind: 'count',
        id: 'count:pre_reads',
        what: 'pre_reads',
        count: 1,
        to: '/assistant/meetings/0f3c9a2e-1111-2222-3333-555555555555',
      },
    ])
  })

  it('sends more than one to its list: my deals by rating, and Meetings', () => {
    const preReads = bentoDay().pre_reads ?? []
    const day = bentoDay({
      deal_steps: [step(), step({ id: '502' })],
      pre_reads: [...preReads, ...preReads.map((one) => ({ ...one, form_id: 'f10' }))],
    })
    expect(waitingRows(day).filter((row) => row.kind === 'count')).toEqual([
      {
        kind: 'count',
        id: 'count:deal_steps',
        what: 'deal_steps',
        count: 2,
        to: '/deals?sort=rating',
      },
      {
        kind: 'count',
        id: 'count:pre_reads',
        what: 'pre_reads',
        count: 2,
        to: '/assistant/meetings',
      },
    ])
  })

  it('counts only the parts a person sees, and only what is above 0', () => {
    expect(ids(waitingRows(bentoDay({ parts: ['calls'] })))).toEqual([
      'calls:to_confirm',
      'calls:needs_look',
    ])
    expect(callsRows(today({ calls: { to_confirm: 0, needs_look: 2 } }))).toEqual([
      { kind: 'calls', id: 'calls:needs_look', tab: 'needs_look', count: 2 },
    ])
    expect(waitingRows(today({ calls: { to_confirm: 0, needs_look: 0 } }))).toEqual([])
    expect(seesWaiting(today({ parts: ['tasks', 'meetings'] }))).toBe(false)
    expect(seesWaiting(today({ parts: ['pre_reads'] }))).toBe(true)
  })
})

describe('Worth a call this month (choice 21)', () => {
  it('has the big moves first, then my picks, each company once', () => {
    const atNorthwind = move({ hubspot_id: '9001', name: 'Northwind' })
    expect(ids(worthRows(bentoDay({ moves: [atNorthwind] }), THREE_PICKS))).toEqual([
      'move:41:new_leader',
      'pick:9002',
      'pick:9003',
    ])
    expect(worthRows(bentoDay({ moves: [] }), [])).toEqual([])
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
    expect(nothingToday({ ...empty, deal_steps: [step()] })).toBe(false)
  })

  it('isn’t known while the tasks can’t be read', () => {
    expect(
      nothingToday({ ...empty, tasks_state: 'no_owner', tasks_sentence: 'Link your account.' }),
    ).toBe(false)
  })

  it('counts only the parts a person sees', () => {
    expect(nothingToday({ ...today({ deals: [deal()] }), ...empty, parts: ['tasks'] })).toBe(true)
  })

  it('isn’t stopped by a deal to nudge: Today no longer shows them, only deal steps', () => {
    const nudge = { ...empty, deals: [deal()] }
    expect(nothingToday(nudge)).toBe(true)
    expect(quietWordsOf(nudge)).toBe('Nothing needs you today.')
    expect(nothingToday({ ...nudge, deal_steps: [step()] })).toBe(false)
  })
})

describe('what an empty Next up says, on Today and on Home (one rule)', () => {
  const empty = today({
    tasks: [],
    meetings: [],
    calls: { to_confirm: 0, needs_look: 0 },
    deals: [],
  })
  const later = meeting({
    starts_at: '2026-11-19T15:00:00+11:00',
    ends_at: '2026-11-19T16:00:00+11:00',
  })

  it('a clear day: "Nothing needs you today."', () => {
    expect(quietWordsOf(empty)).toBe('Nothing needs you today.')
  })

  it.each([
    ['a meeting at 3 pm', { meetings: [later] }],
    [
      'a task due next week',
      { tasks: [task({ id: 't3', group: 'soon', overdue: false, due: '2026-11-24' })] },
    ],
  ])('%s, still to come: "Nothing needs you right now."', (_, change) => {
    const day = { ...empty, ...change }
    // Next up's list is empty at 9 am all the same.
    expect(nextUpList(day, { now: TEST_NOW })).toEqual([])
    expect(quietWordsOf(day)).toBe('Nothing needs you right now.')
  })
})

describe('a row’s company, for L and V', () => {
  const rows = rowsOf(today(), { next: null, tomorrowOpen: true })
  const byId = (id: string): TodayRow | undefined => rows.find((row) => row.id === id)

  it('is the task’s or the meeting’s, and none for a number', () => {
    expect(companyOf(byId('task:t1'))).toEqual(SAMPLE)
    expect(companyOf(byId('meeting:m1'))).toEqual(VITERA)
    expect(companyOf(byId('task:t2'))).toBeNull()
    expect(companyOf(byId('calls:to_confirm'))).toBeNull()
    const counted = rowsOf(bentoDay(), { next: null, tomorrowOpen: false })
    expect(companyOf(counted.find((row) => row.id === 'count:deal_steps'))).toBeNull()
  })

  it('is Next up’s item’s', () => {
    const { next } = nextUpOf(nextUpList(bentoDay(), { now: TEST_NOW }))
    const [first] = rowsOf(bentoDay(), { next, tomorrowOpen: false })
    expect(first?.id).toBe('next-up')
    expect(companyOf(first)).toEqual(SAMPLE)
    expect(onPageOfRow(first)).toEqual({ company_key: '201' })
  })

  it('puts the meeting and its pre-read on screen with its company', () => {
    expect(onPageOfRow(byId('meeting:m1'))).toEqual({ company_key: '202', meeting_id: 'm1' })
    expect(onPageOfRow(byId('meeting:m2'))).toEqual({
      company_key: '201',
      meeting_id: 'm2',
      form_id: '0f3c9a2e-1111-2222-3333-444444444444',
    })
    expect(onPageOfRow(undefined)).toBeNull()
  })

  it('is the company worth a call, by its HubSpot id; none for a lead not in HubSpot', () => {
    const [northwind] = worthRows(today(), THREE_PICKS)
    expect(companyOf(northwind)).toEqual({ key: '9001', name: 'Northwind' })
    expect(onPageOfRow(northwind)).toEqual({ company_key: '9001' })
    const [lead] = worthRows(today({ moves: [move({ hubspot_id: null })] }), [])
    expect(companyOf(lead)).toBeNull()
  })
})

describe('where the focus goes when a row leaves', () => {
  it('is the next row, or the one before the last', () => {
    expect(nextRowId(['a', 'b', 'c'], 'b')).toBe('c')
    expect(nextRowId(['a', 'b', 'c'], 'c')).toBe('b')
    expect(nextRowId(['a'], 'a')).toBeNull()
  })
})
