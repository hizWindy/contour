/**
 * Where the focus goes after Reset, Delete, Restore and Undo: never to the page's body, where the
 * keyboard has to start again from the top (WCAG 2.4.3; the PLAN-V34 T1-6 check found it there
 * after every box, change and Undo). Three things send it there: a box opened in code has no
 * trigger, so Radix gives the focus to nothing as it closes; a change can take away or disable the
 * button that had the focus; and the toast's Undo goes with its toast.
 *
 * - `useBoxFocus`: a box gives the focus back to the button that opened it after Cancel or Esc,
 *   and after its change to the change's place.
 * - `keepFocus`: while a change is drawn, a lost focus goes to the change's place as soon as it
 *   can take it. A click anywhere stops it: the person has moved on.
 */
import { useLayoutEffect, useRef } from 'react'

/** The places the focus can go after a change, best first: the first that can take it does. */
export type FocusTargets = () => readonly (HTMLElement | null | undefined)[]

/** How often a lost focus is looked for. */
const EVERY_MS = 50
/** How long after the change's answer: long enough for the lists to read it again. */
const GRACE_MS = 5_000
/** The longest it ever keeps the focus, for an answer that never comes. */
const MOST_MS = 60_000

/** True when nothing useful has the focus: the page's body, a button that left or one disabled. */
function focusLost(): boolean {
  // A page that has gone (a test's page after it ends) has nothing to keep the focus on.
  if (typeof document === 'undefined') return false
  const focused = document.activeElement
  return (
    focused === null ||
    focused === document.body ||
    !focused.isConnected ||
    focused.matches(':disabled')
  )
}

/** Focuses the first target that takes it, and says whether one did. */
export function focusFirst(targets: readonly (HTMLElement | null | undefined)[]): boolean {
  for (const target of targets) {
    if (!target?.isConnected || target.matches(':disabled')) continue
    target.focus({ preventScroll: true })
    if (document.activeElement === target) {
      target.scrollIntoView({ block: 'nearest' })
      return true
    }
  }
  return false
}

let stopKeeping: (() => void) | null = null

/**
 * Keeps the focus on the page while `change` is drawn: until a little after its answer, a lost
 * focus goes to the first of `targets` that can take it. One change at a time: a newer one takes
 * over. Without `change`, it keeps the focus for a little while from now.
 */
export function keepFocus(
  targets: FocusTargets,
  change: Promise<unknown> = Promise.resolve(),
): void {
  stopKeeping?.()
  let ending: number | undefined
  const looking = window.setInterval(() => {
    if (focusLost()) focusFirst(targets())
  }, EVERY_MS)
  const stop = (): void => {
    window.clearInterval(looking)
    window.clearTimeout(ending)
    document.removeEventListener('pointerdown', stop, true)
    if (stopKeeping === stop) stopKeeping = null
  }
  const answered = (): void => {
    if (stopKeeping !== stop) return
    window.clearTimeout(ending)
    ending = window.setTimeout(stop, GRACE_MS)
  }
  ending = window.setTimeout(stop, MOST_MS)
  document.addEventListener('pointerdown', stop, true)
  stopKeeping = stop
  void change.then(answered, answered)
}

/**
 * The focus of a box opened in code, which has no trigger: back to the button that opened it after
 * Cancel or Esc, and after its change to `after`'s first target that can take it (else the opener,
 * until the change is drawn).
 */
export function useBoxFocus(open: boolean, after?: FocusTargets) {
  const opener = useRef<HTMLElement | null>(null)
  const change = useRef<Promise<unknown> | null>(null)
  // Read before Radix moves the focus inside, which it does in an effect, after this one.
  useLayoutEffect(() => {
    if (!open) return
    change.current = null
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }, [open])
  return {
    /** The box's button made its change: the focus follows it. */
    changed: (made: Promise<unknown> = Promise.resolve()): void => {
      change.current = made
    },
    onCloseAutoFocus: (event: Event): void => {
      event.preventDefault()
      const made = change.current
      if (made && after) {
        focusFirst([...after(), opener.current])
        keepFocus(after, made)
      } else {
        focusFirst([opener.current])
      }
    },
  }
}
