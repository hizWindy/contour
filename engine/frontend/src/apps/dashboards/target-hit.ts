/**
 * "Target hit", once (PLAN-V31 choice 31, T4-4; TBC with Levi): the first time a count or money
 * reaches its period's target, its card says "Target hit" with the On track mark, with no
 * animation. After that it says nothing more about it, on this browser, until a new period:
 *
 * - **a quarter's number** ("This quarter") says it again in the next quarter, once reached;
 * - **a rolling one** ("Last 30 days", "Last 7 days") says it again once it has dropped under its
 *   target and reached it again: a new small win, not the same one each morning.
 *
 * The server says when a target is reached (`target_hit`); this file says whether it is the first
 * time. Kept in the browser (`reporting.targetsHit`), for each whose numbers and each number, so
 * the Overview and the number's own report share it. A view works it out once, when it opens: a
 * refetch keeps what it says, and the next visit says no more. A browser that keeps nothing says it
 * on each visit.
 */
import { useEffect, useState } from 'react'
import type { DashboardKpi, DashboardOut, DashboardScope } from '@/api/types'
import type { Kpi } from '@/components/dashboards'
import { melbourneDate } from '@/lib/format'

export const TARGETS_HIT_KEY = 'reporting.targetsHit'

/** Each number already said, by whose and its key ("team:won_quarter"), with its period. */
export type SaidHits = Readonly<Record<string, string>>

/** The period a hit belongs to: "2026 Q4" for a quarter's number, else its words. */
export function periodOf(kpi: Pick<DashboardKpi, 'period'>, countedAt: string): string {
  const words = kpi.period?.trim() ?? ''
  if (words.toLowerCase() !== 'this quarter') return words
  // The quarter of the day the numbers were counted, on Melbourne's calendar, as the server's.
  const [year = '', month = '1'] = melbourneDate(countedAt).split('-')
  return `${year} Q${Math.ceil(Number(month) / 3).toString()}`
}

/**
 * Which numbers say "Target hit" this time (`first`, by key), and what to keep after it (`said`).
 * A number not hit now is let go from what was kept: its next hit is a new one.
 */
export function firstHits(
  kpis: readonly Pick<DashboardKpi, 'key' | 'period' | 'target_hit'>[],
  scope: DashboardScope,
  countedAt: string,
  said: SaidHits,
): { first: ReadonlySet<string>; said: SaidHits } {
  const first = new Set<string>()
  const kept: Record<string, string> = { ...said }
  for (const kpi of kpis) {
    const key = `${scope}:${kpi.key}`
    if (kpi.target_hit !== true) {
      delete kept[key]
      continue
    }
    const period = periodOf(kpi, countedAt)
    if (kept[key] !== period) first.add(kpi.key)
    kept[key] = period
  }
  return { first, said: kept }
}

function readSaid(): SaidHits {
  try {
    const raw = window.localStorage.getItem(TARGETS_HIT_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => {
        return typeof entry[1] === 'string'
      }),
    )
  } catch {
    return {}
  }
}

function keepSaid(said: SaidHits): void {
  try {
    window.localStorage.setItem(TARGETS_HIT_KEY, JSON.stringify(said))
  } catch {
    // A browser that blocks storage says "Target hit" on each visit.
  }
}

/**
 * The cards, each saying "Target hit" only the first time (see the top of this file). For a view
 * that opens with its report: a new scope opens a new view.
 */
export function useTargetHitOnce(
  dashboard: Pick<DashboardOut, 'kpis' | 'counted_at'>,
  scope: DashboardScope,
): (cards: readonly Kpi[]) => Kpi[] {
  const [hits] = useState(() => firstHits(dashboard.kpis, scope, dashboard.counted_at, readSaid()))
  useEffect(() => {
    keepSaid(hits.said)
  }, [hits])
  return (cards) =>
    cards.map((card) =>
      card.targetHit && !hits.first.has(card.key) ? { ...card, targetHit: false } : card,
    )
}
