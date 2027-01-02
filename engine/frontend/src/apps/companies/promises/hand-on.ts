import { useEffectEvent, useLayoutEffect, type RefObject } from 'react'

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
