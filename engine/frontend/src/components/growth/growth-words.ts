/**
 * The Growth part's words and numbers (PLAN-V30 T1-1, choice 10), apart from the parts so they can
 * be tested on their own. The lead card, the company page and call prep all read a company's Core
 * Signal numbers through `growthOfLead` or `growthOfPart`, so the three say the same thing.
 *
 * Three states:
 * - **numbers:** the newest saved numbers, with the line the backend wrote for them, like "240
 *   staff, up 22% in 12 months (Core Signal, 3 Dec)".
 * - **none:** no numbers. Core Signal is off, wasn't asked, or doesn't know the company. Nothing
 *   to do, so the words stay calm. The backend may say why it wasn't asked (`problem`, and the lead
 *   card's `growth_problem` with `growth_state` none), like a HubSpot company held back from Core
 *   Signal until Levi's OK: the reason follows, as calm.
 * - **failed:** the newest read gave none, and the backend says why in plain words, like "Core
 *   Signal took too long. It didn't answer in time."
 *
 * A headcount here is the people a professional network lists at the company, not its payroll
 * (PLAN-V30 "Risks"), so every full part says so once.
 */
import type { GrowthPart, GrowthSummary, LeadDetail, MonthCount } from '@/api/types'
import { formatNumber, formatStaff, pluralise } from '@/lib/format'

/**
 * The numbers a part shows. The lead card's (`GrowthFacts`) also have the headcount in Australia
 * 12 months before (PLAN-V30 T2-4), when Core Signal has it.
 */
export type GrowthNumbers = GrowthSummary & { headcount_au_12m_ago?: number | null }

export type GrowthView =
  | { state: 'numbers'; numbers: GrowthNumbers }
  | {
      state: 'none'
      /** Why none were read, when the backend says: a HubSpot company held until Levi's OK. */
      problem?: string
    }
  | { state: 'failed'; problem: string }

export const GROWTH_TITLE = 'Growth'
export const GROWTH_NONE = 'No growth numbers from Core Signal for this company.'
/** Call prep's quick look says it shorter, like its other facts ("None booked"). */
export const GROWTH_NONE_SHORT = 'No numbers from Core Signal'
export const GROWTH_FAILED = 'No growth numbers from Core Signal.'
/** Only if the backend gave no reason, which it always does. */
const FAILED_WHY = 'The last try to read them failed.'
export const HEADCOUNT_NOTE =
  'A headcount is the people a professional network lists at the company, not its payroll.'
export const SHOW_MONTHS = 'Show the months'

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

/** The company page's or call prep's Growth part. Null when the answer has none at all. */
export function growthOfPart(part: GrowthPart | undefined): GrowthView | null {
  if (!part) {
    return null
  }
  if (part.state === 'numbers' && part.numbers) {
    return { state: 'numbers', numbers: part.numbers }
  }
  if (part.state === 'failed') {
    return { state: 'failed', problem: part.problem?.trim() || FAILED_WHY }
  }
  const why = part.state === 'none' ? part.problem?.trim() : ''
  return why ? { state: 'none', problem: why } : { state: 'none' }
}

/**
 * The lead card's growth fields. `growth_state` is the company page's `state`, for the card (new
 * in PLAN-V30's polish). It is named here from the Growth part's own states until the website's
 * types are made again from the API contract, which adds it to `LeadDetail`.
 */
type LeadGrowth = Pick<LeadDetail, 'growth' | 'growth_problem'> & {
  readonly growth_state?: GrowthPart['state']
}

/**
 * The lead card's numbers, or why it has none, read as the company page's part is: a HubSpot
 * company held back until Levi's OK is a calm none with its reason, and only a read that failed
 * is failed. A card from a server before `growth_state` reads a reason as a failed read, as
 * before. The API always sends `growth` and `growth_problem` (null when empty); a card with
 * neither is one made by hand in a test, and shows no part.
 */
export function growthOfLead(lead: LeadGrowth): GrowthView | null {
  if (lead.growth === undefined && lead.growth_problem === undefined) {
    return null
  }
  if (lead.growth) {
    return { state: 'numbers', numbers: lead.growth }
  }
  const problem = lead.growth_problem?.trim() || null
  const state = lead.growth_state ?? (problem ? 'failed' : 'none')
  return growthOfPart({ state, numbers: null, problem })
}

interface MonthParts {
  year: number
  /** 0 for January. */
  month: number
}

/** "2023-12-01" (the month's first day, a calendar date) as its year and month. */
function monthParts(day: string): MonthParts | null {
  const found = /^(\d{4})-(\d{2})/.exec(day)
  if (!found) {
    return null
  }
  const month = Number(found[2]) - 1
  return month >= 0 && month < 12 ? { year: Number(found[1]), month } : null
}

