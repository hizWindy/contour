/**
 * The whole seconds left of a real span of time, counted down once a second from when it is first
 * shown, and never below 1: the countdowns' words (`components/countdown.tsx`) and, with reduced
 * motion, the voice bar's pause on Done (PLAN-V33 choice 11). Not the error pages' own
 * `useSecondsLeft`, which counts to a time on the clock (`shell/error-pages/use-seconds-left.ts`).
 */
import { useEffect, useState } from 'react'

export function useCountdownSeconds(ms: number): number {
  const [left, setLeft] = useState(Math.ceil(ms / 1000))
  useEffect(() => {
    if (left <= 1) return undefined
    const timer = window.setTimeout(() => {
      setLeft((now) => now - 1)
    }, 1000)
    return () => {
      window.clearTimeout(timer)
    }
  }, [left])
  return left
}
