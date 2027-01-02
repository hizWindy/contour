/**
 * For a card that scrolls under its own row of buttons, like "Book it" (PLAN-V41 T2-11): what gets
 * the focus by keyboard comes into view clear of that row. A browser takes what is under the row
 * for visible, and leaves it there. Both parts go on the card itself.
 */
import type { KeyboardEvent } from 'react'

/** The row is 65 to 129px high. Its own buttons are in view already. */
export const CLEAR_OF_BUTTONS =
  '[&_:is(a,button,input,textarea):not([data-slot$=-actions]_*)]:scroll-mb-36'

/** `onKeyUp`: a browser brings in a text box by its caret alone, without that margin. */
export function showFocused(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Tab' || !(event.target instanceof HTMLElement)) return
  if (event.target.closest('[data-slot$=-actions]')) return
  event.target.scrollIntoView({ block: 'nearest' })
}
