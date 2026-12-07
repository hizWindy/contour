/**
 * Ops' status line in plain data (PLAN-V35 T4-4; the line's rules are PLAN-V33 choice 33). The
 * line itself is `summary.tsx`.
 */
import type { StatusWords } from '@/shell/status-facts'

export const JOBS_LATE: StatusWords = { noun: ['job', 'jobs'], tail: ['is late', 'are late'] }
export const HANDOVERS_DUE: StatusWords = {
  noun: ['handover', 'handovers'],
  tail: ['is due this week', 'are due this week'],
}
export const VARIATIONS_WAITING: StatusWords = {
  noun: ['variation', 'variations'],
  tail: ['is waiting', 'are waiting'],
}