/** "Dec 2023". */
export function monthLabel(day: string): string {
  const parts = monthParts(day)
  return parts ? `${MONTHS[parts.month]} ${String(parts.year)}` : day
}

/** The short month name: "Dec". */
export function monthName(month: number): string {
  return MONTHS[month] ?? ''
}

/** Months since year 0, so two months can be told apart and spaced. */
export function monthNumber(day: string): number | null {
  const parts = monthParts(day)
  return parts ? parts.year * 12 + parts.month : null
}

/** "3 Dec": the day Core Signal was read, as the backend's words say it. */
export function readDay(numbers: Pick<GrowthSummary, 'read_on' | 'read_at'>): string {
  if (numbers.read_on) {
    const found = /^\d{4}-(\d{2})-(\d{2})/.exec(numbers.read_on)
    if (found) {
      return `${String(Number(found[2]))} ${MONTHS[Number(found[1]) - 1] ?? ''}`
    }
  }
  const at = new Date(numbers.read_at)
  if (Number.isNaN(at.getTime())) {
    return ''
  }
  const melbourne = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Melbourne',
    day: 'numeric',
    month: 'numeric',
  }).formatToParts(at)
  const day = melbourne.find((part) => part.type === 'day')?.value ?? ''
  const month = Number(melbourne.find((part) => part.type === 'month')?.value ?? 0)
  return `${day} ${MONTHS[month - 1] ?? ''}`
}

/**
 * The numbers in one line: "240 staff, up 22% in 12 months (Core Signal, 3 Dec)". The backend
 * writes it; a lead card made before PLAN-V30 has none, so it is made here the same way.
 */
export function growthWords(numbers: GrowthSummary): string {
  if (numbers.words?.trim()) {
    return numbers.words.trim()
  }
  const where = `(${numbers.source_name}, ${readDay(numbers)})`
  if (numbers.headcount_now === null) {
    return `No headcount ${where}`
  }
  let said = formatStaff(numbers.headcount_now)
  const change = numbers.headcount_change_12m
  if (change !== null) {
    const whole = Math.round(change)
    said +=
      whole > 0
        ? `, up ${String(whole)}% in 12 months`
        : whole < 0
          ? `, down ${String(-whole)}% in 12 months`
          : ', no change in 12 months'
  }
  return `${said} ${where}`
}

/** "In Australia", or "In Australia and New Zealand" when Core Signal only has the region. */
export function australiaLabel(scope: GrowthSummary['au_scope']): string {
  return scope === 'australia_new_zealand' ? 'In Australia and New Zealand' : 'In Australia'
}

/** The job ads now against 3 months before, as the backend compares them (TBC with Levi). */
const TREND_WORDS: Record<NonNullable<GrowthSummary['open_jobs_trend']>, string> = {
  up: 'up on 3 months ago',
  down: 'down on 3 months ago',
  flat: 'the same as 3 months ago',
}

/** "16, up on 3 months ago". */
export function jobsWords(numbers: GrowthSummary): string {
  const trend = numbers.open_jobs_trend ? `, ${TREND_WORDS[numbers.open_jobs_trend]}` : ''
  return `${formatNumber(numbers.open_jobs)}${trend}`
}

export interface GrowthFigure {
  label: string
  value: string
}

/**
 * The headcount in Australia, and against 12 months before when Core Signal has both (PLAN-V30
 * T2-4): "235 staff, up from 190 in 12 months". `where` goes after the count, like " in
 * Australia". Null without a count in Australia.
 */
export function australiaWords(numbers: GrowthNumbers, where = ''): string | null {
  const now = numbers.headcount_au
  if (now === null) {
    return null
  }
  const count = `${formatStaff(now)}${where}`
  const before = numbers.headcount_au_12m_ago ?? null
  if (before === null) {
    return count
  }
  if (now === before) {
    return `${count}, the same as 12 months ago`
  }
  return `${count}, ${now > before ? 'up' : 'down'} from ${formatNumber(before)} in 12 months`
}

/**
 * What the full part lists under its line: the headcount 12 months ago, in Australia (against 12
 * months before when known), and the job ads open now with their trend. The headcount now and the
 * change are in the line already.
 */
export function growthFigures(numbers: GrowthNumbers): GrowthFigure[] {
  const figures: GrowthFigure[] = []
  if (numbers.headcount_12m_ago !== null) {
    figures.push({ label: '12 months ago', value: formatStaff(numbers.headcount_12m_ago) })
  }
  const australia = australiaWords(numbers)
  if (australia !== null) {
    figures.push({ label: australiaLabel(numbers.au_scope), value: australia })
  }
  if (numbers.open_jobs !== null) {
    figures.push({ label: 'Job ads open', value: jobsWords(numbers) })
  }
  return figures
}

