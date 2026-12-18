/**
 * Where the meeting's week is for the person looking, in words (PLAN-V38 choices 15 and 41), from
 * `GET /strategy-meeting/now`: the Now tile on Key projects, the tiles on Status updates and
 * Actions, Home's card and the menu's count all say the same. Plain data, no screen, so each case
 * is tested on its own (`now-words.test.ts`).
 *
 * - **The day before:** "Your updates for tomorrow · 2 to check", then "Team: 4 of 6 ready.", with
 *   "Update now". Someone with no project on the list gets the meeting's own line.
 * - **On the day:** "Strategy meeting today, 9:00 am · 12 of 18 ready". "Start meeting" comes with
 *   Part 4, which starts it.
 * - **After, until sent** (the Run tick only): "Minutes ready to send".
 * - **Otherwise:** "3 actions are yours this week".
 *
 * Home's card says when the meeting is above its line, so the line never says it again: on the day
 * it is "12 of 18 ready", and the rest of the week has no "Next meeting: …" under it.
 *
 * The phone Home's row has no card around it, so its status line (`nowStatus`) says when first:
 * "Today, 9:00 am · **12 of 18 ready**".
 *
 * The meeting's time is Melbourne's, as every time in the app is and as Today's item says it.
 * Counts only, from Contour HQ's own tables: nothing here asks AI or HubSpot.
 */
import type { StrategyNow } from '@/api/hooks/strategy-meeting'
import { formatTime, melbourneDate, pluralise } from '@/lib/format'
import { centsToDecimal, formatMoney } from '@/lib/money'
import { NOTHING_NEW } from '@/shell/status-facts'
import { dayWords, readyWords } from './kit/words'
import { ACTIONS_PATH, MINUTES_PATH, STRATEGY_MEETING_PATH, UPDATES_PATH } from './names'

export const NEXT_MEETING = 'Next meeting'
export const ON_NOW = 'On now'
export const NO_KEY_PROJECTS = 'No key projects yet'
export const NONE_YET = 'None yet'
export const UPDATE_NOW = 'Update now'
export const OPEN_STATUS_UPDATES = 'Open Status updates'
export const OPEN_MINUTES = 'Open Minutes'
export const OPEN_ACTIONS = 'Open Actions'
export const YOURS_THIS_WEEK = 'Yours this week'
export const NOW_FAILED = "Where the meeting's week is couldn't be loaded right now."
export const LOADING_NOW = "Loading where the meeting's week is."
export const YOUR_UPDATES_FOR_TOMORROW = 'Your updates for tomorrow'
export const MINUTES_READY = 'Minutes ready to send'

/** The day after `day` (YYYY-MM-DD), as the API writes a day. */
export function nextDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  if (year === undefined || month === undefined || date === undefined) return ''
  return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10)
}

type When = 'open' | 'today' | 'tomorrow' | 'later'

function whenOf(now: StrategyNow, today: string): When {
  if (now.meeting_open) return 'open'
  if (now.meeting_on === today) return 'today'
  if (now.meeting_on === nextDay(today)) return 'tomorrow'
  return 'later'
}

/**
 * When the next meeting is, for Home's card: "On now", "Today, 9:00 am", "Tomorrow, 9:00 am" or
 * "Tue 22 Dec, 9:00 am". `today` is Melbourne's day.
 */
export function meetingWhen(now: StrategyNow, today: string = melbourneDate()): string {
  const time = formatTime(now.meeting_at)
  switch (whenOf(now, today)) {
    case 'open':
      return ON_NOW
    case 'today':
      return `Today, ${time}`
    case 'tomorrow':
      return `Tomorrow, ${time}`
    case 'later':
      return `${dayWords(now.meeting_on, today)}, ${time}`
  }
}

/**
 * The meeting as a tile names it: "Strategy meeting now", "Strategy meeting today, 9:00 am",
 * "Strategy meeting tomorrow, 9:00 am" or "Strategy meeting on Tue 22 Dec, 9:00 am".
 */
