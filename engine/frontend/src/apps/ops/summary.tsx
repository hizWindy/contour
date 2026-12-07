/**
 * Ops' status line on Home (PLAN-V35 T4-4, the plan's "Home gets cards for Ops"; the line's rules
 * are PLAN-V33 choice 33): the first of these above 0, the most pressing first.
 *
 *   "**2 jobs** are late" · "**3 handovers** are due this week" · "**4 variations** are waiting"
 *
 * One free read of our own tables, the same one the Jobs page's "This week" box uses, so opening
 * the page after Home asks nothing twice. Loaded late (`lateSummary`), only with the Ops tick.
 */
import { useThisWeek } from '@/api/hooks/ops'
import { useCan } from '@/auth/can'
import { countOf } from '@/shell/status-facts'
import { StatusLine } from '@/shell/status-line'
import { HANDOVERS_DUE, JOBS_LATE, VARIATIONS_WAITING } from './status'

function ThisWeekLine() {
  const week = useThisWeek()
  return (
    <StatusLine
      facts={[
        { count: countOf(week, (data) => data.late_total), ...JOBS_LATE },
        { count: countOf(week, (data) => data.handovers_total), ...HANDOVERS_DUE },
        { count: countOf(week, (data) => data.variations_total), ...VARIATIONS_WAITING },
      ]}
    />
  )
}

export default function OpsSummary() {
  return useCan('ops.jobs') ? <ThisWeekLine /> : null
}
