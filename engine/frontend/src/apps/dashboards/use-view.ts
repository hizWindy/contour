/**
 * What the reports' views share (PLAN-V30 T4-1 to T4-3): the part of a chart that is picked (a
 * step, a bar, a stage, the money won) with the list under it, and the reports' names. What this
 * person may open is a next step's (`useNextStepAccess`, PLAN-V31 T4-2).
 */
import { useRef, useState, type RefObject } from 'react'
import { useDashboards } from '@/api/hooks/dashboards'
import type { DashboardScope } from '@/api/types'
import { useStill } from '@/components/motion/use-still'
import { moduleName } from './params'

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

/** A dashboard's name, as the server lists it ("BD pipeline"), else this website's. */
export function useModuleTitle(scope: DashboardScope): (key: string) => string {
  const list = useDashboards(scope).data
  return (key) => list?.modules.find((module) => module.key === key)?.title ?? moduleName(key)
}