export function meetingTitle(now: StrategyNow, today: string = melbourneDate()): string {
  const time = formatTime(now.meeting_at)
  switch (whenOf(now, today)) {
    case 'open':
      return 'Strategy meeting now'
    case 'today':
      return `Strategy meeting today, ${time}`
    case 'tomorrow':
      return `Strategy meeting tomorrow, ${time}`
    case 'later':
      return `Strategy meeting on ${dayWords(now.meeting_on, today)}, ${time}`
  }
}

/** "Team: 4 of 6 ready.", or nothing while nobody owns a project on the list. */
function teamWords(now: StrategyNow): string | null {
  return now.people > 0 ? `Team: ${readyWords(now.people_ready, now.people)}.` : null
}

/** "12 of 18 ready", or "No key projects yet" before the list has any. */
export function listReady(now: StrategyNow): string {
  return now.projects > 0 ? readyWords(now.ready, now.projects) : NO_KEY_PROJECTS
}

/** Home's card: "12 of 18 ready", or "None yet" before the list has a key project. */
export function keyProjectsReady(now: StrategyNow): string {
  return now.projects > 0 ? readyWords(now.ready, now.projects) : NONE_YET
}

/**
 * "A$3.3M": this quarter's key projects, BD and CR, from whole cents, as Key projects' tile adds
 * them up (Part 7), with the app's one cents helper: exact, never through a floating point number.
 */
export function quarterMoney(cents: number): string {
  return formatMoney(centsToDecimal(cents), {
    currency: 'AUD',
    compact: true,
    decimals: 0,
  })
}

/** "is yours this week" after one action, "are yours this week" after none or many. */
function yoursTail(count: number): string {
  return `${count === 1 ? 'is' : 'are'} yours this week`
}

/** "3 actions are yours this week", "1 action is yours this week", "No actions are yours this week". */
export function actionsThisWeek(count: number): string {
  if (count === 0) return `No actions ${yoursTail(count)}`
  return `${pluralise(count, 'action')} ${yoursTail(count)}`
}

/** "2 updates to check": the menu's count, as a screen reader hears it after the page's name. */
export function toCheckWords(count: number): string {
  return `${pluralise(count, 'update')} to check`
}

/** A tile's words: its quiet label, its big words and the line under them. */
export interface TileWords {
  title: string
  figure: string
  line: string | null
}

/** My open actions due this week, Monday to Sunday: "3 actions", then when the next meeting is. */
export function yoursThisWeek(now: StrategyNow, today: string = melbourneDate()): TileWords {
  const count = now.my_actions_this_week
  return {
    title: YOURS_THIS_WEEK,
    figure: count === 0 ? 'No actions' : pluralise(count, 'action'),
    line: `${NEXT_MEETING}: ${meetingWhen(now, today)}.`,
  }
}

/** Who is ready for the meeting: "12 of 18 ready", then what ready means. */
export function readiness(now: StrategyNow, today: string = melbourneDate()): TileWords {
  return { title: meetingTitle(now, today), figure: listReady(now), line: now.ready_words }
}

/** My updates for tomorrow: "2 to check", or "1 of 2 ready" once nothing waits for my check. */
function mineFigure(now: StrategyNow): string {
  return now.to_check > 0
    ? `${String(now.to_check)} to check`
    : readyWords(now.mine_ready, now.mine)
}

/** The Now tile, and Home's line: what is live in the meeting's week for me. */
export interface NowWords extends TileWords {
  /** The page that holds the work. */
  to: string
  /** The link's words. "Update now" only for someone who may save an update. */
  go: string | null
  /**
   * One sentence, for Home's card: "Your updates for tomorrow · 2 to check". The card says when
   * the meeting is just above it, so this never says the time again: on the day it is only
   * "12 of 18 ready".
   */
  sentence: string
  /** The line under Home's sentence: the tile's line, but never "Next meeting: …" again. */
  homeLine: string | null
}

/**
 * The Now tile's words for this person on this day. `canWrite`: they may save an update (not a
 * Viewer). `today` is Melbourne's day.
 */
