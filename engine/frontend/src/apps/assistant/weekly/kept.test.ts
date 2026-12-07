/**
 * The words kept in the browser until the server has them (PLAN-V35 T5-2: "save as you go without
 * losing words"): kept by report and answer, dropped once saved or sent, small, and still kept
 * for the open page when the browser blocks storage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetReport, forgetText, keepText, keptText } from './kept'

const KEY = 'assistant.weekly-report-unsaved'

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
  // A write that works again ends the blocked state for the next test.
  keepText('reset', 'wins', 'x')
  forgetReport('reset')
})

describe('words kept until the server has them', () => {
  it('keeps an answer by its report and key, through a refresh', () => {
    keepText('r1', 'wins', 'A good week.')
    keepText('r1', 'help', 'A second voice.')
    keepText('r2', 'wins', 'Another report.')
    expect(keptText('r1', 'wins')).toBe('A good week.')
    expect(keptText('r1', 'help')).toBe('A second voice.')
    expect(keptText('r2', 'wins')).toBe('Another report.')
    expect(keptText('r2', 'focus')).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')).toEqual({
      r1: { wins: 'A good week.', help: 'A second voice.' },
      r2: { wins: 'Another report.' },
    })
  })

  it('drops an answer once saved, and a whole report once sent', () => {
    keepText('r1', 'wins', 'One.')
    keepText('r1', 'help', 'Two.')
    forgetText('r1', 'wins')
    expect(keptText('r1', 'wins')).toBeNull()
    expect(keptText('r1', 'help')).toBe('Two.')
    forgetReport('r1')
    expect(keptText('r1', 'help')).toBeNull()
    expect(window.localStorage.getItem(KEY)).toBeNull()
  })

  it('keeps the newest 8 reports', () => {
    for (let index = 1; index <= 10; index += 1) keepText(`r${String(index)}`, 'wins', 'Words.')
    expect(keptText('r1', 'wins')).toBeNull()
    expect(keptText('r2', 'wins')).toBeNull()
    expect(keptText('r3', 'wins')).toBe('Words.')
    expect(keptText('r10', 'wins')).toBe('Words.')
  })

  it('gives nothing once the storage is cleared, or holds something that is not ours', () => {
    keepText('r1', 'wins', 'One.')
    window.localStorage.clear()
    expect(keptText('r1', 'wins')).toBeNull()
    window.localStorage.setItem(KEY, 'not json')
    expect(keptText('r1', 'wins')).toBeNull()
  })

  it('keeps the words for the open page when the browser blocks storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    keepText('r1', 'wins', 'Still here.')
    expect(keptText('r1', 'wins')).toBe('Still here.')
    forgetText('r1', 'wins')
    expect(keptText('r1', 'wins')).toBeNull()
  })
})
