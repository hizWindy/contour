/**
 * A Restore button that sends its change once at a time (the PLAN-V34 T1-6 check: a double click
 * sent two, and the second said "0 runs restored."). It is busy from the click until the answer:
 * the busy state is set in the click itself, so the button is disabled before a second click can
 * land, and a second call while one is going does nothing.
 */
import { useRef, useState } from 'react'

export function useOnce() {
  const [busy, setBusy] = useState(false)
  const going = useRef(false)
  return {
    busy,
    /** Sends `change` unless one is going. */
    run: (change: () => Promise<unknown>): void => {
      if (going.current) return
      going.current = true
      setBusy(true)
      const done = (): void => {
        going.current = false
        setBusy(false)
      }
      void change().then(done, done)
    },
  }
}
