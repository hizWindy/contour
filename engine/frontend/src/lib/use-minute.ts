/**
 * The time, a minute at a time, for what changes with the clock: Today's "now" line, and Next up's
 * list on Today and on Home (a meeting joins it two hours before it starts, PLAN-V33 choice 22).
 * Each part that shows the list keeps its own clock, so neither page waits for a reload.
 */
import { useEffect, useState } from 'react'

/** A minute. */
export const MINUTE_MS = 60_000

export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date())
    }, MINUTE_MS)
    return () => {
      window.clearInterval(timer)
    }
  }, [])
  return now
}
