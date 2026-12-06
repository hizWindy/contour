/**
 * Deals' status line in plain data (PLAN-V33 T5-1, choice 33): "**2 deals** need a next step", my
 * open deals flagged `no_next_step`, from the list's `total`. The line is `summary.tsx`.
 */
import type { DealListQuery } from '@/api/hooks/deals'
import type { StatusWords } from '@/shell/status-facts'

export const DEALS_NEED_A_NEXT_STEP: StatusWords = {
  noun: ['deal', 'deals'],
  tail: ['needs a next step', 'need a next step'],
}

/** My open deals with no next step: one row is enough, as the list counts them all in `total`. */
export const NO_NEXT_STEP: DealListQuery = { owner: 'me', flag: 'no_next_step', limit: 1 }
