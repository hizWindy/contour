/**
 * For a card that scrolls under its own row of buttons, like "Book it" (PLAN-V41 T2-11): what gets
 * the focus by keyboard comes into view clear of that row. A browser takes what is under the row
 * for visible, and leaves it there. Both parts go on the part that holds the card and the row.
 */
import type { KeyboardEvent } from 'react'

/**
 * Room for the row, which is 65 to 77px high, and more while it says what went wrong. Its own
 * buttons are in view already.
 */
export const CLEAR_OF_BUTTONS =
  '[&_:is(a,button,input,textarea):not([data-slot$=-actions]_*)]:scroll-mb-36'

/** `onKeyUp`: a browser brings in a text box by its caret alone, without that margin. */
export function showFocused(event: KeyboardEvent<HTMLElement>): void {
  const { currentTarget, key, target } = event
  // A box that was opened from here (the mic, a search) has its own place, and isn't in it.
  if (key !== 'Tab' || !(target instanceof HTMLElement) || !currentTarget.contains(target)) return
  if (target.closest('[data-slot$=-actions]')) return
  target.scrollIntoView({ block: 'nearest' })
}
