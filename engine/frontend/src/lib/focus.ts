/**
 * Puts the focus on an element if it is still on the page and not greyed out, and says whether it
 * took it. For a dialog opened with no trigger of its own: as it closes, it hands the focus back to
 * what opened it (WCAG 2.4.3), or the page tries the next place when this says false.
 */
export function focusIfThere(element: HTMLElement | null | undefined): boolean {
  if (!element?.isConnected) return false
  if (element instanceof HTMLButtonElement && element.disabled) return false
  element.focus()
  return document.activeElement === element
}
