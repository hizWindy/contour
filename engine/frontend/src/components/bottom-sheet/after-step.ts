/**
 * For a page that keeps what is open in its address (`?claim=`, `?project=`). On a phone a sheet is a
 * step in the browser's history (`back-step.ts`), and the address may change only once that step is
 * gone. Changed sooner, the change lands on the step and leaves the entry under it as it was, so
 * Back would open the sheet again, or an empty one (PLAN-V41 T1-6).
 *
 * `components/panel-frame` closes this way. Calendar's panels have a step of their own under the
 * sheet's, so they close in theirs (`apps/calendar/open-steps.ts`, T2-11).
 */
import { useCallback, useEffect, useRef } from 'react'
import { onSheetStep } from './back-step'

/** The longest it waits for the step to go. */
const STEP_WAIT_MS = 500

/**
 * Gives `close()`: it runs the newest `onClose` once no sheet's step is on top, which is now on a
 * laptop and after Back. True: it waits for the step, so the sheet has to be shut, and to stay shut
 * until the page has changed the address. Two closes are one, and nothing runs once the page left.
 */
export function useAfterStep(onClose: () => void): () => boolean {
  const newest = useRef(onClose)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => {
    newest.current = onClose
  })
  useEffect(
    () => () => {
      stop.current?.()
    },
    [],
  )
  return useCallback(() => {
    if (!onSheetStep()) {
      newest.current()
      return false
    }
    if (stop.current) return true
    const end = (): void => {
      window.removeEventListener('popstate', done)
      window.clearTimeout(timer)
      stop.current = null
    }
    const done = (): void => {
      end()
      newest.current()
    }
    const timer = window.setTimeout(done, STEP_WAIT_MS)
    window.addEventListener('popstate', done)
    stop.current = end
    return true
  }, [])
}
