/**
 * The quick review (PLAN-V31 T1-3, choice 9): what a deal's page shows at once, before Claude's
 * review comes. It is built only from what the page already has (`DealOut`), so it needs no
 * request and no Claude. It takes the shape of Claude's review where it can:
 *
 * - **This week:** the top flag's action, else the stage's first good next step.
 * - **Next steps:** up to 3 more, the other flags' actions first, then the playbook's.
 * - **What's missing:** the stage's must-haves the deal has empty, like "Amount".
 *
 * The playbook's steps count only for a stage it lists, as the page's "At this stage" says. A step
 * said twice shows once. Claude's review takes its place once it is ready (`review.tsx`).
 */
import type { DealOut } from '@/api/types'
import { firstUpper } from './words'

/** The most next steps a review shows after "This week", as Claude's review does. */
export const QUICK_STEPS_MAX = 3

export interface QuickReview {
  /** What to do this week, or null when the checks and the playbook have nothing. */
  thisWeek: string | null
  /** Up to 3 more steps, most important first. */
  nextSteps: string[]
  /** The empty must-haves, in sentence case: "Amount", "Close date". */
  missing: string[]
}

/** Each step once, in order, without blanks. Case and spaces at the ends don't make a new step. */
function eachOnce(steps: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>()
  const kept: string[] = []
  for (const step of steps) {
    const text = step?.trim() ?? ''
    const key = text.toLowerCase()
    if (text === '' || seen.has(key)) continue
    seen.add(key)
    kept.push(text)
  }
  return kept
}

export function quickReviewOf(deal: DealOut): QuickReview {
  // The checks come most important first, so the flags' actions keep that order. The top flag
  // leads even if the list were ever out of order.
  const flagged = deal.checks.filter((check) => check.state === 'flag').map((check) => check.action)
  const playbook = deal.stage_listed ? deal.next_steps : []
  const steps = eachOnce([deal.deal.top_flag?.action, ...flagged, ...playbook])
  return {
    thisWeek: steps[0] ?? null,
    nextSteps: steps.slice(1, 1 + QUICK_STEPS_MAX),
    missing: eachOnce(deal.missing.map((field) => firstUpper(field.label))),
  }
}

/** True when the quick review has nothing to say: no flags, no steps and nothing missing. */
export function isEmpty(quick: QuickReview): boolean {
  return quick.thisWeek === null && quick.nextSteps.length === 0 && quick.missing.length === 0
}
