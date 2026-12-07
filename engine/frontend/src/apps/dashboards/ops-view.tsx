/**
 * The Ops report (PLAN-V35 T4-4): "Are our jobs on time and on budget, and what needs us this
 * week?" It counts the whole team's jobs only (no Just me: a job has a project manager, not a
 * HubSpot owner). Built, waiting for a look (TBC).
 *
 * 1. **The question** and today's answer, with how it was counted (a job with no budget yet).
 * 2. **Four KPI cards:** jobs on time ("4 of 6"), jobs over budget, variations waiting (the money,
 *    "in 4 variations") and this month's handovers ("1 done, 4 due"). A card's name opens the Jobs
 *    list with that card's filter.
 * 3. **Two charts:** the open jobs by stage, in the order a job goes through them (a bar opens
 *    that stage's jobs), and each job's budget spent against its work done (`ProgressRows`; a row
 *    opens its job).
 * 4. **Do next:** handovers due this week, late jobs and variations that have waited, each named
 *    by its client with the project manager beside it. A name opens its job.
 *
 * **Every way into Ops needs the Ops tick** (`ops.jobs`). Someone with this report and no Ops
 * sees the same numbers with no links: the cards' names, the bars and the rows are plain words,
 * and the server's "Click a bar ..." sentence is left out.
 *
 * It has no quick actions and no row buttons: a job is changed in Ops, on its own panel. On a
 * laptop's screen it fits one screen, as BD and Sales do (`report-layout.tsx`).
 */
import { useRef } from 'react'
import type { DashboardBars, DashboardChart, DashboardProgress, DashboardRow } from '@/api/types'
import { useCan } from '@/auth/can'
import { BarRows, ProgressRows } from '@/components/dashboards'
import { useNextStepAccess } from '@/components/next-step/access'
import { doNextGroups } from './actions'
import { answerOf, howToReadOf, linkBarsOf, linkedKpisOf, progressOf } from './map'
import { ReportLayout, type ReportChart } from './report-layout'
import type { ViewProps } from './standard-view'
import {
  countedWords,
  JOBS_ARE_IN_OPS,
  JOBS_OPEN_IN_OPS,
  moreJobs,
  NO_JOBS_NEED_YOU,
} from './words'

function isBars(chart: DashboardChart): chart is DashboardBars {
  return chart.kind === 'bars'
}

function isProgress(chart: DashboardChart): chart is DashboardProgress {
  return chart.kind === 'progress'
}

/** A row whose name goes nowhere in Ops: for someone without the Ops tick. */
function unlinked(row: DashboardRow): DashboardRow {
  return { ...row, company: { ...row.company, hubspot_id: '', link: null } }
}

export function OpsView({ dashboard, scope }: ViewProps) {
  const access = useNextStepAccess()
  // The Ops tick opens every link here: the Jobs list and a job's panel.
  const linked = useCan('ops.jobs')
  const list = useRef<HTMLDivElement>(null)
  const rows = linked ? dashboard.do_next : dashboard.do_next.map(unlinked)

  // The charts in the server's order. A kind this website doesn't know yet is left out.
  const charts = dashboard.charts.flatMap<ReportChart>((chart) => {
    if (isBars(chart)) {
      return [
        {
          key: chart.key,
          title: chart.title,
          draw: (compact) => (
            <BarRows
              title={chart.title}
              howToRead={howToReadOf(chart.how_to_read, linked)}
              rows={linkBarsOf(chart, linked)}
              compact={compact}
            />
          ),
        },
      ]
    }
    if (isProgress(chart)) {
      const howToRead = howToReadOf(chart.how_to_read, linked)
      return [
        {
          key: chart.key,
          title: chart.title,
          draw: (compact) => (
            <ProgressRows
              title={chart.title}
              howToRead={chart.more > 0 ? `${howToRead} ${moreJobs(chart.more)}` : howToRead}
              rows={progressOf(chart, linked)}
              compact={compact}
            />
          ),
        },
      ]
    }
    return []
  })

  return (
    <ReportLayout
      question={{
        question: dashboard.question,
        answer: answerOf(dashboard.answer),
        asOf: countedWords(dashboard.counted_at),
        notes: dashboard.notices,
      }}
      quick={null}
      kpis={linkedKpisOf(dashboard.kpis, linked)}
      charts={charts}
      list={{
        groups: doNextGroups(rows, access, scope),
        main: null,
        emptyText: NO_JOBS_NEED_YOU,
        hint: linked ? JOBS_OPEN_IN_OPS : JOBS_ARE_IN_OPS,
        said: '',
        // The rows have no buttons: a job is changed in Ops.
        onAction: () => undefined,
      }}
      listBox={list}
    />
  )
}
