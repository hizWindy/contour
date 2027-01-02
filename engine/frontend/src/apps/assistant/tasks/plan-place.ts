/**
 * The plan's place at the top of Tasks while the page loads (PLAN-V41 T3-9), so nothing under Plan
 * my day moves when it comes in.
 *
 * - **The list and the plan come in together.** Once the list is here it waits for the plan, 600 ms
 *   at most. Until then the page shows their grey shapes, and no filters yet.
 * - **After that the list shows, and the plan's place is held:** as tall as the plan was the last
 *   time it came in open, kept in this browser (as Today keeps its tiles, `today/last-shape.ts`),
 *   or its one line when it comes in folded (`plan-seen.ts`).
 * - **A late plan never pushes what is being read.** One that doesn't fit its place comes in folded
 *   to its one line, and a press opens it: a longer day than last time, or a first visit here,
 *   when only the one line is held. A shorter one leaves the rest of its place empty, until the
 *   person folds or opens it.
 * - **No plan today, no place:** the page says so with `coming`.
 *
 * What is kept is one height, for the last person here, with their account's id, and for a phone or
 * a laptop: never a task, a company or a name.
 */
import { useCallback, useState } from 'react'
import { useAfterActive } from '@/lib/use-after'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'

const KEY = 'assistant.day-plan-height'

/** The longest the list waits for the plan, from the moment the list itself is here. */
export const PLAN_WAIT_MS = 600

/** The tallest a plan is ever kept at: far beyond a real one, so junk can't make an endless page. */
const MOST_PX = 4000

/** How tall the plan was the last time it came in open, for this person on a screen like this. */
export function lastPlanHeight(who: string | null, phone: boolean): number | null {
  if (who === null) return null
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null')
    if (typeof kept !== 'object' || kept === null) return null
    const { who: whose, phone: small, height } = kept as Record<string, unknown>
    if (whose !== who || small !== phone || typeof height !== 'number') return null
    return height > 0 && height <= MOST_PX ? height : null
  } catch {
    return null // nothing kept, junk, or a browser that blocks storage
  }
}

function keepPlanHeight(who: string, phone: boolean, height: number): void {
  // A page that isn't drawn has no heights: it says nothing about the next visit.
  if (height <= 0) return
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ who, phone, height }))
  } catch {
    // Storage is blocked or full: the next visit holds one line.
  }
}

export interface PlanPlaceOf {
  /** Whose plan it is, by their account's id, or null with sign-in off. */
  who: string | null
  /** They have seen today's plan, so it comes in folded. */
  seen: boolean
  /** The plan is on its way, and today may have one. */
  coming: boolean
  /** The list it sits above is here, or it can't be read. */
  listHere: boolean
}

export interface PlanPlace {
  /** The list waits for the plan: its grey shape shows, even if the list is here. */
  waiting: boolean
  /** The same, as the page opens: nothing under the plan has shown yet, so it can't move either. */
  opening: boolean
  /** The place to hold: a height (px), or 'line' for the plan's one line. */
  size: number | 'line'
  /** The plan came after the list showed: it stays within `size`. */
  late: boolean
  /** It came late and is taller than its place, so it comes in folded. */
  folded: boolean
  /** Whether it fits is known: before that nobody has seen it. */
  measured: boolean
  /**
   * For the plan's box (`ref`): how tall the plan is as it comes in. It runs before the page is
   * painted, so a plan that folds never shows open first.
   */
  measure: (box: HTMLElement | null) => void
}

export function usePlanPlace({ who, seen, coming, listHere }: PlanPlaceOf): PlanPlace {
  const phone = useMediaQuery(PHONE)
  // As the page opened: what this visit keeps is for the next one.
  const [last] = useState(() => (seen ? null : lastPlanHeight(who, phone)))

  // One wait a visit: once the list has shown, it never goes back to its grey shape.
  const over = useAfterActive(coming && listHere, PLAN_WAIT_MS)
  const [wait, setWait] = useState<'on' | 'together' | 'late'>('on')
  if (wait === 'on' && over) setWait('late')
  else if (wait === 'on' && listHere && !coming) setWait('together')
  const waiting = wait === 'on' && coming

  const [opening, setOpening] = useState(true)
  if (opening && !waiting) setOpening(false)

  const [height, setHeight] = useState<number | null>(null)
  const late = wait === 'late'
  const fits = last !== null && (height ?? 0) <= last + 1
  const folded = late && !seen && !fits
  const measure = useCallback(
    (box: HTMLElement | null) => {
      const plan = box?.querySelector('[data-slot="day-plan"]')
      if (!plan || height !== null) return
      const now = plan.getBoundingClientRect().height
      setHeight(now)
      if (who !== null && !seen && !folded) keepPlanHeight(who, phone, now)
    },
    [height, who, phone, seen, folded],
  )

  return {
    waiting,
    opening,
    size: last ?? 'line',
    late,
    folded,
    measured: height !== null,
    measure,
  }
}
