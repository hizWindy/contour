/**
 * Where the focus goes when the meeting that had it leaves its list (PLAN-V41 T2-4; DESIGN.md "The
 * focus after a row leaves"): a pre-read that got ready, a follow-up that was sent, a filter that
 * no longer fits. Table's rows and Board's cards leave by themselves, often while a panel is open
 * over them.
 *
 * - **It follows the meeting** to another list on the screen. Else it goes to the next one in its
 *   list, else to the one before, else to the list's heading. Never to the top of the page.
 * - **While a panel is open** the panel keeps the focus, and gives it to that place when it closes.
 *
 * Each row has `data-row-id`, and `data-row-list` when the screen has more than one list.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react'

const ROW = '[data-row-id]'
/** A meeting's one button (`next-step.tsx`). */
const STEP_BUTTON = '[data-slot="next-step"] :is(a, button)'

interface Place {
  id: string
  list: string
}

function placeOf({ dataset }: HTMLElement): Place {
  return { id: dataset.rowId ?? '', list: dataset.rowList ?? '' }
}

/** True for a row that is fading out: it is still on the page, and can't be used. */
function isLeaving(element: HTMLElement): boolean {
  return element.closest('[inert]') !== null
}

/**
 * The places to try, best first: the same meeting wherever it is now, then the ones after it in its
 * list as the list was, then the ones before it, the nearest first.
 */
export function placesAfter(
  had: Place,
  was: readonly Place[],
  now: readonly Place[],
): readonly Place[] {
  const here = (place: Place): boolean =>
    now.some(({ id, list }) => id === place.id && list === place.list)
  const list = was.filter((place) => place.list === had.list)
  const at = list.findIndex(({ id }) => id === had.id)
  return [
    ...now.filter(({ id }) => id === had.id),
    ...list.slice(at + 1).filter(here),
    ...list.slice(0, Math.max(0, at)).reverse().filter(here),
  ]
}

/**
 * `lastRef` is what was focused last on the page (`overlays.tsx` keeps it, and gives the focus back to
 * it). `box` holds the rows. `heading` is where the focus goes when a list has none left.
 */
export function useFocusAfter({
  lastRef,
  box,
  heading,
}: {
  lastRef: RefObject<HTMLElement | null>
  box: RefObject<HTMLElement | null>
  heading: (list: string) => HTMLElement | null
}): void {
  const was = useRef<readonly Place[]>([])
  useLayoutEffect(() => {
    const rows = Array.from(box.current?.querySelectorAll<HTMLElement>(ROW) ?? []).filter(
      (row) => !isLeaving(row),
    )
    const before = was.current
    const now = rows.map(placeOf)
    was.current = now

    const had = lastRef.current
    const row = had?.closest<HTMLElement>(ROW) ?? null
    // Nothing of these lists had it, or what had it is still there.
    if (had === null || row === null || (had.isConnected && !isLeaving(row))) return
    const from = placeOf(row)
    const [to] = placesAfter(from, before, now)
    const target = to ? rows.find((one) => placeOf(one).id === to.id) : undefined
    // From the meeting's own button to its next one, where the meeting went. Else to its link.
    const button =
      to?.id === from.id && had.closest('[data-slot="next-step"]') !== null
        ? target?.querySelector<HTMLElement>(STEP_BUTTON)
        : null
    const place =
      button ?? target?.querySelector<HTMLElement>('a, button') ?? heading(from.list) ?? null
    lastRef.current = place
    const active = document.activeElement
    if (active === null || active === document.body || row.contains(active)) {
      place?.focus({ preventScroll: true })
    }
  })
}
