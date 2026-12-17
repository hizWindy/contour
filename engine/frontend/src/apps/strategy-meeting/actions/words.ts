/**
 * Actions' words (PLAN-V38 "Words on screen", choice 29), in one place. The prototype's words
 * come first. The server writes the tiles' lines, the tabs' lines, each row's date mark and where
 * it is from, and every answer to a change, so the page and the morning job never disagree. Every
 * word is Al-khair's to change at the look (A2).
 */
import { formatShortDate, melbourneDate, pluralise } from '@/lib/format'
import type { ActionTab, ActionView } from './queries'

/** The page's line: the server's own, with the same words while it loads. */
export const PAGE_LINE =
  'Everything agreed in strategy meetings. Each one is a HubSpot task, so ticking it here also ticks it on Tasks.'
export const LOADING = 'Loading the actions.'
export const LOAD_FAILED = "The actions couldn't be loaded right now."

/** Mine or Everyone. */
export const WHOSE = 'Whose actions'
export const MINE = 'Mine'
export const EVERYONE = 'Everyone'

/** "Mine · 3", "Everyone · 24". */
export function viewWords(name: string, count: number): string {
  return `${name} · ${String(count)}`
}

/** The three tabs. */
export const TABS_LABEL = 'Which actions'
export const TAB_NAMES: Readonly<Record<ActionTab, string>> = {
  now: 'To do now',
  later: 'Later',
  done: 'Done',
}

/** To do now's two parts. */
export const LATE = 'Late'
export const DUE_THIS_WEEK = 'Due this week'

/** "2 open". */
export function openWords(count: number): string {
  return `${String(count)} open`
}

/** A tab's line in a phone's box, short: "10 open", "5 done". Wider, the server's whole line. */
export function shortTabWords(tab: ActionTab, count: number): string {
  return tab === 'done' ? `${String(count)} done` : openWords(count)
}

/** The tiles' titles, and the numbers the server leaves to the page. */
export const LOOKS_DONE = 'Looks done'
export const DONE_ON_TIME = 'Done on time'
export const NOTHING_LATE = 'Nothing late'
/** Nothing is done, or past its day, yet: "26 of 32" has nothing to count. */
export const NONE_DUE_YET = 'None due yet'

/** "26 of 32". */
export function onTimeWords(onTime: number, of: number): string {
  return `${String(onTime)} of ${String(of)}`
}

/** A row's tick, for a screen reader: "Done: Send the engagement letter". */
export function tickLabel(what: string): string {
  return `Done: ${what}`
}

export const MARK_DONE = 'Mark done'
export const NOT_YET = 'Not yet'
export const CLOSE_THIS_ONE = 'Close this one'
export const UNDO = 'Undo'
/** Before AI's proof, on a row: "Looks done: Sam Sample's call note from Wed 16 Dec says ...". */
export const LOOKS_DONE_LEAD = 'Looks done:'
/** An action whose person's account is gone. */
export const NO_OWNER = 'No owner'

/**
 * A done action whose HubSpot task isn't made yet (ticked before the minutes went): the send makes
 * the task, then ticks it done. The page's own words, in place of the server's line for it, which
 * still says it is done in Contour HQ only (TBC: the backend's words to match).
 */
export const DONE_TASK_LATER =
  'When the minutes are sent, its HubSpot task is made and ticked done.'

/** A button's words with its action, for a screen reader: "Mark done: Send the engagement letter". */
export function withWhat(label: string, what: string): string {
  return `${label}: ${what}`
}

/** When a done or closed row was done, by Melbourne's day: "Ticked 16 Dec", "Closed 16 Dec". */
export function doneWhen(
  status: 'done' | 'closed',
  doneAt: string | null,
  today: string,
): string | null {
  if (!doneAt) return null
  return `${status === 'closed' ? 'Closed' : 'Ticked'} ${formatShortDate(melbourneDate(doneAt), today)}`
}

/** One action's change, as a toast names it at once. */
export type OneChange = 'done' | 'close' | 'reopen'

/** The toast's first line, at once: "Ticked: Send the engagement letter". The server's answer goes
 * under it, saying where the change was made. */
export function changedTitle(change: OneChange, what: string): string {
  const verb = { done: 'Ticked', close: 'Closed', reopen: 'Open again' }[change]
  return `${verb}: ${what}`
}

