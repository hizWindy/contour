/**
 * What the dashboards' views share (PLAN-V30 T4-2): what this person may open, and the part of a
 * chart that is picked (a stage, the money won) with the list under it.
 */
import { useRef, useState, type RefObject } from 'react'
import { useMe } from '@/api/hooks/auth'
import { canUse } from '@/auth/can'
import { hubSpotUserOf } from '@/auth/hubspot-user'
import { useStill } from '@/components/motion/use-still'
import type { RowAccess } from './actions'

/** What this person may open, beyond the buttons the server already chose for them. */
export function useRowAccess(): RowAccess {
  const me = useMe().data
  return {
    companies: canUse(me, 'companies.companies'),
    deals: canUse(me, 'companies.deals'),
    hubspot: hubSpotUserOf(me) !== 'none',
  }
}

export interface ChartPick<T> {
  picked: T | null
  /** Picks a part of a chart, or lets it go (null). */
  pick: (next: T | null) => void
  /** The list under the charts, which shows what is picked. */
  list: RefObject<HTMLDivElement | null>
}

/**
 * A chart's picked part. When a pick changes the list and none of the list is on the screen, the
 * list comes into view (only then, so the chart stays put while it can be seen).
 */
export function usePick<T>(): ChartPick<T> {
  const still = useStill()
  const list = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<T | null>(null)
  const pick = (next: T | null): void => {
    setPicked(next)
    if (next === null) return
    requestAnimationFrame(() => {
      const box = list.current
      if (!box || box.getBoundingClientRect().top < window.innerHeight) return
      box.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
    })
  }
  return { picked, pick, list }
}
