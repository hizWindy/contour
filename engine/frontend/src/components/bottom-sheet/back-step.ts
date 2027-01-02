/**
 * The phone's Back button closes a sheet (PLAN-V33 choice 35). Opening a sheet adds a step to the
 * browser's history, at the same address. Back takes the step away, and the sheet closes. Closing
 * it any other way (Esc, a tap outside, its close button, the page closing it) takes the step away
 * too, so Back never lands on the same page twice. Leaving for another page from inside the sheet
 * (`leave`) takes the step away first, then goes, so the new page takes the step's place.
 *
 * The step is a copy of the page's own history entry with one mark added, so the router reads the
 * same address and key from it, and nothing on the page changes when it is added.
 *
 * A page may change the address while its sheet is open, like the tab of a Key project's panel or
 * its Previous and Next (PLAN-V40 choices 41 and 42). The router writes a new entry over the step,
 * without the mark, so the page passes `sheetStepState()` as that change's `state`: the new entry
 * is then still the sheet's step, and closing the sheet takes it away as before. When the sheet is
 * left for another page, the entry under the step gets the address the sheet last had, so Back
 * from that page opens what was on screen, not what the sheet first opened on.
 *
 * A page whose panel has a step of its own under the sheet's goes back over that one too as the
 * panel closes (Calendar, PLAN-V41 T2-11). `stepGoes()` tells it why the sheet's step went.
 */
import { useCallback, useEffect, useRef } from 'react'

/** The mark on a sheet's history step. */
const MARK = 'contour-sheet'

interface Step {
  token: string
  /** The address it was added at: the address of the entry under it. */
  at: string
  /** Back took it away already. */
  gone: boolean
  /** Its effect was cleaned up: it goes, unless the effect runs again at once (StrictMode). */
  ending: boolean
  /** What runs once it is gone, like going to another page. */
  then: (() => void) | null
}

let made = 0

/** Why a sheet's step is going, for as long as the sheet says so to its page. */
let goes: 'back' | 'leave' | null = null

/**
 * Why a sheet's step is going, read by a page as it hears that its sheet closed. `back`: Back was
 * pressed. `leave`: the sheet goes to another page next, so the page may leave its address as it
 * is. Null: it was closed any other way.
 */
export function stepGoes(): 'back' | 'leave' | null {
  return goes
}

function stateNow(): Record<string, unknown> {
  const state: unknown = window.history.state
  return typeof state === 'object' && state !== null
    ? { ...(state as Record<string, unknown>) }
    : {}
}

function addressNow(): string {
  const { pathname, search, hash } = window.location
  return `${pathname}${search}${hash}`
}

/**
 * The mark on the browser's current history entry: the step's own, or the one a page carried
 * through a change of address (the router keeps a change's `state` under `usr`).
 */
function markNow(): unknown {
  const state = stateNow()
  if (typeof state[MARK] === 'string') return state[MARK]
  const carried: unknown = state.usr
  return typeof carried === 'object' && carried !== null
    ? (carried as Record<string, unknown>)[MARK]
    : undefined
}

/** True while the browser's current history entry is this step. */
function isOn(step: Step): boolean {
  return markNow() === step.token
}

/**
 * True while the browser's current history entry is a sheet's step. A page that keeps its panel in
 * the address waits for the step to go before it changes the address (`components/panel-frame`):
 * changing it sooner would replace the step, and leave the entry under it as it was.
 */
export function onSheetStep(): boolean {
  return typeof markNow() === 'string'
}

/**
 * What a page passes as the router's `state` when it changes the address while its sheet is open:
 * `navigate(to, { replace: true, state: sheetStepState() })`. The new entry is then still the
 * sheet's step. Undefined when the current entry is no sheet's step, as on a laptop: the change
 * then needs nothing from here.
 */
export function sheetStepState(): Record<string, string> | undefined {
  const mark = markNow()
  return typeof mark === 'string' ? { [MARK]: mark } : undefined
}

/**
 * Takes the step away, as Back would, then runs what waits for it. A step that isn't the current
 * entry any more (the router replaced it, or a page went on top) is left alone.
 */
function takeAway(step: Step): void {
  const then = step.then
  step.then = null
  if (!isOn(step)) {
    then?.()
    return
  }
  if (then) {
    // The page changed the address while the sheet was open: the entry under the step still has
    // the old one. Leaving for another page, it gets the last one, so Back from there opens it.
    const last = addressNow()
    const done = (): void => {
      window.removeEventListener('popstate', done)
      goes = null
      if (last !== step.at) window.history.replaceState(window.history.state, '', last)
      then()
    }
    goes = 'leave'
    window.addEventListener('popstate', done)
  }
  window.history.back()
}

/**
 * While `open`, the browser's Back button calls `close`. Keep the part that calls this drawn while
 * closed, and change `open`: the step is added as it opens. Returns `leave(then)`: it closes, and
 * runs `then` (like going to another page) once the step is gone.
 */
export function useBackStep(open: boolean, close: () => void): (then: () => void) => void {
  const closeNow = useRef(close)
  useEffect(() => {
    closeNow.current = close
  })
  const step = useRef<Step | null>(null)

  useEffect(() => {
    if (!open) return undefined
    let current = step.current
    if (current?.ending === true) {
      // The effect ran again at once (React's StrictMode, in development): the step stays.
      current.ending = false
    } else {
      made += 1
      current = {
        token: `${Date.now().toString(36)}.${made.toString(36)}`,
        at: addressNow(),
        gone: false,
        ending: false,
        then: null,
      }
      step.current = current
      window.history.pushState({ ...stateNow(), [MARK]: current.token }, '')
    }
    const mine = current
    const onPop = (): void => {
      if (mine.gone || isOn(mine)) return
      mine.gone = true
      goes = 'back'
      closeNow.current()
      goes = null
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      if (mine.gone) {
        if (step.current === mine) step.current = null
        return
      }
      mine.ending = true
      queueMicrotask(() => {
        if (!mine.ending) return
        mine.ending = false
        if (step.current === mine) step.current = null
        takeAway(mine)
      })
    }
  }, [open])

  return useCallback((then: () => void) => {
    const current = step.current
    if (current && !current.gone) {
      current.then = then
      closeNow.current()
      return
    }
    closeNow.current()
    then()
  }, [])
}
