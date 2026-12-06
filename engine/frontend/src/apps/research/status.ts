/**
 * Research's status line in plain data (PLAN-V33 T5-1, choice 33): "**1 report** being written",
 * then "**2 reports** ready this week" (done in the last 7 days). The line is `summary.tsx`.
 */
import type { ReportRow } from '@/api/types'
import type { StatusWords } from '@/shell/status-facts'

export const REPORTS_BEING_WRITTEN: StatusWords = {
  noun: ['report', 'reports'],
  tail: 'being written',
}
export const REPORTS_READY_THIS_WEEK: StatusWords = {
  noun: ['report', 'reports'],
  tail: 'ready this week',
}

/** "This week": the last 7 days, to the minute. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export function beingWritten(rows: readonly ReportRow[]): number {
  return rows.filter((row) => row.status === 'running').length
}

/** Done in the 7 days before `now`. A finish that can't be read doesn't count. */
export function readyThisWeek(rows: readonly ReportRow[], now: Date): number {
  return rows.filter((row) => {
    if (row.status !== 'done' || !row.finished_at) return false
    const finished = Date.parse(row.finished_at)
    return !Number.isNaN(finished) && now.getTime() - finished <= WEEK_MS
  }).length
}
