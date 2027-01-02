/** What the promises work out (PLAN-V41 T3-3). Made-up names only. */
import { describe, expect, it } from 'vitest'
import type { CompanyPromises } from '@/api/hooks/promises'
import { LOGISTICS, promise, threePromises } from './fixtures'
import { promiseTask, taskDay, withoutPromise, withPromiseBack } from './rules'
import { dueWords, promisesWords, taskNotes } from './words'

/** A Wednesday. */
const TODAY = '2026-11-18'
const ids = (list: CompanyPromises): string[] => list.promises.map((one) => one.id)

const LIST: CompanyPromises = {
  on: true,
  promises: threePromises(),
  total: 5,
  sentence: null,
  copied_at: null,
}

describe('a list with one gone, and back', () => {
  it('counts every open one, shown here or not', () => {
    const without = withoutPromise(LIST, 'p2')
    expect(ids(without)).toEqual(['p1', 'p3'])
    expect(without.total).toBe(4)
  })

  it('puts it back where it was, once', () => {
    const back = withPromiseBack(withoutPromise(LIST, 'p2'), promise('p2'), 1)
    expect(ids(back)).toEqual(['p1', 'p2', 'p3'])
    expect(back.total).toBe(5)
    expect(withPromiseBack(back, promise('p2'), 1)).toBe(back)
  })
})

describe('the day it names', () => {
  it.each([
    [{ due_on: '2026-11-20', late: false }, 'By 20 Nov'],
    [{ due_on: '2026-11-16', late: true }, 'Late, was due 16 Nov'],
    [{ due_on: '2027-01-08', late: false }, 'By 8 Jan 2027'],
    [{ due_on: null, late: false }, null],
  ])('%o says %s', (when, words) => {
    expect(dueWords(when, TODAY)).toBe(words)
  })

  it('counts them in words', () => {
    expect(promisesWords(1)).toBe('1 promise')
    expect(promisesWords(2)).toBe('2 promises')
  })
})

describe('the task it becomes', () => {
  it.each([
    ['its own day', '2026-11-20', TODAY, '2026-11-20'],
    ['today, once that day has passed', '2026-11-16', TODAY, TODAY],
    ['Monday, when that is at a weekend', '2026-11-20', '2026-11-21', '2026-11-23'],
    ['the next working day, with no day named', null, TODAY, '2026-11-19'],
    ['Monday, with no day named on a Friday', null, '2026-11-20', '2026-11-23'],
  ])('is due on %s', (_, due_on, today, day) => {
    expect(taskDay({ due_on }, today)).toBe(day)
  })

  it('starts with the promise’s own words, its day and the words that show it', () => {
    const draft = promiseTask(promise('p1'), LOGISTICS, 'u-1', new Date('2026-11-17T22:00:00Z'))
    expect(draft).toMatchObject({
      action: 'task',
      kind: 'todo',
      by: 'u-1',
      company: { found: LOGISTICS },
      subject: 'Send the revised floor plan',
      due: '2026-11-20',
      when: 'Fri 20 Nov 2026',
      forWhom: null,
      body: 'We promised this on a call on 11 Nov: "I\'ll send the revised floor plan by Friday"',
      promiseId: 'p1',
    })
  })

  it('says it was said in a meeting, for one from a meeting', () => {
    expect(taskNotes(promise('p2', { source: 'meeting' }), TODAY)).toMatch(
      /^We promised this in a meeting on 11 Nov: /,
    )
  })
})
