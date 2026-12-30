/**
 * Where focus goes when the prep panel or the company's dialog closes, so the keyboard carries on
 * from the list (J, K, P and Enter).
 */

/** The attribute on a row's Prep button, so focus can go back to it when the panel closes. */
export const PREP_BUTTON = 'data-prep-for'

/**
 * The attribute on the header's "Prep a call" button: where focus goes when the panel closes and
 * its row's Prep button isn't on the page (PLAN-V36 T4-4). A company's own page marks its "Prep a
 * call" too, in its header and in a phone's bar, for when the button that opened the panel is
 * gone or nothing was pressed, as with `?prep=1` (PLAN-V40 T4-5).
 */
export const PREP_CALL_BUTTON = 'data-prep-call'

/** The header's "Prep a call" button, when it is on the page. */
export function prepCallButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${PREP_CALL_BUTTON}]`)
}

/**
 * True when focus has already moved on to another panel or dialog (the prep panel opening as the
 * company's dialog closes, or the other way round), so closing must not pull it back to the list.
 */
export function focusMovedOn(): boolean {
  const now = document.activeElement
  return now !== null && now !== document.body && now.closest('[role="dialog"]') !== null
}
