/**
 * The server's dashboard (`DashboardOut`, PLAN-V30 T3-1) in the shape the shared pieces take
 * (`components/dashboards/types.ts`). Pure functions, tested without a page (`map.test.ts`).
 *
 * - **Numbers:** counts and shares keep the server's own words (`value_text`, the target line),
 *   since the server writes every number's words. Money is the website's (`Money`, "A$1.01M"), as
 *   on every other page (DESIGN.md "Dashboards").
 * - **The answer:** the server's line starts with its verdict ("Not yet. 12 of 16 ..."); the
 *   question card shows the verdict in the heavier weight, then the rest. No verdict, no weight.
 * - **The meaning** is the server's line with its period: "First meetings with new leads, last 30
 *   days."
 * - **The trend:** each week is named by its first day ("3 Nov"), since the server dates a week by
 *   its last. A week the server couldn't count is left out, and the words say how many weeks show.
 * - **The funnel's last step** has nobody "stopped" there: it is where the leads got to.
 * - **The bars:** your own bar is lit on the whole team's chart (`you`), and this week's on your
 *   own weeks. A stage's bar is its open deals as an outline, with the part that counts in the
 *   forecast solid.
 */
import type {
  DashboardAnswer,
  DashboardBars,
  DashboardFunnel,
  DashboardKpi,
  DashboardStages,
} from '@/api/types'
import type {
  BarRow,
  DashAnswer,
  DashChange,
  DashValue,
  FunnelStep,
  Kpi,
  TrendPoint,
} from '@/components/dashboards'
import { formatNumber } from '@/lib/format'
import { stageDetail } from './words'

type Unit = DashboardKpi['unit']

