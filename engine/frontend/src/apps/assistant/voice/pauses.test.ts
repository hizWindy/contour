/**
 * Smart pauses (PLAN-V24 choice 8, T2-2; PLAN-V33 choice 8, T2-1): which words wait the long pause,
 * because they sound unfinished or pass 10 real words. The waits are read from the session's own
 * `TIMES`, never a copy. The session's own timing is in `conversation.test.ts` and
 * `bar-session.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { TIMES } from './bar-session'
import { pauseFor, soundsUnfinished } from './pauses'

describe('the three numbers live in TIMES (PLAN-V33 choice 8, TBC at L3)', () => {
  it('a 2-second pause, a 4-second long one, and the long one past 10 real words', () => {
    expect(TIMES.pause).toBe(2000)
    expect(TIMES.longPause).toBe(4000)
    expect(TIMES.longAfterWords).toBe(10)
  })
})

describe('words that sound unfinished wait the long pause', () => {
  it.each([
    'Log a call with',
    'Log a call with, um',
    'Add a task for',
    'Email Sam that',
    'Make the pre-read for my meeting with the',
    'Log a call',
    'um, log a call',
    'Add a task',
    'Email',
    'Spoke to Jo Sample and',
    'um',
  ])('"%s"', (said) => {
    expect(soundsUnfinished(said)).toBe(true)
    expect(pauseFor(said, TIMES)).toBe(TIMES.longPause)
  })
})

describe('words that sound finished end after the short one', () => {
  it.each([
    'Log a call with Northwind',
    'Add a task to send the quote on Friday',
    'Open today',
    'Send it',
    'Make the follow-up Monday',
  ])('"%s"', (said) => {
    expect(soundsUnfinished(said)).toBe(false)
    expect(pauseFor(said, TIMES)).toBe(TIMES.pause)
  })

  it('no words at all is no turn: the short pause', () => {
    expect(soundsUnfinished('')).toBe(false)
  })
})

describe('more than 10 real words wait the long pause too (PLAN-V33 choice 8)', () => {
  it.each([
    // 11 real words.
    'Add a task to send Sample Logistics the quote on Monday',
    // 13 real words.
    'Log a call with Jo Sample at Sample Logistics, they move in March',
  ])('"%s" sounds finished, and still waits', (said) => {
    expect(soundsUnfinished(said)).toBe(false)
    expect(pauseFor(said, TIMES)).toBe(TIMES.longPause)
  })

  it('10 real words are not more than 10: the short pause', () => {
    expect(pauseFor('Add a task to send Northwind the quote on Friday', TIMES)).toBe(TIMES.pause)
  })

  it('"um" and "uh" are not real words, so they never tip a turn over 10', () => {
    expect(pauseFor('Um, add a task to send Northwind the quote, uh, on Friday', TIMES)).toBe(
      TIMES.pause,
    )
  })

  it('the count is longAfterWords, from TIMES', () => {
    const said = 'Add a task to send Northwind the quote on Friday'
    expect(pauseFor(said, { ...TIMES, longAfterWords: 9 })).toBe(TIMES.longPause)
  })
})
