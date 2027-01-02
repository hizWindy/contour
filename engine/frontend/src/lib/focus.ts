import { useEffectEvent, useLayoutEffect, type RefObject } from 'react'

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

/**
 * For a part that may go while the focus is in it, like the last promise's list: as it goes,
 * `next` puts the focus somewhere near, so it never falls to the top of the page (DESIGN.md "The
 * focus after a row leaves"). Call it in the component that goes, with the ref of its own element.
 * React runs this before the element leaves the page, so the focus is still in it here.
 */
export function useHandOnFocus(
  part: RefObject<HTMLElement | null>,
  next: (from: HTMLElement) => void,
): void {
  const handOn = useEffectEvent(next)
  useLayoutEffect(() => {
    const element = part.current
    return () => {
      if (element?.contains(document.activeElement)) handOn(element)
    }
  }, [part])
}