/** A number as the server sends it (a Decimal string), for drawing and screen-reader words. */
function numberOf(value: string): number {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

/** A share as the server writes it: whole per cent, "42%". */
function percentWords(value: number): string {
  return `${Math.round(value).toString()}%`
}

/** A count as the server writes it: whole, or with one place for a share of one, "0.9". */
function countWords(value: number): string {
  return formatNumber(Math.round(value * 10) / 10)
}

/** A ratio as the server writes it: one place and an x, "1.2x". */
function ratioWords(value: number): string {
  return `${(Math.round(value * 10) / 10).toFixed(1)}x`
}

/** A value in a unit, with its words: the server's when it sent some, else the same rules. */
export function valueOf(unit: Unit, value: string | null, words?: string | null): DashValue | null {
  if (value === null) return null
  if (unit === 'aud') return { kind: 'money', value }
  const number = numberOf(value)
  if (unit === 'percent')
    return { kind: 'percent', value: number, display: words ?? percentWords(number) }
  if (unit === 'ratio')
    return { kind: 'ratio', value: number, display: words ?? ratioWords(number) }
  return { kind: 'count', value: number, display: words ?? countWords(number) }
}

/** A number's words in a unit, for a trend's week. Money is written by `Money` instead. */
function unitWords(unit: Unit, value: number): string {
  if (unit === 'percent') return percentWords(value)
  if (unit === 'ratio') return ratioWords(value)
  return countWords(value)
}

/** "First meetings with new leads, last 30 days." */
export function meaningOf(kpi: Pick<DashboardKpi, 'meaning' | 'period'>): string {
  const meaning = kpi.meaning.trim().replace(/[.]$/, '')
  const period = kpi.period?.trim()
  if (!period) return `${meaning}.`
  return `${meaning}, ${period.charAt(0).toLowerCase()}${period.slice(1)}.`
}

/** The change's arrow, from its sign; a share's that rounds to no change is flat, as its words. */
export function changeOf(
  kpi: Pick<DashboardKpi, 'change' | 'change_line' | 'unit'>,
): DashChange | null {
  if (!kpi.change_line) return null
  const delta = kpi.change === null ? 0 : numberOf(kpi.change)
  const said = kpi.unit === 'percent' ? Math.round(delta) : delta
  return { direction: said > 0 ? 'up' : said < 0 ? 'down' : 'flat', words: kpi.change_line }
}

const DAY_WORDS = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/** A calendar day (YYYY-MM-DD) in words: "3 Nov". */
export function dayLabel(day: string): string {
  const date = new Date(`${day}T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? day : DAY_WORDS.format(date)
}

/** A week named by its first day, from its last (a calendar day, YYYY-MM-DD): "3 Nov". */
export function weekLabel(lastDay: string): string {
  const day = new Date(`${lastDay}T12:00:00Z`)
  if (Number.isNaN(day.getTime())) return lastDay
  day.setUTCDate(day.getUTCDate() - 6)
  return DAY_WORDS.format(day)
}

/** The last 8 weeks, oldest first, leaving out a week that couldn't be counted. */
export function trendOf(kpi: Pick<DashboardKpi, 'trend' | 'unit'>): TrendPoint[] {
  return kpi.trend.flatMap<TrendPoint>((point) => {
    if (point.value === null) return []
    if (kpi.unit === 'aud') return [{ label: weekLabel(point.day), value: point.value }]
    const number = numberOf(point.value)
    return [{ label: weekLabel(point.day), value: number, display: unitWords(kpi.unit, number) }]
  })
}

/**
 * One KPI card. A blank target (no target line) shows no target, no pace and no status. With no
 * number, the card says the server's words ("None yet", "No target", "Target reached"). A trend of
 * one week says nothing the number doesn't, so it is left out (Sales' cover and quiet deals: only
 * today's is known).
 */
export function kpiOf(kpi: DashboardKpi): Kpi {
  const weeks = trendOf(kpi)
  const target = kpi.target_line
    ? {
        value: valueOf(kpi.unit, kpi.target ?? '0') ?? {
          kind: 'count' as const,
          value: 0,
          display: '0',
        },
        // Money's line is written by the card, through `Money`; the rest keep the server's line.
        words: kpi.unit === 'aud' ? null : kpi.target_line,
      }
    : null
  return {
    key: kpi.key,
    name: kpi.name,
    value: valueOf(kpi.unit, kpi.value, kpi.value_text),
    blank: kpi.value === null ? kpi.value_text : null,
    target,
    pace: target ? valueOf(kpi.unit, kpi.pace) : null,
    change: changeOf(kpi),
    trend: weeks.length > 1 ? weeks : [],
    meaning: meaningOf(kpi),
    status: target ? kpi.status : null,
    note: kpi.note,
  }
}

/** "Not yet. 12 of 16 first meetings booked." as the verdict and the rest. */
export function answerOf(answer: DashboardAnswer): DashAnswer {
  const line = answer.line.trim()
  const verdict = answer.verdict?.trim() || null
  if (verdict === null) return { verdict: null, sentence: line }
  const said = `${verdict}.`
  return {
    verdict,
    sentence: line.startsWith(said) ? line.slice(said.length).trim() : line,
  }
}

/** The funnel's steps. The last step has its count only: nobody stops at the end. */
export function stepsOf(funnel: DashboardFunnel): FunnelStep[] {
  const last = funnel.steps.length - 1
  return funnel.steps.map((step, index) => ({
    key: step.key,
    label: step.label,
    count: step.count,
    went_on_pct: step.went_on === null ? null : numberOf(step.went_on),
    stopped: index === last ? null : step.stopped,
    biggest_drop: step.biggest_drop,
  }))
}

/** A bars chart dated week by week ("Just me"), where the last bar is this week's. */
export function isWeekly(chart: Pick<DashboardBars, 'key'>): boolean {
  return chart.key.endsWith('_by_week')
}

/**
 * Each bar, with its target as a tick. In a chart of weeks, this week's bar is lit, as the trend's
 * dot is; on the whole team's, your own (`you`).
 */
export function barsOf(chart: DashboardBars): BarRow[] {
  const last = chart.bars.length - 1
  const weekly = isWeekly(chart)
  return chart.bars.map((bar, index) => ({
    key: bar.key,
    label: bar.label,
    value: { kind: 'count', value: numberOf(bar.value), display: bar.value_text },
    marker:
      bar.target === null
        ? null
        : { kind: 'count', value: numberOf(bar.target), display: countWords(numberOf(bar.target)) },
    highlight: weekly ? index === last : bar.you === true,
  }))
}

/** The bars come with their click lists: each can be picked (servers before 2 Dec sent none). */
export function barsPickable(chart: DashboardBars): boolean {
  return chart.bars.some((bar) => bar.rows !== undefined)
}

/**
 * Each stage's open deals, in dollars, as an outline, with the part that counts in this quarter's
 * forecast solid, and how many deals and how many have gone quiet in words. A stage with no deals
 * says so, with no part.
 */
export function stageBarsOf(chart: DashboardStages): BarRow[] {
  return chart.bars.map((bar) => ({
    key: bar.key,
    label: bar.label,
    value: { kind: 'money', value: bar.value },
    part: bar.deals > 0 ? { kind: 'money', value: bar.counts } : null,
    detail: stageDetail(bar.deals, bar.quiet),
  }))
}
