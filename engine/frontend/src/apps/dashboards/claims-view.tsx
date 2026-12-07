/**
 * The Claims report (PLAN-V35 T2-5, choice 37): "Are staff paid back quickly, and is the spending
 * within policy?" For the people who approve and pay claims, and for Levi. It is laid out as BD's
 * and Sales' are (`report-layout.tsx`), on one screen on a laptop.
 *
 * - **Nothing is changed here.** Each number, each bar and each row opens Finance's list with the
 *   same filter the server counted (`KpiOut.link`, `BarOut.link`, a row's `company.link`), and the
 *   work is done there.
 * - **A link shows only to someone who can open the page it leads to** (`useOpenable`): without
 *   the "Approve claims" tick the numbers are plain, and never lead to "Not open to you".
 * - **The cards:** days to repay (the headline, against its goal), money waiting, paid this month
 *   and problems to check, each with "See these claims".
 * - **The charts:** money waiting by age, where the bar the server marks Needs you (8 days or
 *   more) is lit and named in the key; and spend by category, this month's bar with last month's
 *   as a tick, both named by the server ("December", "November").
 * - **Do next:** the claims that wait to be approved, the longest wait first. A row is the
 *   person's name, and opens that claim in Finance. It has no buttons.
 * - **Whole team only:** a claim has no HubSpot owner, so there is no Just me.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import type { DashboardBars, DashboardChart } from '@/api/types'
import { BarRows } from '@/components/dashboards'
import { STATUS_META } from '@/components/dashboards/status'
import { useNextStepAccess } from '@/components/next-step/access'
import { appPath } from '@/lib/safe-href'
import { useOpenable } from '@/shell/can-open'
import { doNextGroups } from './actions'
import { answerOf, claimBarsOf, kpisOf } from './map'
import { ReportLayout, type ReportChart } from './report-layout'
import type { ViewProps } from './standard-view'
import { useTargetHitOnce } from './target-hit'
import { usePick } from './use-view'
import {
  CLAIMS_HINT,
  CLAIMS_NOT_LATE,
  countedWords,
  moreBars,
  NO_CLAIMS_TO_APPROVE,
  SEE_CLAIMS,
  seeClaimsOf,
} from './words'

function isBars(chart: DashboardChart): chart is DashboardBars {
  return chart.kind === 'bars'
}

export function ClaimsView({ dashboard, scope }: ViewProps) {
  const access = useNextStepAccess()
  const open = useOpenable()
  const { list } = usePick<never>()
  const sayOnce = useTargetHitOnce(dashboard, scope)

  // Each card's list in Finance, for someone who may open it.
  const links = new Map(dashboard.kpis.map((kpi) => [kpi.key, open(appPath(kpi.link))]))

  const charts = dashboard.charts.flatMap<ReportChart>((chart) => {
    if (!isBars(chart)) return []
    const rows = claimBarsOf(chart, (href) => open(appPath(href)))
    const compares = Boolean(chart.previous_label)
    return [
      {
        key: chart.key,
        title: chart.title,
        draw: (compact) => (
          <BarRows
            title={chart.title}
            howToRead={
              chart.more > 0 ? `${chart.how_to_read} ${moreBars(chart.more)}` : chart.how_to_read
            }
            rows={rows}
            keyWords={{
              highlight: STATUS_META.needs_you.label,
              // Two months side by side are named by the server; else the bars that aren't lit.
              value: compares && chart.value_label ? chart.value_label : CLAIMS_NOT_LATE,
              ...(chart.previous_label ? { marker: chart.previous_label } : {}),
            }}
            compact={compact}
          />
        ),
      },
    ]
  })

  // A row opens its claim in Finance: only for someone who may open that page.
  const groups = doNextGroups(dashboard.do_next, access, scope).map((group) => ({
    ...group,
    items: group.items.map((item) => ({ ...item, href: open(item.href) })),
  }))

  return (
    <ReportLayout
      question={{
        question: dashboard.question,
        answer: answerOf(dashboard.answer),
        asOf: countedWords(dashboard.counted_at),
        notes: dashboard.notices,
      }}
      quick={null}
      kpis={sayOnce(kpisOf(dashboard.kpis))}
      kpiFooter={(kpi) => {
        const href = links.get(kpi.key)
        return href ? (
          <Link
            to={href}
            data-slot="kpi-link"
            aria-label={seeClaimsOf(kpi.name)}
            className="inline-flex items-center gap-1 rounded-sm text-caption text-link underline-offset-4 hover:underline"
          >
            {SEE_CLAIMS}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        ) : null
      }}
      charts={charts}
      list={{
        groups,
        main: null,
        emptyText: NO_CLAIMS_TO_APPROVE,
        hint: CLAIMS_HINT,
        said: '',
        onAction: () => undefined,
      }}
      listBox={list}
    />
  )
}
