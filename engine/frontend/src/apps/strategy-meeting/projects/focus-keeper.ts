/**
 * Where the keyboard's focus goes on Key projects when what has it goes (PLAN-V38's review, WCAG
 * 2.4.3). "Take it off the list" takes its project's row away once the list comes again, and the
 * first visit's "Set up Key projects" goes once the list has projects. A panel or a pop-up can't
 * give the focus back to a button that is gone: it would drop to the top of the page, and a
 * keyboard or screen reader user would start again from the menu.
 *
 * `hold` is called as the change starts, with where the focus may go, best first. A closing panel
 * or pop-up asks `place` for the first of those still there. And each time the list comes again
 * (`settle`), a focus that went with what was taken away is put there, for `WATCH_MS`.
 */

/** How long after a change the focus is watched, while the list comes again. */
export const WATCH_MS = 10_000

type Places = () => readonly (HTMLElement | null | undefined)[]

/** The change held: a project taken off, or a pop-up closing (Set up, once its deals are in). */
export type HeldFor = 'take-off' | 'pop-up'

/** Nothing the person can use has the focus. */
function lost(): boolean {
  const active = document.activeElement
  return active === null || active === document.body || !active.isConnected
}

function usable(element: HTMLElement | null | undefined): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    element.isConnected &&
    !element.matches(':disabled') &&
    element.closest('[inert]') === null
  )
}

/** The first of these that is there and can take the focus. */
export function firstUsable(
  places: readonly (HTMLElement | null | undefined)[],
): HTMLElement | null {
  return places.find(usable) ?? null
}

/**
 * Around a project's row, best first: the next row's company, the one before's, then its
 * section's heading. Read as it is taken off: its neighbours stay when the list comes again.
 */
export function placesAround(projectId: string): HTMLElement[] {
  const row = document.querySelector(`[data-row-id="${CSS.escape(projectId)}"]`)
  if (!row) return []
  const company = (one: Element | null) => one?.querySelector<HTMLElement>('button') ?? null
  const heading =
    row
      .closest('[data-slot="project-section"]')
      ?.querySelector<HTMLElement>('button[aria-expanded]') ?? null
  return [company(row.nextElementSibling), company(row.previousElementSibling), heading].filter(
    (one): one is HTMLElement => one !== null,
  )
}

/** The list's own place: the group tab that is open. */
export function listPlace(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[data-slot="key-project-list"] [role="tab"][aria-selected="true"]',
  )
}

export interface FocusKeeper {
  /** As a change starts: where the focus may go if what has it goes, best first. */
  hold: (heldFor: HeldFor, places: Places) => void
  /** The first of those still there, while a change (this one, if named) is held; else null. */
  place: (heldFor?: HeldFor) => HTMLElement | null
  /** The list came again: a focus lost with what it took away goes to `place`. */
  settle: () => void
}

/** One keeper for the page's life (`useState(makeFocusKeeper)`). */
export function makeFocusKeeper(): FocusKeeper {
  let held: { heldFor: HeldFor; places: Places; until: number } | null = null
  const place = (heldFor?: HeldFor): HTMLElement | null => {
    if (held && Date.now() > held.until) held = null
    if (!held || (heldFor && held.heldFor !== heldFor)) return null
    return firstUsable(held.places())
  }
  return {
    hold: (heldFor, places) => {
      held = { heldFor, places, until: Date.now() + WATCH_MS }
    },
    place,
    settle: () => {
      if (lost()) place()?.focus()
    },
  }
}
