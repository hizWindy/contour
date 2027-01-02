/**
 * Where the focus is on Call logs' Try again tab (PLAN-V41 T3-1; DESIGN.md "The focus after a row
 * leaves"). Rows leave this list often: Stop trying, or a call just logged. The focus never goes
 * with them to the top of the page, where J and K would start again.
 */

/** The tab's own part of the page. */
const LIST = '[data-slot="try-again"]'

/** The first element on screen for `selector`, never one that is leaving (inert while it fades). */
function live(selector: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(`${LIST} ${selector}`)) {
    if (!element.closest('[inert]')) return element
  }
  return null
}

function rowSelector(key: string): string {
  return `[data-row="${CSS.escape(key)}"]`
}

function focusOn(element: HTMLElement | null): boolean {
  if (!element) return false
  element.focus({ preventScroll: true })
  element.scrollIntoView({ block: 'nearest' })
  return true
}

/** Someone's row on this tab, for an Undo that brings them back (`lib/message-focus.ts`). */
export function tryAgainRow(key: string): string {
  return `${LIST} ${rowSelector(key)}`
}

export function focusRow(key: string): boolean {
  return focusOn(live(rowSelector(key)))
}

/** The row with the active mark: where the focus goes as Log call closes. */
export function focusActiveRow(): boolean {
  return focusOn(live('[data-row][aria-current]'))
}

/** With nobody left on the list: what the tab says instead. */
export function focusEmpty(): boolean {
  return focusOn(live('[data-slot="try-again-empty"]'))
}

/** True when the focus is on a row that is leaving, or was on one that has just gone. */
export function wentWith(key: string): boolean {
  const focused = document.activeElement
  if (focused === null || focused === document.body) return true
  return focused.closest(`[inert], ${rowSelector(key)}`) !== null
}
