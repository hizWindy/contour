/**
 * The Sales pipeline's main chart, worked out (PLAN-V30 T4-2, choice 25): the money won so far this
 * quarter against the target's pace, with a Today line and the forecast to the quarter's end. Pure
 * code, tested without a page (`pace.test.ts`); `pace-chart.tsx` draws it.
 *
 * - **Across** is time: the quarter from its first day's start (0) to its last day's end (1). Each
 *   day's money won is counted to the day's end, so it sits at the end of its day, and the line
 *   starts at nothing on the quarter's first morning.
 * - **Up** is money, from nothing to a clean step just past the biggest number: the target, the
 *   forecast or the money won ("A$0, A$500K, A$1M, A$1.5M, A$2M").
 * - **The pace** is a straight line from nothing to the target at the quarter's end: where we should
 *   be each day. It has a point at Today, beside the money won.
 * - **The forecast** goes on from the money won at Today to the forecast at the quarter's end.
 *
 * Money becomes a number only to be drawn (`chartNumber`); its words are the site's (`A$1.01M`).
 */
import type { DashboardPace } from '@/api/types'
import { chartNumber, formatMoney } from '@/lib/money'
import { dayLabel } from './map'

const DAY_MS = 86_400_000

/** A place on the chart: across (0 to 1, the quarter) and up (0 to 1, the money axis). */
export interface PlotPoint {
  x: number
  y: number
}

export interface PaceTick {
  x: number
  label: string
  /** Where the words sit on their place: the first starts there, the last ends there. */
  align: 'start' | 'center' | 'end'
}

export interface PacePlot {
  /** The money axis's clean steps, from nothing to its top. */
  steps: number[]
  /** The money won, from the quarter's first morning to Today. */
  won: PlotPoint[]
  /** Today's end, across: the Today line and the money won so far. */
  today: number
  /** The target's straight line, from nothing to the target, and its point at Today. */
  pace: { to: PlotPoint; today: PlotPoint } | null
  /** From the money won at Today to the forecast at the quarter's end. */
  forecast: { from: PlotPoint; to: PlotPoint }
  /** The days under the chart: the quarter's first, each month's first, and its last. */
  ticks: PaceTick[]
}

/** Whole days from `from` to `to`, both calendar days (YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

/** Money for drawing: a Decimal string as a number, and nothing below 0. */
function amount(value: string | null): number {
  return value === null ? 0 : Math.max(0, chartNumber(value))
}

/**
 * Clean steps for a money axis, from nothing to just past `top`: about 4 steps of 1, 2, 2.5 or 5
 * of a power of ten. Nothing at all still gets an axis, to A$100K.
 */
export function moneySteps(top: number): number[] {
  const max = Number.isFinite(top) && top > 0 ? top : 100_000
  const rough = max / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const unit = [1, 2, 2.5, 5, 10].map((times) => times * power).find((step) => step >= rough)
  const step = unit ?? 10 * power
  const count = Math.max(1, Math.ceil(max / step - 1e-9))
  return Array.from({ length: count + 1 }, (_, index) => index * step)
}

/** A money step in the axis's words: "A$0", "A$500K", "A$1.5M". */
export function stepWords(value: number): string {
  return formatMoney(value.toFixed(2), { currency: 'AUD', decimals: 0, compact: true })
}

/** The days under the chart: its first, each month's first between, and its last. */
export function paceTicks(starts: string, ends: string): PaceTick[] {
  const days = daysBetween(starts, ends) + 1
  const ticks: PaceTick[] = [{ x: 0, label: dayLabel(starts), align: 'start' }]
  const month = new Date(`${starts}T00:00:00Z`)
  month.setUTCDate(1)
  for (;;) {
    month.setUTCMonth(month.getUTCMonth() + 1)
    const day = month.toISOString().slice(0, 10)
    const x = daysBetween(starts, day) / days
    // Too near the last day's words, it is left out, so no two words touch.
    if (x >= 0.85) break
    if (x > 0.15) ticks.push({ x, label: dayLabel(day), align: 'center' })
  }
  ticks.push({ x: 1, label: dayLabel(ends), align: 'end' })
  return ticks
}

/** Where everything goes (see the module text). */
export function pacePlot(chart: DashboardPace): PacePlot {
  const days = Math.max(1, daysBetween(chart.starts, chart.ends) + 1)
  const target = chart.target === null ? null : amount(chart.target)
  const won = amount(chart.won)
  const forecast = Math.max(won, amount(chart.forecast))
  const points = chart.points.map((point) => ({
    x: Math.min(1, (daysBetween(chart.starts, point.day) + 1) / days),
    value: amount(point.won),
  }))
  const top = Math.max(won, forecast, target ?? 0, ...points.map((point) => point.value))
  const steps = moneySteps(top)
  const axis = steps.at(-1) ?? 1
  const up = (value: number): number => Math.min(1, value / axis)
  const today = Math.min(1, (daysBetween(chart.starts, chart.today) + 1) / days)
  const wonLine = [{ x: 0, y: 0 }, ...points.map((point) => ({ x: point.x, y: up(point.value) }))]
  const end = { x: today, y: up(won) }
  return {
    steps,
    won: wonLine,
    today,
    pace:
      target === null
        ? null
        : { to: { x: 1, y: up(target) }, today: { x: today, y: up(target * today) } },
    forecast: { from: end, to: { x: 1, y: up(forecast) } },
    ticks: paceTicks(chart.starts, chart.ends),
  }
}

/**
 * The day under the pointer (`share`, 0 to 1 across), from the quarter's first to Today: its money
 * won, and where we should have been by its end.
 */
export function dayAt(
  chart: DashboardPace,
  share: number,
): { day: string; x: number; won: number; pace: number | null } | null {
  const last = chart.points.length - 1
  if (last < 0) return null
  const days = Math.max(1, daysBetween(chart.starts, chart.ends) + 1)
  const index = Math.min(last, Math.max(0, Math.round(share * days - 1)))
  const point = chart.points[index]
  if (!point) return null
  const target = chart.target === null ? null : amount(chart.target)
  const end = Math.min(1, (daysBetween(chart.starts, point.day) + 1) / days)
  return {
    day: point.day,
    x: end,
    won: amount(point.won),
    pace: target === null ? null : target * end,
  }
}
