/**
 * How Admin's Health tab shows each state, and the order of its rows (PLAN-V13 T1-6). Kept apart
 * from the page so the page file exports only the page.
 */
import { CircleAlert, CircleCheck, CircleMinus, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ApiTraffic, HealthState, SystemCheck } from '@/api/types'
import { formatNumber, pluralise } from '@/lib/format'

/**
 * How each state looks: an icon and a word, so colour is never the only signal.
 *
 * `watch` (PLAN-V30 T1-2) is "fine now, but look soon", like Core Signal's month from 80% of its
 * budget. It is amber: Ochre, the colour DESIGN.md gives to "cost close to its cap", in the badge
 * Director review uses, with a circle icon apart from a problem's triangle. Its word is "Look
 * soon", not "Watch": Watch is already a lead's result (Sand, an eye). Both are TBC until
 * Al-khair's look. It is never counted as a problem.
 */
export const STATES: Record<
  HealthState,
  {
    label: string
    icon: LucideIcon
    variant: 'default' | 'outline' | 'destructive' | 'review'
    order: number
  }
> = {
  problem: { label: 'Problem', icon: TriangleAlert, variant: 'destructive', order: 0 },
  watch: { label: 'Look soon', icon: CircleAlert, variant: 'review', order: 1 },
  off: { label: 'Off', icon: CircleMinus, variant: 'outline', order: 2 },
  ok: { label: 'OK', icon: CircleCheck, variant: 'default', order: 3 },
}

/**
 * The Systems card's line after the time: what needs you, then what to look at soon. A system to
 * watch is never one that needs you. "1 system needs you. 1 system to look at soon."
 */
export function systemsSummary(checks: readonly SystemCheck[]): string {
  const problems = checks.filter((check) => check.state === 'problem').length
  const watches = checks.filter((check) => check.state === 'watch').length
  const needs =
    problems === 0
      ? 'Nothing needs you.'
      : `${pluralise(problems, 'system needs', 'systems need')} you.`
  return watches === 0 ? needs : `${needs} ${pluralise(watches, 'system')} to look at soon.`
}

/** The API table shows this many endpoints until "Show all". */
export const API_ROWS = 8

/** Problems first, then what to watch, then what is off, then what is fine; the backend's own
 * order inside each. */
export function sortChecks(checks: readonly SystemCheck[]): SystemCheck[] {
  return checks
    .map((check, index) => ({ check, index }))
    .sort((a, b) => STATES[a.check.state].order - STATES[b.check.state].order || a.index - b.index)
    .map(({ check }) => check)
}

/**
 * The API card's first line: the requests, how many failed, and how many the backend answered
 * "not ready" (503) on purpose, like the run engine during a deploy. A 503 isn't a failure.
 */
export function apiSummary(api: ApiTraffic): string {
  const parts = [
    pluralise(api.requests, 'request'),
    api.errors === 0 ? 'none failed' : `${formatNumber(api.errors)} failed`,
  ]
  if (api.unavailable > 0) {
    parts.push(`${formatNumber(api.unavailable)} not ready (503)`)
  }
  return `${parts.join(', ')}.`
}
