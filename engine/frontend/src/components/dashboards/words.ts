/**
 * Reporting's words on screen (PLAN-V30 "Words on screen"; Reporting since PLAN-V31 choice 22), so
 * every report says them the same way. Sentence case, plain words, no em dash. A page may pass its own words where a piece
 * takes them as a prop.
 */

export const ANSWERS = 'This report answers'
export const TARGET = 'Target'
/** The pace line: where a number should be today, when time matters. */
export const PACE = 'Where we should be today'
export const NOT_KNOWN = 'Not known yet'
/** A number's target as its anchor, beside it: "12 of 16" (PLAN-V31 choice 31). */
export const OF = 'of'
/** A small win, once, with the On track mark (PLAN-V31 choice 31). */
export const TARGET_HIT = 'Target hit'
export const THIS_WEEK = 'This week'

export const FUNNEL_BARS = 'Each bar is how many reached the step.'
export const FUNNEL_CLICK = 'Click a step to see who stopped there.'
export const FUNNEL_HOW_TO_READ = `${FUNNEL_BARS} ${FUNNEL_CLICK}`
export const BIGGEST_DROP = 'Biggest drop'
export const SHOW_ALL = 'Show all'
/** A chart with no rows, in the serif voice of an empty state. */
export const NOTHING_YET = 'Nothing to show yet.'
/** The progress chart (PLAN-V35 T4-4): its two bars, its tick and its marks, in words. */
export const BUDGET_SPENT = 'Budget spent'
export const WORK_DONE = 'Work done'
/** Beside each bar of the progress chart: "80% spent", "60% done". */
export const SPENT = 'spent'
export const DONE = 'done'

/** Under a job's two bars: "Spent A$1M of A$1.25M." */
export function spentWords(money: string): string {
  return `Spent ${money}.`
}

export const WHOLE_BUDGET = 'The whole budget'
export const OVER_BUDGET = 'Over budget'
export const MONEY_AHEAD = 'Money ahead of the work'
/** The key of a chart: what each colour and mark means. */
export const KEY = 'Key'

export const DO_NEXT = 'Do next'
export const DO_NEXT_HINT =
  'Drafts go to the Assistant for you to check. Nothing is sent on its own.'
export const DO_NEXT_EMPTY = 'Nothing needs a next step right now.'

/** Names the tabs of a report's charts on one screen, for a screen reader (PLAN-V31 choice 28). */
export const CHARTS = 'Charts'

/** "See all 8": opens the whole list in a side panel (PLAN-V31 "Words on screen"). */
export function seeAllWords(count: number): string {
  return `See all ${count.toString()}`
}

export const SCOPE = 'Whose numbers'
export const WHOLE_TEAM = 'Whole team'
export const JUST_ME = 'Just me'
/** Why "Just me" can't be picked, for an account with no HubSpot user (PLAN-V23). */
export const NO_HUBSPOT_USER =
  'Just me needs your account linked to a HubSpot user. Ask your Platform admin.'

/** Names the reports' tabs for a screen reader: the tab they sit in (PLAN-V31 T3-1). */
export const REPORTING = 'Reporting'
export const OPENS_FIRST = 'opens first'
export const OPEN_FIRST_HINT = 'Open this report first'
export const OPENS_FIRST_HINT = 'This report opens first. Click again for Overview.'

/** "2 need a look", for a report's amber count. */
export function amberWords(count: number): string {
  return `${count.toString()} ${count === 1 ? 'needs' : 'need'} a look`
}

/** "Not yet" becomes "Not yet.", and "Yes!" stays as it is. */
export function verdictWords(verdict: string): string {
  const text = verdict.trim()
  return /[.!?]$/.test(text) ? text : `${text}.`
}
