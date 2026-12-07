/**
 * Where the focus goes after a notice's Undo on the Card coding page (PLAN-V35 T3-6).
 *
 * Undo goes with its notice, so the focus would fall to the top of the page. And the notices'
 * library (Sonner 2.0.8) remembers what had the focus before the keyboard went into a notice, and
 * gives the focus back to it when the focus leaves the notices, or later, when the last notice
 * goes: seconds after the person has moved on. So, as Undo is pressed and while it still has the
 * focus:
 *
 * 1. the focus leaves the notice (`blur`): the library gives it back to that older place now, and
 *    forgets it, so nothing moves later;
 * 2. the focus goes to the place the change is about: the first of `targets` that can take it;
 * 3. and it is kept there while the change is drawn (`keepFocus`), in case that place is drawn
 *    again.
 *
 * Tab still goes round between a notice and the control before it while a notice is on screen:
 * that is the library's own doing, on every page, and is not changed here.
 */
import {
  focusFirst,
  keepFocus,
  type FocusTargets,
} from '@/apps/lead-finder/reset-delete/focus'

/** Call from a notice's Undo, with the places the focus can go, best first. */
export function focusAfterNoticeUndo(
  targets: FocusTargets,
  change: Promise<unknown> = Promise.resolve(),
): void {
  const active = document.activeElement
  if (active instanceof HTMLElement && active.closest('[data-sonner-toaster]')) active.blur()
  focusFirst(targets())
  keepFocus(targets, change)
}
