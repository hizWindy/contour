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
 *   forecast solid. The reps are by name, never ranked (PLAN-V31 choice 31), as the server sends
 *   them; a different order from an older server is put right here.
 * - **A number with words after it** (PLAN-V35 T4-4, the Ops report): "4 of 6", "A$12K in 4
 *   variations" and "1 done, 4 due" show the number, then the words small beside it, so a card
 *   never says "4 of 6 of 6". Nothing to count ("None waiting") is said in the server's words.
 * - **A bar that opens a page** (the Ops report's stages and jobs) keeps the server's order and
 *   its address, only for someone who may open that page (`linked`).
 * - **The nudges** (PLAN-V31 choice 31) are the server's: the lit number (at most one a page: a
 *   second is let go here), what is left ("4 to go"), "Target hit" (said once, `target-hit.ts`),
 *   and the money at risk on Deals gone quiet.
 */
import type {
  DashboardAnswer,
  DashboardBars,
  DashboardFunnel,
  DashboardKpi,
  DashboardProgress,
  DashboardStages,
} from '@/api/types'
import type {
  BarRow,
  DashAnswer,
  DashChange,
  DashValue,
  FunnelStep,
  Kpi,
  ProgressRow,
  TrendPoint,
} from '@/components/dashboards'
import { formatNumber } from '@/lib/format'
import { appPath } from '@/lib/safe-href'
import { claimsCounted, stageDetail } from './words'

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

/** A count or money with words after it: "4 of 6", "A$12K in 4 variations", "1 done, 4 due". */
const NUMBER_THEN_WORDS = /^(A\$[\d.,]+[KMB]?|[\d.,]+)\s+(\S.*)$/

/** Words that start with their number: "4", "4 of 6", "A$12K". "None waiting" doesn't. */
const STARTS_WITH_NUMBER = /^(A\$)?\d/

/**
 * The server's words for a count or money, as the card shows them: the number (`words`), what
 * follows it (`detail`), or, when there is nothing to count and the words say so ("None waiting",
 * "None this month"), the words alone (`blank`).
 */
function saidOf(kpi: Pick<DashboardKpi, 'unit' | 'value' | 'value_text'>): {
  words: string
  detail: string | null
  blank: boolean
} {
  const text = kpi.value_text.trim()
  const plain = { words: kpi.value_text, detail: null, blank: false }
  if (kpi.value === null || (kpi.unit !== 'count' && kpi.unit !== 'aud')) return plain
  if (numberOf(kpi.value) === 0 && text !== '' && !STARTS_WITH_NUMBER.test(text)) {
    return { ...plain, blank: true }
  }
  const said = NUMBER_THEN_WORDS.exec(text)
  return said?.[1] && said[2] ? { words: said[1], detail: said[2], blank: false } : plain
}

/**
 * The numbers where fewer is better and the target is the most it should be (PLAN-V35 T2-5: days
 * to repay, goal 7 or fewer). The server doesn't say which way a number runs yet, so they are
 * named here (TBC: a field on `KpiOut` would replace this list).
 */
const FEWER_IS_BETTER: ReadonlySet<string> = new Set(['days_to_repay'])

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
  const said = saidOf(kpi)
  const blank = kpi.value === null || said.blank
  return {
    key: kpi.key,
    name: kpi.name,
    value: blank ? null : valueOf(kpi.unit, kpi.value, said.words),
    detail: blank ? null : said.detail,
    blank: blank ? kpi.value_text : null,
    target,
    pace: target ? valueOf(kpi.unit, kpi.pace) : null,
    change: changeOf(kpi),
    trend: weeks.length > 1 ? weeks : [],
    meaning: meaningOf(kpi),
    status: target ? kpi.status : null,
    ...(FEWER_IS_BETTER.has(kpi.key) ? { fewerIsBetter: true } : {}),
    note: kpi.note,
    lit: target !== null && kpi.lit === true,
    toGo: target ? kpi.to_go_line?.trim() || null : null,
    targetHit: target !== null && kpi.target_hit === true,
    risk: kpi.risk_line?.trim() || null,
  }
}

/** A page's cards, with at most one lit: the first the server lit (choice 31). */
export function kpisOf(kpis: readonly DashboardKpi[]): Kpi[] {
  const cards = kpis.map((kpi) => kpiOf(kpi))
  const first = cards.findIndex((card) => card.lit === true)
  return cards.map((card, index) => (card.lit && index !== first ? { ...card, lit: false } : card))
}

