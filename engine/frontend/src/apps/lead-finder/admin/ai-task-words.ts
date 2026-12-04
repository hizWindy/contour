/**
 * The words of Admin's AI tasks (PLAN-V31 T1-5, choice 11; the plan's "Words on screen": "AI
 * tasks", "Think first", "Usual time", "Failures, last 30 days" and "Reset"). Plain words, sentence
 * case, no em dash. A model and an effort read as words here and in the other settings groups, so
 * "claude-sonnet-5-5" is "Claude Sonnet 5.5" and "xhigh" is "Extra high" everywhere on the page.
 */
import { formatNumber, pluralise } from '@/lib/format'

/** The group's name on Admin's Settings. */
export const AI_TASKS = 'AI tasks'

/** What the group does, said once under the card's title while it is open. */
export function aboutWords(days: number): string {
  return `A change saves at once and applies from the next request. Usual time and failures are from the last ${pluralise(days, 'day')}.`
}

// A row's parts, as the column names say them (from a laptop up) and above each field (below).
export const MODEL = 'Model'
export const EFFORT = 'Effort'
export const THINK_FIRST = 'Think first'
export const OUTPUT_LIMIT = 'Output limit'
export const USUAL_TIME = 'Usual time'
export const CHANGED = 'Changed'
export const DEFAULT = 'Default'
export const RESET = 'Reset'
export const UNDO = 'Undo'

export function failuresLabel(days: number): string {
  return `Failures, last ${pluralise(days, 'day')}`
}

/** A part of a row that a person changes. */
export type Part = 'model' | 'effort' | 'think_first' | 'output_limit'

const PART_WORDS: Readonly<Record<Part, string>> = {
  model: 'model',
  effort: 'effort',
  think_first: THINK_FIRST,
  output_limit: 'output limit',
}

/** A field's name for a screen reader, the row's name first: "Deal review: model". */
export function partName(task: string, part: Part): string {
  return `${task}: ${PART_WORDS[part]}`
}

/** The Reset button's name for a screen reader, so each row's is its own. */
export function resetName(task: string): string {
  return `${RESET} ${task}`
}

/** The toast after a change, with Undo. */
export function savedWords(task: string, part: Part): string {
  return `${partName(task, part)} saved.`
}

/** The toast after Reset, with Undo. */
export function resetWords(task: string): string {
  return `${task} is back to its defaults.`
}

/** The toast after Undo. */
export function undoneWords(task: string): string {
  return `Undone. ${task} is back as it was.`
}

/** A change the server refused, on its row: the server's own words after it. */
export function notSavedWords(message: string): string {
  return `Not saved. ${message}`
}

/** "Claude Sonnet 5.5" for claude-sonnet-5-5. Any other value shows as it is. */
export function modelWords(model: string): string {
  const match = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(model)
  if (!match) return model
  const [, family = '', major = '', minor = ''] = match
  return `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}.${minor}`
}

const EFFORT_WORDS: Readonly<Record<string, string>> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
}

/** "Extra high" for xhigh. An effort the page doesn't know shows as it is. */
export function effortWords(effort: string): string {
  return EFFORT_WORDS[effort] ?? effort
}

/** Under 5 timed requests, the server sends no usual time. */
export const NOT_ENOUGH_REQUESTS = 'Not enough requests yet'

/** How long one request usually takes: "About 20 seconds", "About 1 minute 55 seconds". */
export function usualTimeWords(ms: number | null): string {
  if (ms === null) return NOT_ENOUGH_REQUESTS
  const seconds = Math.round(ms / 1000)
  if (seconds < 1) return 'Under a second'
  if (seconds < 60) return `About ${pluralise(seconds, 'second')}`
  const minutes = pluralise(Math.floor(seconds / 60), 'minute')
  const rest = seconds % 60
  return rest === 0 ? `About ${minutes}` : `About ${minutes} ${pluralise(rest, 'second')}`
}

export const NO_REQUESTS = 'No requests'

/** The failures out of the requests, like "2 of 140". */
export function failuresWords(failures: number, requests: number): string {
  if (requests === 0) return NO_REQUESTS
  return `${formatNumber(failures)} of ${formatNumber(requests)}`
}

/** The output limit while it follows the effort: "Follows the effort: 32,000". */
export function followsWords(limit: number): string {
  return `Follows the effort: ${formatNumber(limit)}`
}

export const SET_A_LIMIT = 'Set a limit'
export const FOLLOW_THE_EFFORT = 'Follow the effort'

export function limitProblem(min: number, max: number): string {
  return `The output limit is a number from ${formatNumber(min)} to ${formatNumber(max)}.`
}

/**
 * A typed output limit as a whole number. The field forgives: "40000", "40,000", "40 000" and
 * "40k" are the same. Null when it can't be read as one.
 */
export function readLimit(text: string): number | null {
  const plain = text
    .trim()
    .toLowerCase()
    .replace(/[\s,_]/g, '')
  const match = /^(\d+(?:\.\d+)?)(k?)$/.exec(plain)
  if (!match) return null
  const value = Number(match[1]) * (match[2] === 'k' ? 1000 : 1)
  return Number.isSafeInteger(value) ? value : null
}

/** Plain data, so it says "Loading", without "AI": AI's own work never does (PLAN-V31 choice 15). */
export const LOADING = 'Loading the task settings.'
export const FAILED = "The AI tasks couldn't be loaded."
export const NONE = 'No AI tasks yet.'
export const NONE_NEXT = 'Each project lists its requests to Claude here.'

/** Under the AI tasks, when other groups have changes still to save. */
export function otherChangesWords(count: number): string {
  return `${pluralise(count, 'change')} in other groups, saved together.`
}
