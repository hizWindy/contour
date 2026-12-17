/**
 * The Strategy meeting report (PLAN-V38 T7-1, choice 40): "Are the key projects on track this
 * quarter?" It counts the whole team only (no Just me: the key projects and their meetings are the
 * team's). Built, waiting for a look (TBC).
 *
 * 1. **The question** and today's answer, the server's code's words: no AI when it opens.
 * 2. **Four KPI cards:** this quarter's total (the headline, with its change since the last
 *    meeting), the dates that slipped since then, the actions done on time over the last 4
 *    meetings ("6 of 8": the number and its target) and the updates ready at the last meeting
 *    ("7 of 9"). Before the first meeting ends, the last three say "Not enough meetings yet". A
 *    card's name opens the list behind its number: Key projects (with "Show only these" on, for
 *    the dates that slipped), everyone's Actions, or the team's Status updates.
 * 3. **Two charts:** each section's total, in the list's order (a bar opens Key projects on its
 *    group's tab), and the projects whose date slipped, the most days first (a bar opens the
 *    project).
 * 4. **Do next:** the dates that slipped and the late actions, in turn, each named by its project
 *    with its owner beside it. A name opens the project, or everyone's Actions.
 *
 * **Every way into the tab needs one of its ticks** (`strategy_meeting.join` or `.run`), and the
 * server sees to it: someone with this report and neither tick is sent the same numbers with no
 * address on a card, a bar or a row, and no "Click ..." sentence. So this page cuts nothing. Only
 * the line under Do next is the page's own, by the same ticks.
 *
 * It has no quick actions and no row buttons: the work is done on the tab. On a laptop's screen it
 * fits one screen, as Ops does (`report-layout.tsx`).
 */
import { useRef } from 'react'
import type { DashboardBars, DashboardChart } from '@/api/types'
import { STRATEGY_TICKS } from '@/apps/strategy-meeting/names'
import { useCan } from '@/auth/can'
import { BarRows } from '@/components/dashboards'
import { useNextStepAccess } from '@/components/next-step/access'
import { doNextGroups } from './actions'
import { answerOf, linkBarsOf, linkedKpisOf, moneyLinkBarsOf } from './map'
import { ReportLayout, type ReportChart } from './report-layout'
import type { ViewProps } from './standard-view'
import {
  countedWords,
  IS_IN_STRATEGY,
  moreSlipped,
  NOTHING_SLIPPED,
  OPENS_IN_STRATEGY,
} from './words'

/** The chart of each section's total: money. The other, the dates that slipped, is in days. */
const SECTIONS_KEY = 'value_by_section'

function isBars(chart: DashboardChart): chart is DashboardBars {
  return chart.kind === 'bars'
}

export function StrategyView({ dashboard, scope }: ViewProps) {
  const access = useNextStepAccess()
  // Either tick opens every link here, and the server sends them only with one. The page's own
  // line under Do next goes by the same ticks.
  const linked = useCan(...STRATEGY_TICKS)
  const list = useRef<HTMLDivElement>(null)

  // The charts in the server's order. A kind this website doesn't know yet is left out.
  const charts = dashboard.charts.flatMap<ReportChart>((chart) => {
    if (!isBars(chart)) return []
    const money = chart.key === SECTIONS_KEY
    const howToRead =
      chart.more > 0 ? `${chart.how_to_read} ${moreSlipped(chart.more)}` : chart.how_to_read
    return [
      {
        key: chart.key,
        title: chart.title,
        draw: (compact) => (
          <BarRows
            title={chart.title}
            howToRead={howToRead}
            rows={money ? moneyLinkBarsOf(chart) : linkBarsOf(chart)}
            compact={compact}
          />
        ),
      },
    ]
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
        emptyText: NOTHING_SLIPPED,
        hint: linked ? OPENS_IN_STRATEGY : IS_IN_STRATEGY,
        said: '',
        // The rows have no buttons: the work is done on the Strategy meeting tab.
        onAction: () => undefined,
      }}
      listBox={list}
    />
  )
}
