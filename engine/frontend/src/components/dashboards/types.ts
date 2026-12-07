/**
 * What the Dashboards' shared pieces show (PLAN-V30 T3-3), as plain data. Each shape mirrors one
 * part of a dashboard's JSON (`GET /api/v1/dashboards/{module}`, PLAN-V30 T3-1 and T3-2), so a page
 * passes the server's objects straight in. Field names are the server's, in snake_case. The server
 * writes the sentences (the answer, the change, the meaning, the why of a row); the pieces only lay
 * them out. Numbers come with their words ready (`display: "38%"`), except money: money is a
 * Decimal string, and the `Money` component writes it, one way on every page (`A$1.01M`).
 *
 * Everything here is made-up in samples and tests: "Northwind", "Sample Logistics Pty Ltd",
 * "Jo Sample".
 */
import type { NextStepAction, NextStepKind } from '@/components/next-step/steps'
import type { Currency } from '@/lib/money'

/**
 * How a number stands against its target. Amber is only for `behind` and `needs_you`, and each
 * always shows with its word and its icon, never colour alone (DESIGN.md "Dashboards").
 */
export type DashStatus = 'on_track' | 'watch' | 'behind' | 'needs_you'

/** A count: `{ kind: "count", value: 12, display: "12" }`. */
export interface CountValue {
  kind: 'count'
  value: number
  display: string
}

/** A share, in per cent from 0 to 100: `{ kind: "percent", value: 38, display: "38%" }`. */
export interface PercentValue {
  kind: 'percent'
  value: number
  display: string
}

/** A ratio: `{ kind: "ratio", value: 1.2, display: "1.2x" }`. */
export interface RatioValue {
  kind: 'ratio'
  value: number
  display: string
}

/**
 * Money: `{ kind: "money", value: "1010000.00" }`, a Decimal string as everywhere on the site.
 * `Money` writes it short (`A$1.01M`). Without `currency` it is Australian dollars, since the
 * dashboards count HubSpot's deals and staff claims. A `display` the server adds is not shown.
 */
export interface MoneyValue {
  kind: 'money'
  value: string
  currency?: Currency
}

/** A number on a dashboard, of one of four kinds. */
export type DashValue = CountValue | PercentValue | RatioValue | MoneyValue

/** The change since the last period. */
export interface DashChange {
  /** Which way it went, for the arrow. */
  direction: 'up' | 'down' | 'flat'
  /** The words, written by the server: "Up 2 on the 30 days before". */
  words: string
}

/** Where a number should be by the end of its period. */
export interface KpiTarget {
  value: DashValue
  /** Words after the value, if any: "this quarter", "or more", "4 a rep, this month". */
  detail?: string | null
  /**
   * The whole line in the server's words, shown as it is: "Target 16: 4 a rep, 4 reps", or
   * "Target: none" for a count of problems. Left out: the card writes "Target", the value and the
   * detail (money always goes this way, through `Money`).
   */
  words?: string | null
}

/** One week of a KPI's trend, oldest first. */
export interface TrendPoint {
  /** The week, in words: "9 Nov" (the week's first day). */
  label: string
  /** The week's number. Money may come as a Decimal string; it is only drawn. */
  value: number | string
  /** The number in words: "5", "A$120K". Left out: the piece writes it. */
  display?: string | null
}

/** One KPI card (PLAN-V30 choices 3 to 5). */
export interface Kpi {
  /** Stable, for React and tests: "first_meetings". */
  key: string
  /** "First meetings booked". */
  name: string
  /** Today's number. Null while it isn't known. */
  value: DashValue | null
  /**
   * What the card says where there is no number, in the server's words: "None yet", "No target",
   * "Target reached". Left out: "Not known yet".
   */
  blank?: string | null
  /** Null when the target is blank: then no target line, no pace line and no status. */
  target: KpiTarget | null
  /** Where the number should be today, when time matters (a quarter's money). */
  pace?: DashValue | null
  change?: DashChange | null
  /** The last 8 weeks, oldest first. Fewer is fine; none hides the line. */
  trend?: TrendPoint[] | null
  /** The one-line meaning: "First meetings with new leads, last 30 days". */
  meaning: string
  /** Shown only with a target. */
  status?: DashStatus | null
  /**
   * Fewer is better, and the target is the most it should be ("Goal: 7 days or fewer"): nothing
   * counts up to it, so the card shows no "of 7" and no bar. The target line and the status say it.
   */
  fewerIsBetter?: boolean
  /** A note, if any: "Counts Contour's call logs only". */
  note?: string | null
  /**
   * The one number shown in the accent (PLAN-V31 choice 31): the furthest behind its target. At
   * most one on a page, and none when every number is on track. The page makes sure of it.
   */
  lit?: boolean
  /** What is left to reach the period's target, in the server's words: "4 to go", "A$120K to go". */
  toGo?: string | null
  /**
   * The target itself is reached: the card says "Target hit" with the On track mark. The page sets
   * it only the first time this number reaches it in its period (choice 31: once).
   */
  targetHit?: boolean
  /**
   * The card's main line, in the server's words, with its number kept beside it: "A$240K at risk in
   * 2 quiet deals" on Deals gone quiet (PLAN-V31 choice 30).
   */
  risk?: string | null
  /**
   * Words after the number, small and grey: "of 6", "in 4 variations", "done, 4 due" (PLAN-V35
   * T4-4, the Ops report). With them, the card doesn't add its own "of <target>".
   */
  detail?: string | null
  /** The list behind the number: the card's name is then a link (PLAN-V35 T4-4). */
  href?: string | null
}

