/**
 * The Card coding report (PLAN-V35 T3-5): "Is this month's card statement coded and ready to
 * close?" For whoever codes the company card statement, and for Levi. It is laid out as BD's and
 * Sales' are (`report-layout.tsx`), on one screen on a laptop.
 *
 * - **Nothing is changed here.** Each number, each bar and each row opens Finance's Card coding
 *   page with the same filter the server counted (`KpiOut.link`, `BarOut.link`, a row's
 *   `company.link`), and the work is done there.
 * - **A link shows only to someone who can open the page it leads to** (`useOpenable`): without
 *   the "Code the card statement" tick the numbers are plain, and never lead to "Not open to you".
 *   The server sends that reader no link and no "Click a bar ..." sentence either.
 * - **The cards:** lines left to code (the headline, "37 of 120", against none left by the due
 *   day), ready to export, missing receipts and the day the export is due, each with "See these
 *   lines".
 * - **The charts:** the month's lines by step (To code, Coded, Exported), and spend by account,
 *   this month's bar with the month before as a tick, both named by the server ("November",
 *   "October"), each with how many card lines it adds up ("2 lines").
 * - **Do next:** each month that isn't closed, the oldest first, with what is left and its due
 *   day. A row opens that month in Finance. It has no buttons.
 * - **Whole team only:** a card line has no HubSpot owner, so there is no Just me.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import type { DashboardBars, DashboardChart } from '@/api/types'
import { BarRows } from '@/components/dashboards'
import { useNextStepAccess } from '@/components/next-step/access'
import { appPath } from '@/lib/safe-href'
import { useOpenable } from '@/shell/can-open'
import { doNextGroups } from './actions'
import { answerOf, cardSpendBarsOf, kpisOf, linkBarsOf } from './map'
import { ReportLayout, type ReportChart } from './report-layout'
import type { ViewProps } from './standard-view'
import { useTargetHitOnce } from './target-hit'
import { usePick } from './use-view'
import {
  CARD_HINT,
  CARD_HINT_NO_TICK,
  countedWords,
  moreBars,
  NO_CARD_MONTHS,
  SEE_LINES,
  seeLinesOf,
} from './words'

function isBars(chart: DashboardChart): chart is DashboardBars {
  return chart.kind === 'bars'
}

/** The chart whose bars are money, a month beside the one before. The other counts lines. */
const SPEND_CHART = 'spend_by_account'

export function CardCodingView({ dashboard, scope }: ViewProps) {
  const access = useNextStepAccess()
  const open = useOpenable()
  const { list } = usePick<never>()
  const sayOnce = useTargetHitOnce(dashboard, scope)
  const toPage = (href: string | null | undefined): string | null => open(appPath(href))

  // Each card's lines in Finance, for someone who may open them.
  const links = new Map(dashboard.kpis.map((kpi) => [kpi.key, toPage(kpi.link)]))
  const linked = [...links.values()].some((href) => href !== null)

  const charts = dashboard.charts.flatMap<ReportChart>((chart) => {
    if (!isBars(chart)) return []
    const money = chart.key === SPEND_CHART
    const rows = money
      ? cardSpendBarsOf(chart, toPage)
      : linkBarsOf(chart).map((row) => ({ ...row, href: open(row.href) }))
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
              // Two months side by side, named by the server.
              ...(money && chart.value_label ? { value: chart.value_label } : {}),
              ...(money && chart.previous_label ? { marker: chart.previous_label } : {}),
            }}
            compact={compact}
          />
        ),
      },
    ]
  })

  // A row opens its month in Finance: only for someone who may open that page.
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
            aria-label={seeLinesOf(kpi.name)}
            className="inline-flex items-center gap-1 rounded-sm text-caption text-link underline-offset-4 hover:underline"
          >
            {SEE_LINES}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        ) : null
      }}
      charts={charts}
      list={{
        groups,
        main: null,
        emptyText: NO_CARD_MONTHS,
        hint: linked ? CARD_HINT : CARD_HINT_NO_TICK,
        said: '',
        // The rows have no buttons: a line is coded in Finance.
        onAction: () => undefined,
      }}
      listBox={list}
    />
  )
}
