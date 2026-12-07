/**
 * One dashboard, laid out the same way for every module that fits it (PLAN-V30 T4-1, choices 3 to
 * 5 and 24; DESIGN.md "Dashboards"). The BD pipeline uses it; a module with charts of its own
 * (Sales' money against its pace, Overview's cards) brings its own view in `views.tsx`.
 *
 * 1. **The question** and today's answer, when it was counted, and how it was counted (notices).
 *    Under it, the quick actions (PLAN-V31 choice 29, `quick.ts`): "Call the next lead" and "Draft
 *    all follow-ups".
 * 2. **The KPI cards**, in the server's order: the headline first.
 * 3. **The charts:** the main one (the funnel) and the side one (first meetings by rep, your own
 *    bar lit, or my own weeks), side by side where there is room. A chart kind this website
 *    doesn't know yet is left out, never a crash.
 * 4. **Do next**, grouped by why each row is there, with the follow-ups waiting beside its title
 *    ("3 follow-ups waiting", PLAN-V31 choice 31). A click, Enter or Space on a funnel's step lists
 *    who stopped there instead, with "Draft all" on the biggest drop (the page's one Navy button);
 *    on a bar, the first meetings it counts. Again, or "Show all", goes back. When the list is
 *    wholly below the screen, it comes into view.
 *
 * The nudges (PLAN-V31 choice 31): one number lit, each target as its number's anchor ("3 of 8")
 * with what is left, "Target hit" once (`target-hit.ts`), the days to a first meeting under the
 * funnel, and the reps by name.
 *
 * On a laptop's screen it all fits on one screen (PLAN-V31 choice 28, `report-layout.tsx`): the
 * side chart is a tab beside the funnel, and Do next shows its top 3 rows with "See all 8". Opening
 * the other chart's tab lets a pick go.
 *
 * A module can add parts of its own after the server's charts (`extra`): the BD pipeline adds
 * everyone's past weekly reports (`team-weeks.tsx`, PLAN-V35 T5-2).
 *
 * Each button goes to a flow the website already has (`actions.ts`, `use-row-actions.ts`), and
 * nothing is sent on its own.
 */
import type {
  DashboardBars,
  DashboardChart,
  DashboardFunnel,
  DashboardOut,
  DashboardRow,
  DashboardScope,
} from '@/api/types'
import {
  BarRows,
  ChartCard,
  dashboardWords,
  FunnelChart,
  type DoNextGroup,
} from '@/components/dashboards'
import { useNextStepAccess } from '@/components/next-step/access'
import { doNextGroups, DRAFT_ALL, listGroup, stepGroup } from './actions'
import { answerOf, barsOf, barsPickable, isWeekly, kpisOf, stepsOf, waitingCount } from './map'
import { noteButtonOf } from './note'
import { quickActionsOf } from './quick'
import { QuickActions } from './quick-actions'
import { ReportLayout, type ReportChart } from './report-layout'
import { ReportNote } from './report-note'
import { useTargetHitOnce } from './target-hit'
import { useRowActions } from './use-row-actions'
import { usePick } from './use-view'
import {
  barPickedWords,
  barTitle,
  countedWords,
  EARLIER_WEEKS,
  LAST_STEP,
  moreBars,
  NO_NEW_LEADS,
  noBarMeetings,
  NOBODY_STOPPED,
  pickedWords,
  THIS_WEEK,
  waitingWords,
} from './words'

export interface ViewProps {
  dashboard: DashboardOut
  scope: DashboardScope
}

export interface StandardViewProps extends ViewProps {
  /**
   * More parts in the charts' place, after the server's charts, like the BD pipeline's past weekly
   * reports (PLAN-V35 T5-2): a tab on one screen, a card under the charts otherwise.
   */
  extra?: readonly ReportChart[]
}

const NO_EXTRA: readonly ReportChart[] = []

/** The part of a chart that is picked: a funnel's step, or a bar of the side chart. */
interface Picked {
  chart: 'step' | 'bar'
  key: string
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
  compact,
}: {
  funnel: DashboardFunnel
  picked: string | null
  onPick: (key: string | null) => void
  compact: boolean
}) {
  const first = funnel.steps[0]
  if (!first || first.count === 0) {
    return (
      <ChartCard title={funnel.title} howToRead={funnel.how_to_read} compact={compact}>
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
      compact={compact}
      note={funnel.note?.trim() || null}
    />
  )
}

/**
 * Bars against a target: first meetings by rep (your own lit), or my own weeks (this week lit). A
 * bar can be picked to list the first meetings it counts.
 */
function Bars({
  chart,
  picked,
  onPick,
  compact,
}: {
  chart: DashboardBars
  picked: string | null
  onPick: ((key: string | null) => void) | null
  compact: boolean
}) {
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
      selected={picked}
      onSelect={onPick}
      compact={compact}
    />
  )
}

