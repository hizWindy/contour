/**
 * The Sales pipeline (PLAN-V30 T4-2, choices 25 and 27): "Will we hit this quarter's sales target,
 * and which deals need a push?" For Sales reps every day, and Levi on Mondays. Built, waiting for a
 * look (TBC).
 *
 * 1. **The question** and today's answer, when it was counted, and how (the server's notices).
 *    Under it, the quick actions (PLAN-V31 choice 29, `quick.ts`): "Nudge quiet deals" and "Fix
 *    close dates".
 * 2. **Four KPI cards:** won this quarter (with its pace), pipeline cover, win rate and deals gone
 *    quiet. On Just me the quarter's target is the team's, so there is no target line, pace or
 *    cover, and the cards say why in the server's words.
 * 3. **The charts:** the money won against the target's pace, with the forecast (`pace-chart.tsx`),
 *    and the open deals by stage in dollars, each an outline with the part that counts in the
 *    forecast solid. A click on the first lists the deals won this quarter; on a stage, its deals,
 *    the quiet ones first, with the stage's weight and its HubSpot stages. Again, or "Show all",
 *    goes back.
 * 4. **Do next:** at most 8 deals, grouped by what each needs: close date passed, gone quiet, a
 *    proposal asked for, a proposal to follow up, or won lately (hand over to Ops).
 *
 * On a laptop's screen it all fits on one screen (PLAN-V31 choice 28, `report-layout.tsx`): the
 * stages are a tab beside the money won, and Do next shows its top 3 rows with "See all 8".
 * Opening the other chart's tab lets a pick go.
 *
 * The nudges (PLAN-V31 choices 30 and 31): one number lit, the quarter's target as the money won's
 * anchor with what is left ("A$490K to go"), "Target hit" once (`target-hit.ts`), and the money at
 * risk as the main line of Deals gone quiet ("A$240K at risk in 2 quiet deals").
 *
 * Each button goes to a flow the website already has (`actions.ts`), and nothing is sent on its own.
 */
import type {
  DashboardChart,
  DashboardPace,
  DashboardRow,
  DashboardStageBar,
  DashboardStages,
} from '@/api/types'
import { BarRows, type DoNextGroup } from '@/components/dashboards'
import { useNextStepAccess } from '@/components/next-step/access'
import { doNextGroups, DRAFT_ALL, listGroup } from './actions'
import { answerOf, kpisOf, stageBarsOf } from './map'
import { noteButtonOf } from './note'
import { PaceChart } from './pace-chart'
import { quickActionsOf } from './quick'
import { QuickActions } from './quick-actions'
import { ReportLayout, type ReportChart } from './report-layout'
import { ReportNote } from './report-note'
import type { ViewProps } from './standard-view'
import { useTargetHitOnce } from './target-hit'
import { useRowActions } from './use-row-actions'
import { usePick } from './use-view'
import {
  countedWords,
  newestOf,
  NO_STAGE_DEALS,
  NO_WON,
  STAGE_COUNTS,
  STAGE_OPEN,
  stagePickedWords,
  stagesWords,
  WON_TITLE,
  wonPickedWords,
} from './words'

/** The part of a chart that is picked: the money won, or a stage. */
type Picked = { chart: 'won' } | { chart: 'stage'; key: string }

function isPace(chart: DashboardChart): chart is DashboardPace {
  return chart.kind === 'pace'
}

function isStages(chart: DashboardChart): chart is DashboardStages {
  return chart.kind === 'stages'
}

/**
 * A stage's line over its deals: how much of a deal counts, and its HubSpot stages, each named
 * with its pipeline when the stages come from more than one.
 */
function stageNote(bar: DashboardStageBar): string {
  const pipelines = new Set(bar.stages.map((stage) => stage.pipeline ?? ''))
  const stages = stagesWords(
    bar.stages.map((stage) => ({
      name:
        pipelines.size > 1 && stage.pipeline ? `${stage.pipeline}: ${stage.stage}` : stage.stage,
      deals: stage.deals,
    })),
  )
  return [`${bar.weight_line}.`, stages].filter(Boolean).join(' ')
}

export function SalesView({ dashboard, scope }: ViewProps) {
  const access = useNextStepAccess()
  const actions = useRowActions(null)
  const { picked, pick, list } = usePick<Picked>()
  const sayOnce = useTargetHitOnce(dashboard, scope)
  const pace = dashboard.charts.find(isPace) ?? null
  const stages = dashboard.charts.find(isStages) ?? null
  const stage =
    stages && picked?.chart === 'stage'
      ? (stages.bars.find((bar) => bar.key === picked.key) ?? null)
      : null

  // The list under the charts: the deals won, a stage's deals, or Do next.
  let rows: readonly DashboardRow[] = dashboard.do_next
  let groups: DoNextGroup[]
  let empty: string | undefined
  let said = ''
  if (pace && picked?.chart === 'won') {
    rows = pace.rows
    groups = [
      listGroup(
        { key: 'won', title: WON_TITLE, rows, total: pace.rows_total, cut: newestOf },
        access,
        scope,
        actions.busy,
      ),
    ]
    empty = NO_WON
    said = wonPickedWords(pace.rows_total)
  } else if (stage) {
    rows = stage.rows
    groups = [
      listGroup(
        {
          key: `stage:${stage.key}`,
          title: stage.label,
          rows,
          total: stage.rows_total,
          note: stageNote(stage),
        },
        access,
        scope,
        actions.busy,
      ),
    ]
    empty = NO_STAGE_DEALS
    said = stagePickedWords(stage.rows_total, stage.label)
  } else {
    groups = doNextGroups(rows, access, scope, actions.busy)
  }
  const quick = quickActionsOf(dashboard, access, scope, actions.busy === DRAFT_ALL)
  // What changed (PLAN-V35 T5-4): its one button is a Do next row's own, clicked the same way.
  const note = dashboard.note ?? null
  const noteButton = noteButtonOf(note, dashboard.do_next, access, actions.busy)

  const charts: ReportChart[] = []
  if (pace) {
    charts.push({
      key: pace.key,
      title: pace.title,
      draw: (compact) => (
        <PaceChart
          chart={pace}
          picked={picked?.chart === 'won'}
          onPick={(on) => {
            pick(on ? { chart: 'won' } : null)
          }}
          compact={compact}
        />
      ),
    })
  }
  if (stages) {
    charts.push({
      key: stages.key,
      title: stages.title,
      draw: (compact) => (
        <BarRows
          title={stages.title}
          howToRead={stages.how_to_read}
          rows={stageBarsOf(stages)}
          keyWords={{ value: STAGE_OPEN, part: STAGE_COUNTS }}
          selected={picked?.chart === 'stage' ? picked.key : null}
          onSelect={(key) => {
            pick(key === null ? null : { chart: 'stage', key })
          }}
          compact={compact}
        />
      ),
    })
  }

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
          onDraft={(action) => {
            if (action.drafts) actions.draftEach(action.drafts.kind, action.drafts.rows)
          }}
        />
      }
      kpis={sayOnce(kpisOf(dashboard.kpis))}
      charts={charts}
      list={{
        groups,
        emptyText: empty,
        said,
        onAction: (item, action) => {
          const row = rows.find((one) => one.key === item.key)
          if (row) actions.onRow(row, action.key)
        },
      }}
      listBox={list}
      onTab={() => {
        pick(null)
      }}
    />
  )
}
