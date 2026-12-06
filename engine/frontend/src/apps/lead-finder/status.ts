/**
 * The Lead Finder's status line in plain data (PLAN-V33 T5-1, choice 33): "**9 leads** worth a
 * look", its card's big number (a Pass or a Director review). The line is `summary.tsx`.
 */
import type { StatusWords } from '@/shell/status-facts'

export const LEADS_WORTH_A_LOOK: StatusWords = { noun: ['lead', 'leads'], tail: 'worth a look' }

/** The good leads: a Pass or a Director review. */
export function goodLeads(results: readonly { value: string; count: number }[]): number {
  return results
    .filter((facet) => facet.value === 'pass' || facet.value === 'director_review')
    .reduce((sum, facet) => sum + facet.count, 0)
}
