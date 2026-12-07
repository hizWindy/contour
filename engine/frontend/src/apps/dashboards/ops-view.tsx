/**
 * The Ops report (PLAN-V35 T4-4): "Are our jobs on time and on budget, and what needs us this
 * week?" It counts the whole team's jobs only (no Just me: a job has a project manager, not a
 * HubSpot owner). Built, waiting for a look (TBC).
 *
 * 1. **The question** and today's answer, with how it was counted (a job with no budget yet).
 * 2. **Four KPI cards:** jobs on time ("4 of 6": the number and its target), jobs over budget,
 *    variations waiting (the money; how many is in its note) and this month's handovers ("1 of 5",
 *    with "5 this month: 1 done, 4 due" as its target's line). A card's name opens the Jobs list
 *    with that card's filter.
 * 3. **Two charts:** the open jobs by stage, in the order a job goes through them (a bar opens
 *    that stage's jobs), and each job's budget spent against its work done (`ProgressRows`; a row
 *    opens its job).
 * 4. **Do next:** handovers due this week, late jobs and variations that have waited, each named
 *    by its client with the project manager beside it. A name opens its job.
 *
 * **Every way into Ops needs the Ops tick** (`ops.jobs`), and the server sees to it: someone
 * with this report and no Ops is sent the same numbers with no address on a card, a bar, a job or
 * a row, and no "Click a bar ..." sentence. So this page cuts nothing: what has no address is
 * plain words. Only the line under Do next is the page's own, by the same tick.
 *
 * It has no quick actions and no row buttons: a job is changed in Ops, on its own panel. On a
 * laptop's screen it fits one screen, as BD and Sales do (`report-layout.tsx`).
 */
import { useRef } from 'react'
import type { DashboardBars, DashboardChart, DashboardProgress } from '@/api/types'
import { useCan } from '@/auth/can'
import { BarRows, ProgressRows } from '@/components/dashboards'
import { useNextStepAccess } from '@/components/next-step/access'
import { doNextGroups } from './actions'
import { answerOf, linkBarsOf, linkedKpisOf, progressOf } from './map'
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

export function OpsView({ dashboard, scope }: ViewProps) {
  const access = useNextStepAccess()
  // The Ops tick opens every link here, and the server sends them only with it. The page's own
  // line under Do next goes by the same tick.
  const linked = useCan('ops.jobs')
  const list = useRef<HTMLDivElement>(null)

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
              howToRead={chart.how_to_read}
              rows={linkBarsOf(chart)}
              compact={compact}
            />
          ),
        },
      ]
    }
    if (isProgress(chart)) {
      const howToRead = chart.how_to_read
      return [
        {
          key: chart.key,
          title: chart.title,
          draw: (compact) => (
            <ProgressRows
              title={chart.title}
              howToRead={chart.more > 0 ? `${howToRead} ${moreJobs(chart.more)}` : howToRead}
              rows={progressOf(chart)}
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
      kpis={linkedKpisOf(dashboard.kpis)}
      charts={charts}
      list={{
        groups: doNextGroups(dashboard.do_next, access, scope),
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
