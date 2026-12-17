/**
 * A phone's drafts, one at a time (PLAN-V38 "Screen sizes", the prototype's phone): "Draft 1 of 2",
 * each with its own save in the bar at the bottom. A saved draft leaves, and the next one shows;
 * the count keeps the drafts this visit started with, so the second one says "Draft 2 of 2".
 * Previous and Next step between the drafts still waiting, so one can wait for later.
 */
import { useState } from 'react'
import type { StrategyUpdate } from '@/api/hooks/strategy-updates'

export interface PhoneSteps {
  /** The draft on screen, or none once every one is saved. */
  current: StrategyUpdate | null
  /** Its place among this visit's drafts: "Draft 2 of 2". */
  at: number
  of: number
  previous: (() => void) | undefined
  next: (() => void) | undefined
}

export function usePhoneSteps(waiting: readonly StrategyUpdate[]): PhoneSteps {
  // This visit's drafts, in their order: a new one joins at the end.
  const [seen, setSeen] = useState<readonly string[]>(() => waiting.map((card) => card.project_id))
  const added = waiting.filter((card) => !seen.includes(card.project_id))
  if (added.length > 0) setSeen([...seen, ...added.map((card) => card.project_id)])
  const [cursor, setCursor] = useState(0)

  const left = seen
    .map((id) => waiting.find((card) => card.project_id === id))
    .filter((card): card is StrategyUpdate => card !== undefined)
  const place = Math.min(cursor, Math.max(left.length - 1, 0))
  const current = left[place] ?? null
  return {
    current,
    at: current ? seen.indexOf(current.project_id) + 1 : seen.length,
    of: seen.length,
    previous:
      place > 0
        ? () => {
            setCursor(place - 1)
          }
        : undefined,
    next:
      place < left.length - 1
        ? () => {
            setCursor(place + 1)
          }
        : undefined,
  }
}
