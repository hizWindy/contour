/**
 * Research's status line (PLAN-V33 T5-1, choice 33): "**1 report** being written", then "**2
 * reports** ready this week" (done in the last 7 days), from the newest 25 that its Home card
 * already reads. Loaded late (`lateSummary`), so the first visit stays as it was.
 */
import { useReports } from '@/api/hooks/research'
import { useCan } from '@/auth/can'
import { countOf } from '@/shell/status-facts'
import { StatusLine } from '@/shell/status-line'
import { HOME_REPORTS } from './params'
import {
  beingWritten,
  readyThisWeek,
  REPORTS_BEING_WRITTEN,
  REPORTS_READY_THIS_WEEK,
} from './status'

function Reports() {
  const reports = useReports(HOME_REPORTS)
  const now = new Date()
  return (
    <StatusLine
      facts={[
        { count: countOf(reports, (page) => beingWritten(page.items)), ...REPORTS_BEING_WRITTEN },
        {
          count: countOf(reports, (page) => readyThisWeek(page.items, now)),
          ...REPORTS_READY_THIS_WEEK,
        },
      ]}
    />
  )
}

/** Only with the Research tick, as the project itself. */
export default function ResearchSummary() {
  return useCan('companies.research') ? <Reports /> : null
}
