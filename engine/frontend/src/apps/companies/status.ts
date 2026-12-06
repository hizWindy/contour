/**
 * Companies' status line in plain data (PLAN-V33 T5-1, choice 33): "**12 accounts** worth a call
 * this month", then "**3 calls** prepped today". The line is `summary.tsx`.
 */
import type { StatusWords } from '@/shell/status-facts'

export const ACCOUNTS_WORTH_A_CALL: StatusWords = {
  noun: ['account', 'accounts'],
  tail: 'worth a call this month',
}
export const CALLS_PREPPED_TODAY: StatusWords = { noun: ['call', 'calls'], tail: 'prepped today' }