/** Today's answer to the dashboard's question, written by the server's code (choice 4). */
export interface DashAnswer {
  /**
   * "Not yet", "Probably", "Mostly", "Yes". Null or empty when there is none: the headline number
   * has no target, so the answer is only the sentence.
   */
  verdict: string | null
  /** The rest: "12 of 16 first meetings booked. Leads stall after the first call." */
  sentence: string
}

/** One step of a funnel: "Called". */
export interface FunnelStep {
  key: string
  label: string
  /** How many reached this step. */
  count: number
  /** The share of this step that went on to the next, 0 to 100. Null on the last step. */
  went_on_pct?: number | null
  /** How many stopped at this step. Null on the last step. */
  stopped?: number | null
  /** The step with the biggest drop. When no step says so, the one with the lowest share is. */
  biggest_drop?: boolean
}

/** One row of horizontal bars: a rep, a stage, a week. */
export interface BarRow {
  key: string
  label: string
  value: DashValue
  /**
   * A part of the value, drawn solid while the whole is an outline: how much of a stage's deals
   * counts in the forecast.
   */
  part?: DashValue | null
  /** A mark on the row: the rep's target, or last month's number. */
  marker?: DashValue | null
  /** Words under the bar: "3 of 4", "Counts A$200K", "2 gone quiet". */
  detail?: string | null
  /** Lit in the accent: you, in a team's chart. */
  highlight?: boolean
  /**
   * A page of the site that lists what the bar counts, for a chart whose bars aren't picked
   * (PLAN-V35 T2-5: a Claims bar opens Finance's list with the same filter; T4-4: an Ops bar opens
   * its jobs). The row is then a link, and can't be picked.
   */
  href?: string | null
}

/**
 * One job on the progress chart (PLAN-V35 T4-4, the Ops report): the share of its budget spent
 * beside the share of its work done, both from 0 to 100, though the money can pass 100.
 */
export interface ProgressRow {
  key: string
  label: string
  /** Under the name, like the site's address. */
  detail?: string | null
  /** The share of the budget spent, in per cent. Above 100: over budget. */
  spent: number
  /** The money in words: "A$1M of A$1.25M". */
  spentText: string
  /** The share of the work done, in per cent. */
  done: number
  /** The money runs ahead of the work. */
  ahead: boolean
  overBudget: boolean
  /** The row in one sentence, for a screen reader. */
  line: string
  /** The job's own page. Left out for someone who can't open it. */
  href?: string | null
}

/** What a "Do next" button does, for its icon: a next step's (`components/next-step/`). */
export type DoNextKind = NextStepKind

/**
 * One button on a "Do next" row: "Draft a follow-up". A next step's button (PLAN-V31 T4-2), so the
 * Deals list draws its own the same way.
 */
export type DoNextAction = NextStepAction

/** One row of "Do next". */
export interface DoNextItem {
  key: string
  /** The company, or the deal or claim the row is about: "Northwind". */
  name: string
  /** A page of the site for it, if any: "/companies?q=Northwind". */
  href?: string | null
  /** Why it is here: "Called 9 days ago, no meeting since." */
  why: string
  /** Small facts: "Sydney", "120 staff", "Jo Sample". */
  facts?: string[] | null
  /** Its one-click buttons, the most likely first. */
  actions: DoNextAction[]
}

/** A group of "Do next" rows: "Called, no meeting yet". */
export interface DoNextGroup {
  key: string
  title: string
  /** One button for the whole group: "Draft all 4". */
  bulk?: DoNextAction | null
  items: DoNextItem[]
  /** How many there are in all, when only the first are shown: the count beside the title. */
  total?: number | null
  /** One line under the title: "The 25 most urgent of 40." */
  note?: string | null
  /**
   * Shows how many beside the title (the default). Off for a group that always holds one row, like
   * the Overview's most urgent row from each dashboard, where "1" says nothing.
   */
  count?: boolean
}

/** Whose numbers a dashboard counts (PLAN-V30 choice 23). */
export type DashScope = 'team' | 'me'

/** One dashboard in the switcher, from `GET /api/v1/dashboards`. */
export interface DashModule {
  /** "overview", "bd", "sales", "claims", "card_coding", "ops". */
  key: string
  /** "BD pipeline". */
  label: string
  status?: DashStatus | null
  /** How many of its numbers are Behind or Need you. */
  amber?: number | null
}
