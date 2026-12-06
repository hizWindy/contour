/**
 * Runs and cost's pure parts (PLAN-V13 T1-8): the three stats (this round, this month, cost per
 * good lead), the days each one charts, and the words for a day. Days are Melbourne days, as the
 * backend counts them.
 *
 * Test spend (PLAN-V34 choice 3): a test set run's or a reset run's cost. Every total keeps it,
 * because it was spent. Cost per good lead leaves it out, with those runs' good leads, so it stays
 * fair: the day's cost less its test spend, over the good leads of the runs that aren't test spend.
 */
import type { LeadFinderRound, Run, RunSummary } from '@/api/types'
import { melbourneDate } from '@/lib/format'
import { parseMoney } from '@/lib/money'
import { costPerGoodLead, goodLeads } from '../good-leads-data'

export type StatId = 'round' | 'month' | 'per-good'

export interface Day {
  date: string // YYYY-MM-DD, a Melbourne day
  cost: number // US dollars, test spend included
  runs: number
  good: number // good leads from the runs made that day
  testCost: number // US dollars: the test set runs' and the reset runs' cost
  testRuns: number
  realGood: number // good leads from the runs that aren't test spend: cost per good lead's
}

export interface Stat {
  id: StatId
  label: string
  value: string | null // a money string, or null when it can't be worked out yet
  detail: string // one line under the number
  from: string // the first day the chart shows
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** With the round off, "this round" shows the last two weeks. */
const ROUND_OFF_DAYS = 14

function utc(date: string): Date {
  return new Date(`${date}T00:00:00Z`)
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addDays(date: string, days: number): string {
  return iso(new Date(utc(date).getTime() + days * 86_400_000))
}

export function monthStart(date: string): string {
  return `${date.slice(0, 8)}01`
}

/** Every day from `from` to `to`, both included. */
export function daysFrom(from: string, to: string): string[] {
  const days: string[] = []
  for (let day = from; day <= to && days.length < 400; day = addDays(day, 1)) days.push(day)
  return days
}

/** "Wed 11 Nov". */
export function dayWords(date: string): string {
  const day = utc(date)
  return `${WEEKDAYS[day.getUTCDay()] ?? ''} ${String(day.getUTCDate())} ${MONTHS[day.getUTCMonth()] ?? ''}`
}

function dollars(money: string): number {
  const micros = parseMoney(money)
  return micros === null ? 0 : Number(micros) / 1_000_000
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-AU')} ${count === 1 ? one : many}`
}

/**
 * Each day from `from` to `to`: its cost, test spend and runs from the summary, its good leads
 * from the runs.
 */
export function daysOf(summary: RunSummary, runs: readonly Run[], from: string, to: string): Day[] {
  const cost = new Map(summary.days.map((day) => [day.date, day]))
  const good = new Map<string, number>()
  const realGood = new Map<string, number>()
  for (const run of runs) {
    const day = melbourneDate(run.created_at)
    const count = goodLeads(run.counts)
    good.set(day, (good.get(day) ?? 0) + count)
    if (!run.test_spend) realGood.set(day, (realGood.get(day) ?? 0) + count)
  }
  return daysFrom(from, to).map((date) => ({
    date,
    cost: dollars(cost.get(date)?.cost_usd ?? '0'),
    runs: cost.get(date)?.runs ?? 0,
    good: good.get(date) ?? 0,
    testCost: dollars(cost.get(date)?.test_cost_usd ?? '0'),
    testRuns: cost.get(date)?.test_runs ?? 0,
    realGood: realGood.get(date) ?? 0,
  }))
}

type Summed = 'cost' | 'runs' | 'good' | 'testCost' | 'testRuns' | 'realGood'

function sum(days: readonly Day[], key: Summed): number {
  return days.reduce((total, day) => total + day[key], 0)
}

/** The cost that counts for cost per good lead: the day's, less its test spend. */
function realCost(day: Pick<Day, 'cost' | 'testCost'>): number {
  return Math.max(0, day.cost - day.testCost)
}

/** This month's test spend, for its line: what it cost (a money string) and how many runs. */
export function monthTestSpend(
  days: readonly Day[],
  today: string,
): { cost: string; runs: number } {
  const month = days.filter((day) => day.date >= monthStart(today))
  return { cost: sum(month, 'testCost').toFixed(2), runs: sum(month, 'testRuns') }
}

/** The three stats, from the round, the days and today. */
export function statsOf(
  round: LeadFinderRound | undefined,
  days: readonly Day[],
  today: string,
): Stat[] {
  const month = days.filter((day) => day.date >= monthStart(today))
  const monthCost = sum(month, 'cost')
  const monthGood = sum(month, 'good')
  const monthRealCost = realCost({ cost: monthCost, testCost: sum(month, 'testCost') })
  const monthRealGood = sum(month, 'realGood')
  const started = round?.round.started_at ? melbourneDate(round.round.started_at) : null
  const roundFrom = round?.enabled && started ? started : addDays(today, 1 - ROUND_OFF_DAYS)
  const roundState = round?.round
  return [
    {
      id: 'round',
      label: 'This round',
      value: roundState ? roundState.spent_usd : null,
      detail: roundState
        ? `${plural(roundState.good_leads, 'good lead')} of ${String(roundState.goal)}, ${plural(roundState.runs, 'city run')}`
        : 'The round is loading',
      from: roundFrom,
    },
    {
      id: 'month',
      label: 'This month',
      value: monthCost.toFixed(2),
      detail: `${plural(sum(month, 'runs'), 'run')}, ${plural(monthGood, 'good lead')}`,
      from: monthStart(today),
    },
    {
      id: 'per-good',
      label: 'Cost per good lead',
      value: costPerGoodLead(monthRealCost.toFixed(2), monthRealGood),
      detail:
        monthRealGood === 0
          ? 'No good lead yet this month'
          : `This month, ${plural(monthRealGood, 'good lead')}`,
      from: monthStart(today),
    },
  ]
}

/**
 * What a day's bar shows for a stat: its cost, or its cost per good lead (null with none), which
 * leaves out the test spend.
 */
export function barValue(day: Day, stat: StatId): number | null {
  if (stat !== 'per-good') return day.cost
  return day.realGood > 0 ? realCost(day) / day.realGood : null
}

/** A day in words, for the line under the chart and the tooltip. */
export function dayLine(day: Day, stat: StatId): string {
  const money = `US$${day.cost.toFixed(2)}`
  if (stat === 'per-good') {
    const counted = `US$${realCost(day).toFixed(2)}`
    const test = day.testCost > 0 ? `, without US$${day.testCost.toFixed(2)} of test spend` : ''
    if (day.realGood === 0) return `${dayWords(day.date)}: ${counted}, no good lead${test}.`
    return `${dayWords(day.date)}: US$${(realCost(day) / day.realGood).toFixed(2)} a good lead (${plural(day.realGood, 'good lead')}, ${counted}${test}).`
  }
  return `${dayWords(day.date)}: ${plural(day.runs, 'run')}, ${money}.`
}
