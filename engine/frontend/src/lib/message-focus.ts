/**
 * The focus and a message at the bottom of the page (a Sonner toast), when a press in the message
 * moves the focus somewhere (PLAN-V41 T3-9).
 *
 * Sonner remembers what had the focus before its message got it, and gives it back as soon as the
 * focus leaves the message. So a card or a panel that opens from a message, and takes the focus as it
 * opens, lost it again to whatever was behind it. And when a press brings a second message ("Undone.
 * Jo Sample is back on the list."), the button goes with the focus, and Sonner gives nothing back
 * until the second one has gone: meanwhile the focus is at the top of the page.
 *
 * - **A press that opens something** calls `leaveMessage()` first.
 * - **An Undo that brings a row back** calls `focusUndone()` once it is undone on screen.
 */
const MESSAGES = '[data-sonner-toaster]'

/** How long an Undo waits for its row: a call's is back once the server has read its list again. */
const COMES_BACK_MS = 3_000

/**
 * Call it first in what a message's button does: the message gives the focus back now, and has no
 * say in where it goes next.
 */
export function leaveMessage(): void {
  const on = document.activeElement
  if (on instanceof HTMLElement && on.closest(MESSAGES)) on.blur()
}

/** The focus is nowhere: at the top of the page, or on something that is leaving (inert). */
function nowhere(element: Element | null): boolean {
  return !element?.isConnected || element === document.body || element.closest('[inert]') !== null
}

/**
 * For the Undo in a message: the focus goes to what it brought back (`selector`), as soon as that is
 * drawn. Until then, and when it doesn't come back (another page is open by now) or goes again (the
 * server said no), the focus is where it was before the message.
 *
 * - **A person who moves on keeps their place.** So does an open panel, with the row behind it.
 * - **It stays with the row for 3 seconds,** as a row is drawn again when its list moves it.
 */
export function focusUndone(selector: string): void {
  leaveMessage()
  const before = document.activeElement
  const panel = before?.closest('[role="dialog"]')
  // What has the focus by our doing. Anything else that has it, the person went to.
  let ours = before
  const look = (): void => {
    const on = document.activeElement
    if (on !== ours && !(nowhere(on) && nowhere(ours))) {
      drawn.disconnect()
      return
    }
    const back = [...document.querySelectorAll(selector), before].find((one) => !nowhere(one))
    if (!(back instanceof HTMLElement) || back === on || (panel && !panel.contains(back))) return
    back.focus({ preventScroll: true })
    back.scrollIntoView({ block: 'nearest' })
    ours = back
  }
  const drawn = new MutationObserver(look)
  drawn.observe(document.body, { childList: true, subtree: true })
  // It may be there already, as a planned task is: looked for once the change is drawn.
  setTimeout(look)
  setTimeout(() => {
    drawn.disconnect()
  }, COMES_BACK_MS)
}
