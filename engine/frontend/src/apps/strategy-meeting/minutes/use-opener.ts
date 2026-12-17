/**
 * The focus back where it was when a dialog opened (WCAG 2.4.3). Radix gives it to the dialog's
 * own trigger, and Minutes' dialogs open from the page's buttons, with no trigger of their own:
 * without this, the focus fell to the top of the page. When that button is gone (the invite to
 * upload a transcript, once AI has read one), it goes to `fallback`.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react'

/** Returns the dialog's `onCloseAutoFocus`. */
export function useOpener(
  open: boolean,
  fallback?: RefObject<HTMLElement | null>,
): (event: Event) => void {
  const opener = useRef<HTMLElement | null>(null)
  // Before Radix moves the focus into the dialog, which it does in an effect, after this one.
  useLayoutEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement
    }
  }, [open])
  return (event) => {
    const back = opener.current?.isConnected ? opener.current : (fallback?.current ?? null)
    if (!back) return
    event.preventDefault()
    back.focus()
  }
}
