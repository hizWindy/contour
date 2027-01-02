import { useCallback, useLayoutEffect, useRef, type RefCallback } from 'react'

/**
 * The focus on the whole booking card. It is taller than its box on most laptops, and the browser
 * would scroll down to it, so the box's own title would open out of view.
 */
export function focusCard(card: HTMLElement | null): void {
  card?.focus({ preventScroll: true })
}

/**
 * For a button that goes once its booking has ended, like a call note's "Book it" or the message's
 * "Try again" (PLAN-V41 T1-2): when it goes while it has the focus, the focus goes to `next`, and
 * not back to the top of the page. `own` gets the element too, for a part that needs it.
 *
 *     const ref = useHandFocus(() => heading.current)
 *     <Button ref={ref}>Book it</Button>
 */
export function useHandFocus<Element extends HTMLElement>(
  next: (gone: Element) => HTMLElement | null | undefined,
  own?: { current: Element | null },
): RefCallback<Element> {
  const newest = useRef({ next, own })
  useLayoutEffect(() => {
    newest.current = { next, own }
  })
  // One function for the part's whole life: React runs its way out only as the element goes, and
  // just before it leaves the page, so it still has the focus then.
  return useCallback((element: Element | null) => {
    if (element === null) return undefined
    const { own: kept } = newest.current
    if (kept) kept.current = element
    return () => {
      if (kept) kept.current = null
      if (element.contains(document.activeElement)) newest.current.next(element)?.focus()
    }
  }, [])
}
