/**
 * The focus and a message at the bottom of the page (a Sonner toast), when a press in the message
 * moves the focus somewhere (PLAN-V41 T3-9).
 *
 * Sonner remembers what had the focus before its message got it, and gives it back as soon as the
 * focus leaves the message. So a card or a panel that opens from a message, and takes the focus as it
 * opens, lost it again to whatever was behind it.
 */
const MESSAGES = '[data-sonner-toaster]'

/**
 * Call it first in what a message's button does: the message gives the focus back now, and has no
 * say in where it goes next.
 */
export function leaveMessage(): void {
  const on = document.activeElement
  if (on instanceof HTMLElement && on.closest(MESSAGES)) on.blur()
}
