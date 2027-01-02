/** The last look and time picked, kept in this browser (PLAN-V41 choice 10). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepChoice, keptChoice } from './remember'

afterEach(() => {
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('the choice kept in the browser', () => {
  it('is nothing at first, then the last one kept', () => {
    expect(keptChoice()).toBeNull()
    keepChoice({ look: 'table', span: 'month' })
    expect(keptChoice()).toEqual({ look: 'table', span: 'month' })
    keepChoice({ look: 'board', span: 'day' })
    expect(keptChoice()).toEqual({ look: 'board', span: 'day' })
  })

  it.each(['', 'not json', 'null', '[]', '{}', '{"look":"timeline","time":"week"}', '"table"'])(
    'is nothing when what is kept can’t be read: %s',
    (kept) => {
      window.localStorage.setItem('calendar.view', kept)
      expect(keptChoice()).toBeNull()
    },
  )

  it('is nothing in a browser that keeps nothing, and breaks nothing there', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('private window')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('private window')
    })
    expect(() => {
      keepChoice({ look: 'table', span: 'week' })
    }).not.toThrow()
    expect(keptChoice()).toBeNull()
  })
})