/** Several at once, while the server works through them: "Closing both.", "Marking 2 done.". */
export function manyAtOnce(change: 'done' | 'close', count: number): string {
  if (change === 'close') {
    if (count === 1) return 'Closing it.'
    return count === 2 ? 'Closing both.' : `Closing all ${String(count)}.`
  }
  return count === 1 ? 'Marking it done.' : `Marking ${String(count)} done.`
}

/**
 * Several at once as the server says them, for more than one request's worth (over 25): "Closed
 * all 30.", or "Marked 28 of 30 done. HubSpot didn't answer, ...". One request's own words come
 * from the server.
 */
export function manyWords(
  change: OneChange,
  good: number,
  asked: number,
  firstFailure: string | null,
): string {
  if (good === asked || firstFailure === null) {
    if (change === 'done') return asked === 1 ? 'Marked it done.' : `Marked ${String(good)} done.`
    if (change === 'close') {
      if (asked === 1) return 'Closed it.'
      return asked === 2 ? 'Closed both.' : `Closed all ${String(asked)}.`
    }
    return asked === 1 ? 'Opened it again.' : `Opened ${String(good)} again.`
  }
  const verb = { done: 'Marked', close: 'Closed', reopen: 'Opened' }[change]
  const tail = { done: ' done', close: '', reopen: ' again' }[change]
  return `${verb} ${String(good)} of ${String(asked)}${tail}. ${firstFailure}`
}

/** The confirm before a tile's button changes several at once (a person always confirms). */
export function closeTitle(count: number): string {
  if (count === 1) return 'Close the replaced action?'
  return count === 2
    ? 'Close both replaced actions?'
    : `Close all ${String(count)} replaced actions?`
}
export function markTitle(count: number): string {
  return count === 1 ? 'Mark this action done?' : `Mark these ${String(count)} actions done?`
}
export function closeLine(count: number): string {
  return count === 1
    ? 'A newer action replaces it. Closing it closes its HubSpot task too. You can Undo it after.'
    : 'A newer action replaces each one. Closing them closes their HubSpot tasks too. You can Undo it after.'
}
export function markLine(count: number): string {
  return count === 1
    ? 'AI found proof it was done. Marking it done ticks its HubSpot task too. You can Undo it after.'
    : 'AI found proof each one was done. Marking them done ticks their HubSpot tasks too. You can Undo it after.'
}
export const CANCEL = 'Cancel'
/** The confirm's list, for a screen reader. */
export const TO_CLOSE = 'The actions to close'
export const TO_MARK = 'The actions to mark done'

/** Over what a change of several left as it was, in an Ochre box. */
export function leftTitle(count: number): string {
  return count === 1
    ? '1 action was left as it was'
    : `${pluralise(count, 'action')} were left as they were`
}
export const HIDE_THIS = 'Hide this'

/** A tab with no rows, in the serif voice. `since` is the Done tab's first day. */
export function emptyWords(
  tab: ActionTab,
  view: ActionView,
  since: string | null,
  today: string,
): { title: string; line: string } {
  const mine = view === 'mine'
  if (tab === 'now') {
    return {
      title: 'Nothing to do now.',
      line: mine
        ? 'None of your actions is late or due by Sunday.'
        : 'No action is late or due by Sunday.',
    }
  }
  if (tab === 'later') {
    return {
      title: 'Nothing for later.',
      line: mine
        ? 'None of your actions is due after this week.'
        : 'No action is due after this week.',
    }
  }
  const day = since ? ` since ${formatShortDate(since, today)}` : ''
  return {
    title: 'Nothing done yet.',
    line: mine
      ? `None of your actions was ticked or closed${day}.`
      : `No action was ticked or closed${day}.`,
  }
}
/** Mine has none open, but the team has: one click to see theirs. */
export const SHOW_EVERYONE = "Show everyone's"

/** No meeting has agreed an action yet: the page has nothing else to show. */
export const NO_ACTIONS = 'No actions yet.'
export const NO_ACTIONS_LINE =
  'Actions come from strategy meetings. Each one agreed in a meeting shows here with its owner and its date, and goes to HubSpot as a task.'

/** A Viewer reads every action, and changes none. */
export const VIEW_ONLY = 'View only. You can see every action, but not tick or close one.'
/** Under Everyone, without the Run tick: why only some rows have a tick (TBC at the look). */
export const OWN_ONLY = "You can tick your own actions. Whoever runs the meeting can tick anyone's."

/** More rows than one read holds: "Showing the first 200 of 240.". */
export function firstOf(shown: number, total: number): string {
  return `Showing the first ${String(shown)} of ${String(total)}.`
}
