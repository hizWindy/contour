/**
 * Why a read has no answer, until it has one (PLAN-V41 T2-11). TanStack Query takes the error away
 * as soon as the read is asked for again, so its message went with the "Try again" that was just
 * pressed, and the focus with it. Here it stays while the read is asked for again, whoever asks.
 */
import { useState } from 'react'

interface Read {
  error: unknown
  isError: boolean
  /** When it failed last. It stays while the read is asked for again. */
  errorUpdatedAt: number
}

/** `answered`: what it read is here, so no failure of before counts. Null: nothing went wrong. */
export function useFailure(
  { error, isError, errorUpdatedAt: at }: Read,
  answered: boolean,
): { error: unknown } | null {
  const [last, setLast] = useState<{ error: unknown; at: number } | null>(null)
  if (isError && at !== last?.at) setLast({ error, at })
  if (answered) return null
  if (isError) return { error }
  // The same failure: other days have one of their own, or none.
  return last?.at === at ? last : null
}
