/**
 * One dashboard, laid out the same way for every module that fits it (PLAN-V30 T4-1, choices 3 to
 * 5 and 24; DESIGN.md "Dashboards"). The BD pipeline uses it; a module with charts of its own
 * (Sales' money against its pace, Overview's cards) brings its own view in `views.tsx`.
 *
 * 1. **The question** and today's answer, when it was counted, and how it was counted (notices).
 * 2. **The KPI cards**, in the server's order: the headline first.
 * 3. **The charts:** the main one (the funnel) and the side one, side by side where there is room.
 *    A chart kind this website doesn't know yet is left out, never a crash.
 * 4. **Do next**, grouped by why each row is there. A click, Enter or Space on a funnel's step lists
 *    who stopped there instead, with "Draft all" on the biggest drop (the page's one Navy button);
 *    again, or "Show all", goes back. When the list is wholly below the screen, it comes into view.
 *
 * Each button goes to a flow the website already has (`actions.ts`, `use-row-actions.ts`), and
 * nothing is sent on its own.
 */
import { useRef, useState } from 'react'
import { useMe } from '@/api/hooks/auth'
import type {
  DashboardBars,
  DashboardChart,
  DashboardFunnel,
  DashboardOut,
  DashboardRow,
  DashboardScope,
} from '@/api/types'
import { hubSpotUserOf } from '@/auth/hubspot-user'
import { canUse } from '@/auth/can'
import {
  BarRows,
  ChartCard,
  dashboardWords,
  DoNextList,
  FunnelChart,
  KpiCard,
  KpiGrid,
  QuestionCard,
} from '@/components/dashboards'
import { useStill } from '@/components/motion/use-still'
import { doNextGroups, DRAFT_ALL, stepGroup, type RowAccess } from './actions'
import { answerOf, barsOf, isWeekly, kpiOf, stepsOf } from './map'
import { useRowActions } from './use-row-actions'
import {
  countedWords,
  EARLIER_WEEKS,
  LAST_STEP,
  moreBars,
  NO_NEW_LEADS,
  NOBODY_STOPPED,
  pickedWords,
  THIS_WEEK,
} from './words'

export interface ViewProps {
  dashboard: DashboardOut
  scope: DashboardScope
}

/** What this person may open, beyond the buttons the server already chose for them. */
function useRowAccess(): RowAccess {
  const me = useMe().data
  return {
    companies: canUse(me, 'companies.companies'),
    deals: canUse(me, 'companies.deals'),
    hubspot: hubSpotUserOf(me) !== 'none',
  }
}

function isFunnel(chart: DashboardChart): chart is DashboardFunnel {
  return chart.kind === 'funnel'
}

function isBars(chart: DashboardChart): chart is DashboardBars {
  return chart.kind === 'bars'
}

/** The funnel, or, with no new leads at all, its frame and one line in the serif voice. */
function Funnel({
  funnel,
  picked,
  onPick,
}: {
  funnel: DashboardFunnel
  picked: string | null
  onPick: (key: string | null) => void
}) {
  const first = funnel.steps[0]
  if (!first || first.count === 0) {
    return (
      <ChartCard title={funnel.title} howToRead={funnel.how_to_read}>
        <p className="font-serif text-ui text-muted-foreground">
          {first?.key === 'new' ? NO_NEW_LEADS : dashboardWords.NOTHING_YET}
        </p>
      </ChartCard>
    )
  }
  return (
    <FunnelChart
      title={funnel.title}
      howToRead={funnel.how_to_read}
      steps={stepsOf(funnel)}
      selected={picked}
      onSelect={onPick}
      unit={['lead', 'leads']}
    />
  )
}

/** Bars against a target: first meetings by rep, or my own week by week. */
function Bars({ chart }: { chart: DashboardBars }) {
  const weekly = isWeekly(chart)
  const howToRead =
    chart.more > 0 ? `${chart.how_to_read} ${moreBars(chart.more)}` : chart.how_to_read
  return (
    <BarRows
      title={chart.title}
      howToRead={howToRead}
      rows={barsOf(chart)}
      keyWords={{
        marker: chart.target_line ?? undefined,
        ...(weekly ? { highlight: THIS_WEEK, value: EARLIER_WEEKS } : {}),
      }}
    />
  )
}

export function StandardView({ dashboard, scope }: ViewProps) {
  const access = useRowAccess()
  const still = useStill()
  const funnel = dashboard.charts.find(isFunnel) ?? null
  const actions = useRowActions(funnel)
  const [picked, setPicked] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const step = funnel && picked ? (funnel.steps.find((one) => one.key === picked) ?? null) : null

  const pick = (key: string | null): void => {
    setPicked(key)
    if (key === null) return
    // The list changed below: when none of it is on the screen, it comes into view (only then, so
    // the funnel stays put while it can be seen).
    requestAnimationFrame(() => {
      const box = list.current
      if (!box || box.getBoundingClientRect().top < window.innerHeight) return
      box.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
    })
  }

  const rows: readonly DashboardRow[] = step ? step.rows : dashboard.do_next
  const groups =
    funnel && step
      ? [stepGroup(funnel, step, access, scope, actions.busy)]
      : doNextGroups(dashboard.do_next, access, scope, actions.busy)
  const lastStep = funnel?.steps.at(-1)?.key
  // "Draft all" on the biggest drop is the page's one Navy button, while its step is picked.
  const [head] = groups
  const main = step && head?.bulk ? head.key : null

  return (
    <>
      <QuestionCard
        question={dashboard.question}
        answer={answerOf(dashboard.answer)}
        asOf={countedWords(dashboard.counted_at)}
        notes={dashboard.notices}
      />
      <KpiGrid>
        {dashboard.kpis.map((kpi) => (
          <KpiCard key={kpi.key} kpi={kpiOf(kpi)} />
        ))}
      </KpiGrid>
      {dashboard.charts.length > 0 ? (
        <div data-slot="dashboard-charts" className="@container">
          <div className="grid grid-cols-1 gap-6 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            {dashboard.charts.map((chart) =>
              isFunnel(chart) ? (
                <Funnel key={chart.key} funnel={chart} picked={picked} onPick={pick} />
              ) : isBars(chart) ? (
                <Bars key={chart.key} chart={chart} />
              ) : null,
            )}
          </div>
        </div>
      ) : null}
      <div ref={list} className="flex flex-col">
        <DoNextList
          groups={groups}
          main={main}
          emptyText={step ? (step.key === lastStep ? LAST_STEP : NOBODY_STOPPED) : undefined}
          onAction={(item, action) => {
            const row = rows.find((one) => one.key === item.key)
            if (row) actions.onRow(row, action.key)
          }}
          onGroupAction={(_group, action) => {
            if (action.key === DRAFT_ALL && step) actions.draftAll(step)
          }}
        />
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {step ? pickedWords(step.rows_total, step.label) : ''}
        </p>
      </div>
    </>
  )
}