export function nowWords(
  now: StrategyNow,
  { canWrite, today = melbourneDate() }: { canWrite: boolean; today?: string },
): NowWords {
  const team = teamWords(now)
  switch (now.phase) {
    case 'day_before': {
      if (now.mine === 0) {
        // Nothing of mine on the list: the meeting's own line, as on the day.
        const title = meetingTitle(now, today)
        const figure = listReady(now)
        return {
          title,
          figure,
          line: team,
          to: UPDATES_PATH,
          go: OPEN_STATUS_UPDATES,
          sentence: figure,
          homeLine: team,
        }
      }
      const title = YOUR_UPDATES_FOR_TOMORROW
      const figure = mineFigure(now)
      return {
        title,
        figure,
        line: team,
        to: UPDATES_PATH,
        go: canWrite ? UPDATE_NOW : OPEN_STATUS_UPDATES,
        sentence: `${title} · ${figure}`,
        homeLine: team,
      }
    }
    case 'day': {
      const title = meetingTitle(now, today)
      const figure = listReady(now)
      return {
        title,
        figure,
        line: team,
        to: STRATEGY_MEETING_PATH,
        go: null,
        sentence: figure,
        homeLine: team,
      }
    }
    case 'after':
      return {
        title: 'Minutes',
        figure: 'Ready to send',
        line: null,
        to: MINUTES_PATH,
        go: OPEN_MINUTES,
        sentence: MINUTES_READY,
        homeLine: null,
      }
    case 'otherwise':
      // The Actions tile keeps "Next meeting: …" under its count; Home says it above the row.
      return {
        ...yoursThisWeek(now, today),
        to: ACTIONS_PATH,
        go: OPEN_ACTIONS,
        sentence: actionsThisWeek(now.my_actions_this_week),
        homeLine: null,
      }
  }
}

/**
 * The phone Home's status line (PLAN-V33 choice 33): words before a " · ", the count in bold, then
 * the words after it. A line with nothing bold has its words in `tail`.
 */
export interface NowStatus {
  /** Whose updates, or when the meeting is: "Your updates for tomorrow", "Today, 9:00 am". */
  lead: string | null
  /** The count, in bold: "2 to check", "12 of 18 ready", "3 actions". */
  strong: string | null
  /** The words after it, or the whole line when nothing is bold: "are yours this week". */
  tail: string | null
}

/**
 * The Strategy meeting's status line on the phone Home's "Your work": Home's sentence, with its
 * count in bold, from the same read. The row has no card around it to say when the meeting is, so
 * the meeting's own line says it first.
 *
 * - **The day before,** with a project of mine on the list: "Your updates for tomorrow · **2 to
 *   check**".
 * - **The day before** for someone with none, **and on the day:** "Tomorrow, 9:00 am · **12 of 18
 *   ready**", "Today, 9:00 am · …" or "On now · …", or "… · No key projects yet".
 * - **After, until sent:** "Minutes ready to send".
 * - **Otherwise:** "**3 actions** are yours this week", or "Nothing new" with none, as every
 *   status line says with nothing above 0.
 */
export function nowStatus(now: StrategyNow, today: string = melbourneDate()): NowStatus {
  switch (now.phase) {
    case 'day_before':
    case 'day': {
      if (now.phase === 'day_before' && now.mine > 0) {
        return { lead: YOUR_UPDATES_FOR_TOMORROW, strong: mineFigure(now), tail: null }
      }
      const lead = meetingWhen(now, today)
      return now.projects > 0
        ? { lead, strong: readyWords(now.ready, now.projects), tail: null }
        : { lead, strong: null, tail: NO_KEY_PROJECTS }
    }
    case 'after':
      return { lead: null, strong: null, tail: MINUTES_READY }
    case 'otherwise': {
      const count = now.my_actions_this_week
      return count > 0
        ? { lead: null, strong: pluralise(count, 'action'), tail: yoursTail(count) }
        : { lead: null, strong: null, tail: NOTHING_NEW }
    }
  }
}
