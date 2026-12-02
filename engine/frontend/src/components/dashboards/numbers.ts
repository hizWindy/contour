/**
 * The arithmetic and the words behind the Dashboards' charts: how long a bar is, which funnel step
 * is the biggest drop, and the trend line in a sentence for a screen reader. Pure functions, so
 * they are tested without a page.
 *
 * Money stays a Decimal string everywhere but here: a bar's length needs a number, and
 * `chartNumber` is the one place money becomes one (lib/money.ts). Nothing adds with it.
 */
import { formatNumber } from '@/lib/format'
import { chartNumber, formatMoney } from '@/lib/money'
import type { DashValue, FunnelStep, TrendPoint } from './types'
import { THIS_WEEK } from './words'

/** A value as a number, for drawing only. */
export function amountOf(value: DashValue): number {
  return value.kind === 'money' ? chartNumber(value.value) : value.value
}

/** A value in words, as on screen: "12", "38%", "1.2x", "A$1.01M". */
export function valueWords(value: DashValue): string {
  return value.kind === 'money'
    ? formatMoney(value.value, { currency: value.currency ?? 'AUD', decimals: 0, compact: true })
    : value.display
}

/**
 * How to write a trend's number when the server sent no words, in the way of the KPI's own value:
 * a count as "1,234", a share as "38%", a ratio as "1.2x", money as "A$120K".
 */
export function trendFormat(
  like: DashValue | null | undefined,
): (value: number | string) => string {
  return (value) => {
    if (like?.kind === 'money' || typeof value === 'string') {
      const currency = like?.kind === 'money' ? (like.currency ?? 'AUD') : 'AUD'
      return formatMoney(String(value), { currency, decimals: 0, compact: true })
    }
    const tenths = Math.round(value * 10) / 10
    if (like?.kind === 'percent') return `${formatNumber(tenths)}%`
    if (like?.kind === 'ratio') return `${formatNumber(tenths)}x`
    return formatNumber(value)
  }
}

/** A trend point's number, for drawing. */
export function pointNumber(point: TrendPoint): number {
  return typeof point.value === 'string' ? chartNumber(point.value) : point.value
}

/**
 * The trend line in words, for a screen reader and for anyone who can't see the line:
 * "Last 8 weeks: 2, 3, 2, 4, 3, 5, 4, and 4 this week. Highest: 5, in the week of 9 Nov."
 */
export function trendSummary(
  points: readonly TrendPoint[],
  format: (value: number | string) => string = trendFormat(null),
): string {
  const words = points.map((point) => point.display ?? format(point.value))
  const last = words.at(-1)
  if (last === undefined) {
    return ''
  }
  if (points.length === 1) {
    return `${THIS_WEEK}: ${last}.`
  }
  const earlier = words.slice(0, -1).join(', ')
  const numbers = points.map(pointNumber)
  const highest = Math.max(...numbers)
  const at = numbers.lastIndexOf(highest)
  const top = at === points.length - 1 ? 'this week' : `in the week of ${points[at]?.label ?? ''}`
  const steady = numbers.every((number) => number === numbers[0])
  const tail = steady ? 'The same every week.' : `Highest: ${words[at] ?? ''}, ${top}.`
  return `Last ${points.length.toString()} weeks: ${earlier}, and ${last} this week. ${tail}`
}

/**
 * The step to mark as the biggest drop: the one the server marks, else the step with the lowest
 * share that went on to the next. Null when no step lost anyone.
 */
export function biggestDropKey(steps: readonly FunnelStep[]): string | null {
  const marked = steps.find((step) => step.biggest_drop)
  if (marked) {
    return marked.key
  }
  let lowest: FunnelStep | null = null
  for (const step of steps) {
    const share = step.went_on_pct
    if (share === null || share === undefined || step.count <= 0 || share >= 100) continue
    if (lowest === null || share < (lowest.went_on_pct ?? 100)) lowest = step
  }
  return lowest?.key ?? null
}

/** The length of the longest bar: the biggest of the numbers, and never 0. */
export function scaleMax(numbers: readonly number[]): number {
  const finite = numbers.filter((number) => Number.isFinite(number) && number > 0)
  return finite.length > 0 ? Math.max(...finite) : 1
}

/** A number's share of the scale, in per cent from 0 to 100. */
export function shareOf(number: number, max: number): number {
  if (!Number.isFinite(number) || number <= 0 || max <= 0) {
    return 0
  }
  return Math.min(100, (number / max) * 100)
}
