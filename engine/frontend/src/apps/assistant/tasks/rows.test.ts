/**
 * The rules behind the Tasks page's rows (PLAN-V33 T3-4): the groups and their order, the filters
 * on the page, J and K's order, Move it to's days and time (9:00 am Melbourne, in summer time
 * too), a moved task's place, and the address. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import { NORTHWIND } from '../today/fixtures'
import { doneTask, item, openTasks } from './fixtures'
import { readTasks, tasksHref, writeTasks } from './params'
import {
  calendarDate,
  calendarDay,
  dueAtOf,
  filtering,
  groupOn,
  groupsOf,
  matches,
  nextMondayOf,
  nextRowId,
  NO_FILTER,
  placeTask,
  rowIdsOf,
  taskIdOfRow,
  tomorrowOf,
} from './rows'
import { longDay } from './use-changes'
import { dueText } from './words'

// Thursday 19 November 2026, Melbourne time: This week runs to Sunday 22 Nov.
const TODAY = '2026-11-19'

describe('the groups (choice 16)', () => {
  it.each([
    [null, 'no_date'],
    ['2026-11-18', 'overdue'],
    ['2026-11-19', 'today'],
    ['2026-11-20', 'this_week'],
    ['2026-11-22', 'this_week'],
    ['2026-11-23', 'later'],
  ] as const)('a task due %s is in %s', (day, group) => {
    expect(groupOn(day, TODAY)).toBe(group)
  })

  it('This week, seen on a Sunday, is only that Sunday', () => {
    expect(groupOn('2026-11-22', '2026-11-22')).toBe('today')
    expect(groupOn('2026-11-23', '2026-11-22')).toBe('later')
  })

  it('keeps the five groups in order and leaves out an empty one', () => {
    const [overdue, , thisWeek] = openTasks()
    if (!overdue || !thisWeek) throw new Error('No tasks')
    expect(groupsOf([thisWeek, overdue]).map((section) => section.group)).toEqual([
      'overdue',
      'this_week',
    ])
    expect(groupsOf(openTasks()).map((section) => section.group)).toEqual([
      'overdue',
      'today',
      'this_week',
      'later',
      'no_date',
    ])
  })

  it('words each due line', () => {
    expect(dueText('overdue', '2026-11-17', null, TODAY)).toBe('Overdue, due Tue 17 Nov')
    expect(dueText('today', TODAY, null, TODAY)).toBe('Due today')
    expect(dueText('later', '2026-12-02', null, TODAY)).toBe('Due Wed 2 Dec')
    expect(dueText('no_date', null, null, TODAY)).toBe('No due date')
    expect(dueText('done', null, '2026-11-18T15:00:00+11:00', TODAY)).toBe('Done Wed 18 Nov')
    expect(dueText('later', '2027-01-04', null, TODAY)).toBe('Due Mon 4 Jan 2027')
  })
})

describe('the filters work on the page (choice 17)', () => {
  it('none picked and nothing typed: every task, and no filter', () => {
    expect(openTasks().every((task) => matches(task, NO_FILTER))).toBe(true)
    expect(filtering(NO_FILTER)).toBe(false)
    expect(filtering({ kinds: [], q: '  ' })).toBe(false)
  })

  it('the types picked', () => {
    const calls = { kinds: ['call'] as const, q: '' }
    expect(
      openTasks()
        .filter((task) => matches(task, calls))
        .map((task) => task.id),
    ).toEqual(['t1'])
    expect(filtering(calls)).toBe(true)
  })

  it('every word typed, in the subject or the company, in any case', () => {
    const typed = (q: string) =>
      openTasks()
        .filter((task) => matches(task, { kinds: [], q }))
        .map((task) => task.id)
    expect(typed('NORTHWIND')).toEqual(['t3', 't4'])
    expect(typed('northwind lease')).toEqual(['t4'])
    expect(typed('floor vitera')).toEqual(['t2'])
    expect(typed('parking')).toEqual(['t5'])
    expect(typed('nothing like this')).toEqual([])
  })
})

describe('J and K’s order (choice 20)', () => {
  it('the groups’ rows, then Done lately’s while it is open', () => {
    const ids = rowIdsOf(groupsOf(openTasks()), [doneTask()])
    expect(ids).toEqual(['task:t1', 'task:t2', 'task:t3', 'task:t4', 'task:t5', 'done:t9'])
    expect(taskIdOfRow('done:t9')).toBe('t9')
  })

  it('the focus moves on to the next row, or the one before the last', () => {
    const ids = ['task:t1', 'task:t2', 'task:t3']
    expect(nextRowId(ids, 'task:t1')).toBe('task:t2')
    expect(nextRowId(ids, 'task:t3')).toBe('task:t2')
    expect(nextRowId(['task:t1'], 'task:t1')).toBeNull()
    expect(nextRowId(ids, 'task:t9')).toBeNull()
  })
})

describe('Move it to (choices 18 and 19)', () => {
  it('Tomorrow, and Next Monday (a week on, from a Monday)', () => {
    expect(tomorrowOf(TODAY)).toBe('2026-11-20')
    expect(tomorrowOf('2026-12-31')).toBe('2027-01-01')
    expect(nextMondayOf(TODAY)).toBe('2026-11-23')
    expect(nextMondayOf('2026-11-22')).toBe('2026-11-23')
    expect(nextMondayOf('2026-11-23')).toBe('2026-11-30')
  })

  it('9:00 am Melbourne time, in summer time and in winter', () => {
    expect(dueAtOf('2026-11-20')).toBe('2026-11-20T09:00:00+11:00')
    expect(dueAtOf('2026-06-15')).toBe('2026-06-15T09:00:00+10:00')
    // The days the clocks change, at 2 or 3 am: 9:00 am is after the change.
    expect(dueAtOf('2026-04-05')).toBe('2026-04-05T09:00:00+10:00')
    expect(dueAtOf('2026-10-04')).toBe('2026-10-04T09:00:00+11:00')
  })

  it('gives the calendar Melbourne’s days as its own, and back', () => {
    const date = calendarDate('2026-11-27')
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([
      2026, 10, 27, 0,
    ])
    expect(calendarDay(date)).toBe('2026-11-27')
    expect(calendarDay(calendarDate('2027-01-04'))).toBe('2027-01-04')
  })

  it('says the day as the server’s toast does', () => {
    expect(longDay('2026-12-09', TODAY)).toBe('Wednesday 9 Dec')
    expect(longDay('2026-11-20', TODAY)).toBe('Friday 20 Nov')
    expect(longDay('2027-01-04', TODAY)).toBe('Monday 4 Jan 2027')
  })

  it('puts a moved task in its place: its group, soonest due first', () => {
    const moved = item({
      group: 'this_week',
      due: '2026-11-22',
      due_at: '2026-11-22T09:00:00+11:00',
    })
    expect(placeTask(openTasks(), moved).map((task) => task.id)).toEqual([
      't2',
      't3',
      't1',
      't4',
      't5',
    ])
    const sooner = item({ group: 'this_week', due: '2026-11-20', due_at: dueAtOf('2026-11-20') })
    expect(placeTask(openTasks(), sooner).map((task) => task.id)).toEqual([
      't2',
      't1',
      't3',
      't4',
      't5',
    ])
  })

  it('puts a task with no due date first in No date, and a later one last', () => {
    const undated = item({ id: 't6', group: 'no_date', due: null, due_at: null })
    expect(placeTask(openTasks(), undated).map((task) => task.id)).toEqual([
      't1',
      't2',
      't3',
      't4',
      't6',
      't5',
    ])
    const last = item({
      id: 't8',
      group: 'later',
      due: '2027-02-01',
      due_at: '2027-02-01T09:00:00+11:00',
      company: NORTHWIND,
    })
    expect(placeTask(openTasks(), last).map((task) => task.id)).toEqual([
      't1',
      't2',
      't3',
      't4',
      't8',
      't5',
    ])
  })
})

describe('the address', () => {
  it('reads whose tasks, the types and the words, with the defaults', () => {
    expect(readTasks(new URLSearchParams(''))).toEqual({ view: 'mine', kinds: [], q: '' })
    expect(
      readTasks(new URLSearchParams('view=team&type=todo&type=call&type=meeting&q=northwind')),
    ).toEqual({ view: 'team', kinds: ['call', 'todo'], q: 'northwind' })
    expect(readTasks(new URLSearchParams('view=everyone')).view).toBe('mine')
  })

  it('writes them, leaving out the defaults', () => {
    const written = writeTasks(new URLSearchParams('q=old'), {
      view: 'assigned',
      kinds: ['email', 'call'],
      q: '',
    })
    expect(written.toString()).toBe('view=assigned&type=call&type=email')
    expect(writeTasks(written, { view: 'mine', kinds: [] }).toString()).toBe('')
  })

  it('links to a view', () => {
    expect(tasksHref()).toBe('/assistant/tasks')
    expect(tasksHref('team')).toBe('/assistant/tasks?view=team')
  })
})
