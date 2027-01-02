/**
 * The words of What we promised (PLAN-V41 T3-3, choice 35). The plan's own are "2 promises",
 * "Looks done", the three buttons, and the server's "From your call on 11 Dec". The rest is a
 * first draft, Al-khair's to change at his look (TBC).
 */
import type { ClientPromise } from '@/api/hooks/promises'
import { formatNumber, formatShortDate, melbourneDate, pluralise } from '@/lib/format'

export const WHAT_WE_PROMISED = 'What we promised'

/** A meeting's row: "2 promises". */
export function promisesWords(count: number): string {
  return pluralise(count, 'promise')
}

export const DONE = 'Done'
export const MAKE_TASK = 'Make it a task'
export const NOT_A_PROMISE = 'Not a promise'
export const UNDO = 'Undo'

/** Its task in HubSpot is closed: Done takes it off the list. */
export const LOOKS_DONE = 'Looks done'
/** It has one that is still open, so there is no "Make it a task". */
export const IN_TASKS = 'In HubSpot tasks'

/** The day it names: "By 18 Dec", or once it has passed "Late, was due 11 Dec". Null: no day. */
export function dueWords(
  promise: Pick<ClientPromise, 'due_on' | 'late'>,
  today: string = melbourneDate(),
): string | null {
  if (promise.due_on === null) return null
  const day = formatShortDate(promise.due_on, today)
  return promise.late ? `Late, was due ${day}` : `By ${day}`
}

/** The brief shows 3 at most: "And 2 more." */
export function moreWords(left: number): string {
  return `And ${formatNumber(left)} more.`
}

export const LOADING = 'Loading what we promised.'
export const LOAD_FAILED = "What we promised couldn't be loaded."
export const TRY_AGAIN = 'Try again'

/** A company whose name our copy of HubSpot doesn't have. */
export const THIS_COMPANY = 'This company'

/** The brief's last line, when its promises came from AI. Else "No AI wrote this." stays true. */
export const REST_IS_SAVED_DATA = 'The rest is built from saved data. No AI wrote it.'

// --- At once, with Undo ------------------------------------------------------------------------

/** "Done: Send the revised floor plan", or "Not a promise: ...". */
export function decidedWords(
  state: 'done' | 'not_a_promise',
  promise: Pick<ClientPromise, 'words'>,
): string {
  return `${state === 'done' ? DONE : NOT_A_PROMISE}: ${promise.words}`
}

/** Done ticks nothing in HubSpot, so a task that is still open there says so. */
export const TASK_STAYS = 'Its task in HubSpot stays open.'

/** After Undo. */
export const BACK_ON_LIST = 'Undone. The promise is back.'
/** The server said no: it is back on the list, and the toast says why. */
export const NOT_SAVED = 'Not saved. The promise is still on the list.'
/** An Undo the server refused: it goes again. */
export const NOT_BACK = 'Not undone. The promise is still off the list.'

// --- The task ----------------------------------------------------------------------------------

/**
 * What the task says under its subject: when it was promised, and the words that show it. Not the
 * server's "From your call ...", as the task may be for a teammate.
 */
export function taskNotes(
  promise: Pick<ClientPromise, 'source' | 'said_at' | 'quote'>,
  today: string = melbourneDate(),
): string {
  const where = promise.source === 'call' ? 'on a call' : 'in a meeting'
  const day = formatShortDate(promise.said_at, today)
  return `We promised this ${where} on ${day}: "${promise.quote}"`
}
