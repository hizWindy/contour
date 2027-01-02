/**
 * The words kept in the browser until the server has them (PLAN-V35 T5-2: "save as you go without
 * losing words"): kept by report and answer, dropped once saved or sent, small, and still kept
 * for the open page when the browser blocks storage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetReport, forgetText, keepText, keptAnswer, onSavedElsewhere } from './kept'

const KEY = 'assistant.weekly-report-unsaved'

/** The words kept for an answer, or null. */
function keptText(reportId: string, key: 'wins' | 'help' | 'focus'): string | null {
  return keptAnswer(reportId, key)?.text ?? null
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
  // A write that works again ends the blocked state for the next test.
  keepText('reset', 'wins', 'x', '')
  forgetReport('reset')
})

describe('words kept until the server has them', () => {
  it('keeps an answer by its report and key, through a refresh', () => {
    keepText('r1', 'wins', 'A good week.', '')
    keepText('r1', 'help', 'A second voice.', '')
    keepText('r2', 'wins', 'Another report.', '')
    expect(keptText('r1', 'wins')).toBe('A good week.')
    expect(keptText('r1', 'help')).toBe('A second voice.')
    expect(keptText('r2', 'wins')).toBe('Another report.')
    expect(keptText('r2', 'focus')).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')).toEqual({
      r1: { wins: { text: 'A good week.', from: '' }, help: { text: 'A second voice.', from: '' } },
      r2: { wins: { text: 'Another report.', from: '' } },
    })
  })

  it("keeps what the box showed before them, so a line AI adds meanwhile isn't lost", () => {
    keepText('r1', 'wins', 'Mine now.', 'Northwind agreed to meet.')
    expect(keptAnswer('r1', 'wins')).toEqual({
      text: 'Mine now.',
      from: 'Northwind agreed to meet.',
    })
  })

  it('still reads words kept before PLAN-V41, which say nothing of what the box showed', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ r1: { wins: 'From last week.', help: 7 } }))
    expect(keptAnswer('r1', 'wins')).toEqual({ text: 'From last week.', from: '' })
    expect(keptAnswer('r1', 'help')).toBeNull()
  })

  it('drops an answer once saved, and a whole report once sent', () => {
    keepText('r1', 'wins', 'One.', '')
    keepText('r1', 'help', 'Two.', '')
    forgetText('r1', 'wins')
    expect(keptText('r1', 'wins')).toBeNull()
    expect(keptText('r1', 'help')).toBe('Two.')
    forgetReport('r1')
    expect(keptText('r1', 'help')).toBeNull()
    expect(window.localStorage.getItem(KEY)).toBeNull()
  })

  it('keeps the newest 8 reports', () => {
    for (let index = 1; index <= 10; index += 1) keepText(`r${String(index)}`, 'wins', 'Words.', '')
    expect(keptText('r1', 'wins')).toBeNull()
    expect(keptText('r2', 'wins')).toBeNull()
    expect(keptText('r3', 'wins')).toBe('Words.')
    expect(keptText('r10', 'wins')).toBe('Words.')
  })

  it('gives nothing once the storage is cleared, or holds something that is not ours', () => {
    keepText('r1', 'wins', 'One.', '')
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
    keepText('r1', 'wins', 'Still here.', '')
    expect(keptText('r1', 'wins')).toBe('Still here.')
    forgetText('r1', 'wins')
    expect(keptText('r1', 'wins')).toBeNull()
  })
})

describe('another tab of this browser', () => {
  const two = JSON.stringify({
    r1: { wins: { text: 'A', from: '' }, help: { text: 'B', from: '' } },
  })
  const one = JSON.stringify({ r1: { help: { text: 'B', from: '' } } })

  it.each([
    ['saved one of two answers', KEY, two, one, 1],
    ['saved the last one', KEY, one, null, 1],
    ['typed the first words of an answer', KEY, one, two, 0],
    ['typed on', KEY, one, one.replace('B', 'Be'), 0],
    ['changed something else', 'lead-finder-theme', two, null, 0],
    ['left something that is not ours', KEY, 'junk', null, 0],
  ])('%s', (_, key, oldValue, newValue, times) => {
    const look = vi.fn()
    const stop = onSavedElsewhere(look)
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue }))
    expect(look).toHaveBeenCalledTimes(times)
    stop()
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, oldValue: two, newValue: null }))
    expect(look).toHaveBeenCalledTimes(times)
  })
})