export function StandardView({ dashboard, scope, extra = NO_EXTRA }: StandardViewProps) {
  const access = useNextStepAccess()
  const funnel = dashboard.charts.find(isFunnel) ?? null
  const bars = dashboard.charts.find(isBars) ?? null
  const actions = useRowActions(funnel)
  const { picked, pick, list } = usePick<Picked>()
  const sayOnce = useTargetHitOnce(dashboard, scope)
  const waiting = waitingCount(dashboard.kpis)
  const step =
    funnel && picked?.chart === 'step'
      ? (funnel.steps.find((one) => one.key === picked.key) ?? null)
      : null
  const bar =
    bars && picked?.chart === 'bar'
      ? (bars.bars.find((one) => one.key === picked.key) ?? null)
      : null
  const weekly = bars ? isWeekly(bars) : false

  // The list under the charts: who stopped at the picked step, the picked bar's first meetings, or
  // Do next.
  let rows: readonly DashboardRow[] = dashboard.do_next
  let groups: DoNextGroup[]
  let empty: string | undefined
  let said = ''
  if (funnel && step) {
    rows = step.rows
    groups = [stepGroup(funnel, step, access, scope, actions.busy)]
    empty = step.key === funnel.steps.at(-1)?.key ? LAST_STEP : NOBODY_STOPPED
    said = pickedWords(step.rows_total, step.label)
  } else if (bar) {
    rows = bar.rows ?? []
    const total = bar.rows_total ?? rows.length
    const title = barTitle(bar.label, weekly)
    // One rep's list: whose each row is goes without saying.
    groups = [
      listGroup(
        { key: `bar:${bar.key}`, title, rows, total, owners: false },
        access,
        scope,
        actions.busy,
      ),
    ]
    empty = noBarMeetings(weekly)
    said = barPickedWords(total, bar.label, weekly)
  } else {
    groups = doNextGroups(rows, access, scope, actions.busy)
  }
  // "Draft all" on the biggest drop is the page's one Navy button, while its step is picked;
  // else the first quick action is.
  const [head] = groups
  const main = step && head?.bulk ? head.key : null
  const quick = quickActionsOf(dashboard, access, scope, actions.busy === DRAFT_ALL)
  // What changed (PLAN-V35 T5-4): its one button is a Do next row's own, clicked the same way.
  const note = dashboard.note ?? null
  const noteButton = noteButtonOf(note, dashboard.do_next, access, actions.busy)

  // The charts in the server's order, the funnel first. A kind this website doesn't know yet is
  // left out, never a crash.
  const charts = dashboard.charts.flatMap<ReportChart>((chart) => {
    if (isFunnel(chart)) {
      return [
        {
          key: chart.key,
          title: chart.title,
          draw: (compact) => (
            <Funnel
              funnel={chart}
              picked={picked?.chart === 'step' ? picked.key : null}
              onPick={(key) => {
                pick(key === null ? null : { chart: 'step', key })
              }}
              compact={compact}
            />
          ),
        },
      ]
    }
    if (isBars(chart)) {
      return [
        {
          key: chart.key,
          title: chart.title,
          draw: (compact) => (
            <Bars
              chart={chart}
              picked={picked?.chart === 'bar' ? picked.key : null}
              onPick={
                barsPickable(chart)
                  ? (key) => {
                      pick(key === null ? null : { chart: 'bar', key })
                    }
                  : null
              }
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
        note: note ? <ReportNote note={note} button={noteButton} onAction={actions.onRow} /> : null,
      }}
      quick={
        <QuickActions
          actions={quick}
          mainOff={main !== null}
          onDraft={(action) => {
            if (action.drafts) actions.draftEach(action.drafts.kind, action.drafts.rows)
          }}
        />
      }
      kpis={sayOnce(kpisOf(dashboard.kpis))}
      charts={extra.length > 0 ? [...charts, ...extra] : charts}
      list={{
        groups,
        main,
        emptyText: empty,
        said,
        aside: waiting === null ? null : waitingWords(waiting),
        onAction: (item, action) => {
          const row = rows.find((one) => one.key === item.key)
          if (row) actions.onRow(row, action.key)
        },
        onGroupAction: (_group, action) => {
          if (action.key === DRAFT_ALL && step) actions.draftAll(step)
        },
      }}
      listBox={list}
      onTab={() => {
        pick(null)
      }}
    />
  )
}