/**
 * A page's cards whose names open the list behind each number (PLAN-V35 T4-4: the Ops report's
 * cards open the Jobs list, filtered). Only for someone who may open that page (`linked`).
 */
export function linkedKpisOf(kpis: readonly DashboardKpi[], linked: boolean): Kpi[] {
  const cards = kpisOf(kpis)
  if (!linked) return cards
  return cards.map((card, index) => ({ ...card, href: appPath(kpis[index]?.link) }))
}

/** BD's count of leads waiting for a follow-up: the open loops Do next says in its heading. */
const WAITING_KEY = 'waiting'

/** How many follow-ups are waiting, from its card. Null when none are, or it isn't counted. */
export function waitingCount(kpis: readonly DashboardKpi[]): number | null {
  const card = kpis.find((kpi) => kpi.key === WAITING_KEY)
  if (!card?.value) return null
  const count = numberOf(card.value)
  return count > 0 ? count : null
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

/** The reps' bars, by name and never ranked (choice 31): "Alex", "jo", "Sam". */
function byName<T extends { key: string; label: string }>(bars: readonly T[]): T[] {
  return [...bars].sort(
    (one, other) =>
      one.label.localeCompare(other.label, 'en-AU', { sensitivity: 'base' }) ||
      (one.key < other.key ? -1 : one.key > other.key ? 1 : 0),
  )
}

/**
 * Each bar, with its target as a tick. In a chart of weeks, this week's bar is lit, as the trend's
 * dot is; on the whole team's, your own (`you`), with the reps by name.
 */
export function barsOf(chart: DashboardBars): BarRow[] {
  const last = chart.bars.length - 1
  const weekly = isWeekly(chart)
  const bars = weekly ? chart.bars : byName(chart.bars)
  return bars.map((bar, index) => ({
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

/**
 * Bars that each open a page (PLAN-V35 T4-4: the Ops report's open jobs by stage), in the server's
 * order: the stages as a job goes through them. Without `linked` they are plain bars.
 */
export function linkBarsOf(chart: DashboardBars, linked: boolean): BarRow[] {
  return chart.bars.map((bar) => ({
    key: bar.key,
    label: bar.label,
    value: { kind: 'count', value: numberOf(bar.value), display: bar.value_text },
    marker: null,
    href: linked ? appPath(bar.link) : null,
  }))
}

/** The chart's bars open pages: it has no click lists of its own. */
export function barsLinked(chart: DashboardBars): boolean {
  return chart.bars.some((bar) => appPath(bar.link) !== null)
}

/**
 * Each job's two shares (PLAN-V35 T4-4: the Ops report's budget used against work done), in the
 * server's order. A job opens its own page for someone who may open Ops (`linked`).
 */
export function progressOf(chart: DashboardProgress, linked: boolean): ProgressRow[] {
  return chart.bars.map((bar) => ({
    key: bar.key,
    label: bar.label,
    detail: bar.detail?.trim() || null,
    spent: numberOf(bar.spent_share),
    spentText: bar.spent_text,
    done: bar.percent_done,
    ahead: bar.ahead,
    overBudget: bar.over_budget,
    line: bar.line,
    href: linked ? appPath(bar.link) : null,
  }))
}

/**
 * A chart's "how to read it" for someone who can't open the pages its bars open: the server's
 * last sentence, "Click a bar to see them in Ops." or "Click a job to open it.", is left out.
 */
export function howToReadOf(howToRead: string, linked: boolean): string {
  if (linked) return howToRead
  return howToRead.replace(/\s*Click a [^.]*\.\s*$/, '').trim()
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

/**
 * A Claims chart's bars (PLAN-V35 T2-5), in the server's order: each is money, with how many
 * claims it counts in words. A bar the server marks Needs you (the claims waiting 8 days or more)
 * is lit, and the key says so. With `previous`, the tick is the same bar one period before (a
 * category's spend last month). `open` gives a bar's link only to someone who may open the list.
 */
export function claimBarsOf(
  chart: DashboardBars,
  open: (href: string | null | undefined) => string | null,
): BarRow[] {
  return chart.bars.map((bar) => ({
    key: bar.key,
    label: bar.label,
    value: { kind: 'money', value: bar.value },
    marker:
      bar.previous === null || bar.previous === undefined
        ? null
        : { kind: 'money', value: bar.previous },
    detail: bar.rows_total === undefined ? null : claimsCounted(bar.rows_total),
    highlight: bar.status === 'needs_you',
    href: open(bar.link),
  }))
}
