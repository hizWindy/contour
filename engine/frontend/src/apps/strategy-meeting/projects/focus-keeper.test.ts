/**
 * Where the focus goes on Key projects when what has it goes (`focus-keeper.ts`): the first place
 * still there and usable, only for the change held, only for `WATCH_MS`, and only when the focus
 * was lost. The page's own tests are in `panel.test.tsx` and `pop-ups.test.tsx`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { firstUsable, makeFocusKeeper, WATCH_MS } from './focus-keeper'

function button(words: string, change: (one: HTMLButtonElement) => void = () => undefined) {
  const one = document.createElement('button')
  one.textContent = words
  change(one)
  document.body.append(one)
  return one
}

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('firstUsable', () => {
  it('skips what is gone, turned off or inert', () => {
    const gone = document.createElement('button')
    const off = button('Off', (one) => {
      one.disabled = true
    })
    const inert = document.createElement('div')
    inert.setAttribute('inert', '')
    inert.append(document.createElement('button'))
    document.body.append(inert)
    const next = button('Sample Legal')
    expect(firstUsable([null, gone, off, inert.querySelector('button'), undefined, next])).toBe(
      next,
    )
    expect(firstUsable([gone, null])).toBeNull()
  })
})

describe('the focus keeper', () => {
  it('gives the place only for the change held', () => {
    const keeper = makeFocusKeeper()
    const list = button('Business development')
    expect(keeper.place()).toBeNull()
    keeper.hold('pop-up', () => [list])
    expect(keeper.place()).toBe(list)
    expect(keeper.place('pop-up')).toBe(list)
    expect(keeper.place('take-off')).toBeNull()
  })

  it('puts a lost focus back when the list comes, and leaves a focus the person has', () => {
    const keeper = makeFocusKeeper()
    const next = button('Sample Legal')
    const theirs = button('Search projects')
    keeper.hold('take-off', () => [next])

    theirs.focus()
    keeper.settle()
    expect(theirs).toHaveFocus()

    theirs.remove()
    expect(document.activeElement).toBe(document.body)
    keeper.settle()
    expect(next).toHaveFocus()
  })

  it(`stops after ${String(WATCH_MS / 1000)} seconds`, () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T01:00:00Z') })
    const keeper = makeFocusKeeper()
    const next = button('Sample Legal')
    keeper.hold('take-off', () => [next])
    vi.setSystemTime(Date.now() + WATCH_MS + 1)
    expect(keeper.place()).toBeNull()
    keeper.settle()
    expect(document.activeElement).toBe(document.body)
  })
})
