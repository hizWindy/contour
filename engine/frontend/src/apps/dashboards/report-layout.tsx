/**
 * Where a report's parts go (PLAN-V30 T4-1 and T4-2; PLAN-V31 choice 28, T4-1). BD and Sales each
 * draw their own parts (`standard-view.tsx`, `sales-view.tsx`) and hand them here; this file only
 * places them.
 *
 * - **On a laptop's screen** (`useOneScreen`, `one-screen.ts`) the whole report fits, top to
 *   bottom: the question and today's answer on one line with the quick actions at its right, the 4
 *   KPI cards in one row, then the main chart (each other chart a tab beside it, drawn on a click)
 *   and the top 3 rows of Do next, with "See all 8", side by side to the screen's foot.
 * - **Narrower** (a small window, a tablet, a phone), the page scrolls as before: the question, the
 *   quick actions, the KPI cards, the charts side by side where there is room, then Do next whole.
 *
 * A screen reader hears what a pick put in the list (`said`) either way.
 */
import { Fragment, type ReactNode, type RefObject } from 'react'
import {
  ChartTabs,
  DoNextGlance,
  DoNextList,
  KpiCard,
  KpiGrid,
  QuestionCard,
  type DoNextListProps,
  type Kpi,
  type QuestionCardProps,
} from '@/components/dashboards'
import { cn } from '@/lib/utils'
import { GLANCE_ROWS, useOneScreen } from './one-screen'

export interface ReportChart {
  key: string
  /** The chart's title: its tab's words on one screen. */
  title: string
  /** The chart: in its own card, or compact in a tab of one screen's chart card. */
  draw: (compact: boolean) => ReactNode
}

export type ReportList = Pick<
  DoNextListProps,
  'groups' | 'main' | 'emptyText' | 'hint' | 'onAction' | 'onGroupAction'
> & {
  /** What a screen reader hears when a pick changes the list. */
  said: string
  /** Words beside the list's title: "3 follow-ups waiting" (PLAN-V31 choice 31). */
  aside?: string | null
}

export interface ReportLayoutProps {
  question: Omit<QuestionCardProps, 'compact' | 'actions' | 'className'>
  /** The quick actions (`QuickActions`), or nothing. */
  quick: ReactNode
  kpis: readonly Kpi[]
  /** Something under a card's meaning, like Claims' link to Finance's list (PLAN-V35 T2-5). */
  kpiFooter?: (kpi: Kpi) => ReactNode
  /** The main chart first. */
  charts: readonly ReportChart[]
  list: ReportList
  /** The list's box: a pick brings it into view when none of it is on the screen (`usePick`). */
  listBox: RefObject<HTMLDivElement | null>
  /** Another chart's tab opened on one screen: what was picked in a chart is let go. */
  onTab?: () => void
}

export function ReportLayout({
  question,
  quick,
  kpis,
  kpiFooter,
  charts,
  list,
  listBox,
  onTab,
}: ReportLayoutProps) {
  const oneScreen = useOneScreen()
  const said = (
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {list.said}
    </p>
  )
  if (oneScreen) {
    return (
      <>
        <QuestionCard {...question} compact actions={quick} />
        <KpiGrid compact>
          {kpis.map((kpi) => (
            <KpiCard key={kpi.key} kpi={kpi} compact footer={kpiFooter?.(kpi)} />
          ))}
        </KpiGrid>
        <div
          data-slot="report-glance"
          className="grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4"
        >
          {charts.length > 0 ? (
            <ChartTabs
              tabs={charts.map((chart) => ({
                key: chart.key,
                title: chart.title,
                chart: chart.draw(true),
              }))}
              onChange={onTab}
            />
          ) : null}
          <div
            ref={listBox}
            className={cn('flex min-h-0 flex-col', charts.length === 0 && 'col-span-full')}
          >
            <DoNextGlance
              groups={list.groups}
              main={list.main}
              emptyText={list.emptyText}
              {...(list.hint === undefined ? {} : { hint: list.hint })}
              onAction={list.onAction}
              onGroupAction={list.onGroupAction}
              aside={list.aside}
              rows={GLANCE_ROWS}
              className="flex-1"
            />
            {said}
          </div>
        </div>
      </>
    )
  }
  return (
    <>
      <QuestionCard {...question} />
      {quick}
      <KpiGrid>
        {kpis.map((kpi) => (
          <KpiCard key={kpi.key} kpi={kpi} footer={kpiFooter?.(kpi)} />
        ))}
      </KpiGrid>
      {charts.length > 0 ? (
        <div data-slot="dashboard-charts" className="@container">
          <div className="grid grid-cols-1 gap-6 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            {charts.map((chart) => (
              <Fragment key={chart.key}>{chart.draw(false)}</Fragment>
            ))}
          </div>
        </div>
      ) : null}
      <div ref={listBox} className="flex flex-col">
        <DoNextList
          groups={list.groups}
          main={list.main}
          emptyText={list.emptyText}
          {...(list.hint === undefined ? {} : { hint: list.hint })}
          onAction={list.onAction}
          onGroupAction={list.onGroupAction}
          aside={list.aside}
        />
        {said}
      </div>
    </>
  )
}
