/**
 * The phone's Back button closes a sheet (PLAN-V33 choice 35). Opening a sheet adds a step to the
 * browser's history, at the same address. Back takes the step away, and the sheet closes. Closing
 * it any other way (Esc, a tap outside, its close button, the page closing it) takes the step away
 * too, so Back never lands on the same page twice. Leaving for another page from inside the sheet
 * (`leave`) takes the step away first, then goes, so the new page takes the step's place.
 *
 * The step is a copy of the page's own history entry with one mark added, so the router reads the
 * same address and key from it, and nothing on the page changes when it is added.
 */
import { useCallback, useEffect, useRef } from 'react'

/** The mark on a sheet's history step. */
const MARK = 'contour-sheet'

interface Step {
  token: string
  /** Back took it away already. */
  gone: boolean
  /** Its effect was cleaned up: it goes, unless the effect runs again at once (StrictMode). */
  ending: boolean
  /** What runs once it is gone, like going to another page. */
  then: (() => void) | null
}

let made = 0

function stateNow(): Record<string, unknown> {
  const state: unknown = window.history.state
  return typeof state === 'object' && state !== null
    ? { ...(state as Record<string, unknown>) }
    : {}
}

/** True while the browser's current history entry is this step. */
function isOn(step: Step): boolean {
  return stateNow()[MARK] === step.token
}

/**
 * True while the browser's current history entry is a sheet's step. A page that keeps its panel in
 * the address waits for the step to go before it changes the address (`apps/finance/claims/shell`):
 * changing it sooner would replace the step, and leave the entry under it as it was.
 */
export function onSheetStep(): boolean {
  return typeof stateNow()[MARK] === 'string'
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
    const done = (): void => {
      window.removeEventListener('popstate', done)
      then()
    }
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
      closeNow.current()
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