/**
 * Call prep's shorter line under the numbers: "240 staff 12 months ago · 235 staff in Australia,
 * up from 190 in 12 months · 16 job ads open, up on 3 months ago".
 */
export function growthBrief(numbers: GrowthNumbers): string {
  const parts: string[] = []
  if (numbers.headcount_12m_ago !== null) {
    parts.push(`${formatStaff(numbers.headcount_12m_ago)} 12 months ago`)
  }
  const where = australiaLabel(numbers.au_scope).replace(/^In /, ' in ')
  const australia = australiaWords(numbers, where)
  if (australia !== null) {
    parts.push(australia)
  }
  if (numbers.open_jobs !== null) {
    const trend = numbers.open_jobs_trend ? `, ${TREND_WORDS[numbers.open_jobs_trend]}` : ''
    parts.push(`${pluralise(numbers.open_jobs, 'job ad')} open${trend}`)
  }
  return parts.join(' · ')
}

/** One month's count in words: "Mar 2025: 231 staff". */
export function pointWords(point: MonthCount): string {
  return `${monthLabel(point.month)}: ${formatStaff(point.count)}`
}

/**
 * The line's months in order, oldest first, with any month the backend sent twice or couldn't
 * date left out. A line needs 2 months or more.
 */
export function linePoints(points: readonly MonthCount[]): MonthCount[] {
  const seen = new Set<number>()
  const kept: { point: MonthCount; at: number }[] = []
  for (const point of points) {
    const at = monthNumber(point.month)
    if (at === null || seen.has(at) || !Number.isFinite(point.count)) {
      continue
    }
    seen.add(at)
    kept.push({ point, at })
  }
  return kept.sort((a, b) => a.at - b.at).map(({ point }) => point)
}

/**
 * The counts the line's height spans. A change smaller than 30% of the biggest count never fills
 * the whole height, so a wobble of 2% looks like one and isn't drawn as a boom.
 */
export const MIN_SPAN_SHARE = 0.3

export function lineDomain(counts: readonly number[]): [number, number] {
  if (counts.length === 0) {
    return [0, 1]
  }
  const max = Math.max(...counts)
  const min = Math.min(...counts)
  const middle = (max + min) / 2
  const half = Math.max((max - min) / 2, (Math.abs(max) * MIN_SPAN_SHARE) / 2, 0.5)
  let low = middle - half
  let high = middle + half
  if (low < 0) {
    high -= low
    low = 0
  }
  return [low, high]
}

export interface LinePoint {
  /** 0 to 100, left to right. */
  x: number
  /** 0 to 100, top to bottom. */
  y: number
  point: MonthCount
}

/** Where each month sits, in per cent of the box: months by their real distance apart. */
export function lineLayout(points: readonly MonthCount[]): LinePoint[] {
  const oldest = points[0]
  const newest = points.at(-1)
  const first = oldest ? monthNumber(oldest.month) : null
  const last = newest ? monthNumber(newest.month) : null
  if (first === null || last === null || last <= first) {
    return []
  }
  const [low, high] = lineDomain(points.map((point) => point.count))
  return points.map((point) => {
    const at = monthNumber(point.month) ?? first
    return {
      x: ((at - first) / (last - first)) * 100,
      y: 100 - ((point.count - low) / (high - low)) * 100,
      point,
    }
  })
}

/** The SVG path through the points, in the 0 to 100 box. */
export function linePath(layout: readonly LinePoint[]): string {
  return layout
    .map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`)
    .join(' ')
}

/** The index of the month nearest a spot `share` of the way across (0 to 1). */
export function nearestPoint(layout: readonly LinePoint[], share: number): number {
  const x = Math.min(1, Math.max(0, share)) * 100
  let best = 0
  let gap = Infinity
  layout.forEach((point, index) => {
    const distance = Math.abs(point.x - x)
    if (distance < gap) {
      gap = distance
      best = index
    }
  })
  return best
}

export interface MonthTable {
  years: number[]
  /** One row a month, January first: each year's count, or null. */
  rows: { month: number; counts: (number | null)[] }[]
}

/** "Show the months": a row for each month and a column for each year, so 36 months fit in 12 rows. */
export function monthTable(points: readonly MonthCount[]): MonthTable {
  const byKey = new Map<string, number>()
  const years = new Set<number>()
  for (const point of points) {
    const parts = monthParts(point.month)
    if (!parts) continue
    years.add(parts.year)
    byKey.set(`${String(parts.year)}-${String(parts.month)}`, point.count)
  }
  const sorted = [...years].sort((a, b) => a - b)
  const rows = Array.from({ length: 12 }, (_, month) => ({
    month,
    counts: sorted.map((year) => byKey.get(`${String(year)}-${String(month)}`) ?? null),
  })).filter((row) => row.counts.some((count) => count !== null))
  return { years: sorted, rows }
}
