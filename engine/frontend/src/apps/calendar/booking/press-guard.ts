/**
 * A double Enter or a double tap counts as one press (PLAN-V41 T1-2).
 *
 * "Book it" closes its card at once, so the second press lands on whatever is there by then: the
 * button that opened the card (the focus goes back to it), the message's Undo, or the page that was
 * under the card. None of them takes it. For the first 0.4 seconds after the press, a click, a tap,
 * Enter and Space do nothing. A key that is still down after that does nothing until it is let go.
 *
 * The same when a card comes back: the second press of a double press on Undo would land beside the
 * card, and close it.
 *
 * Esc still works at once, and so does typing: a key in a text box is never taken away.
 */
import { isTyping } from '@/lib/is-typing'
import { UNDO_GUARD_MS } from './hold-undo'

const POINTER = ['pointerdown', 'mousedown', 'click'] as const

/** Ends the guard that runs now, if one does. */
let end: (() => void) | null = null

function swallow(event: Event): void {
  event.preventDefault()
  event.stopPropagation()
}

/** Takes no press for a moment: call it as a press is used. */
export function guardPresses(ms: number = UNDO_GUARD_MS): void {
  end?.()
  /** The moment itself. */
  let settling = true
  /** Enter or Space may still be down from a press in that moment: nothing said it came up. */
  let down = true

  const onKeyDown = (event: KeyboardEvent): void => {
    if ((event.key !== 'Enter' && event.key !== ' ') || isTyping(event)) return
    if (settling) {
      down = true
      swallow(event)
    } else if (event.repeat && down) {
      swallow(event)
    } else {
      // A fresh press, after the moment: it is a real one.
      stop()
    }
  }
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    down = false
    if (!settling) stop()
  }
  const letPointersThrough = (): void => {
    for (const kind of POINTER) document.removeEventListener(kind, swallow, true)
  }
  const timer = window.setTimeout(() => {
    settling = false
    letPointersThrough()
    if (!down) stop()
  }, ms)
  const stop = (): void => {
    window.clearTimeout(timer)
    letPointersThrough()
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('keyup', onKeyUp, true)
    if (end === stop) end = null
  }

  end = stop
  for (const kind of POINTER) document.addEventListener(kind, swallow, true)
  document.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('keyup', onKeyUp, true)
}

/** For tests: the guard is over. */
export function endGuard(): void {
  end?.()
}
