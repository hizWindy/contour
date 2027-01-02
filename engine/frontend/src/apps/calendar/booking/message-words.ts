/**
 * What the message at the foot of the page says for a booking on its way (PLAN-V41 T1-2, "Words on
 * screen"), one row for each place it can be. Plain data, so each row has its test. The message
 * itself is `message.tsx`.
 *
 * It says only what happened: "Booked" comes after the server's answer, and "It waits in Calendar"
 * only when the server kept the booking.
 */
import type { OnItsWay } from './way'
import {
  ALREADY_BOOKED,
  alreadyBooked,
  BOOKED_ALONE,
  BOOKED_AND_INVITED,
  BOOKED_NO_TEAMS_LINK,
  bookingWhat,
  CHECK_CALENDAR,
  CHECKING_TIME,
  FINISH,
  HUBSPOT_MOVED_TITLE,
  HUBSPOT_TITLE,
  MOVED_ALONE,
  MOVED_AND_TOLD,
  MOVED_NO_TEAMS_LINK,
  moveWasNotSent,
  movingWhat,
  NO_TEAMS_LINK,
  NOT_BOOKED_YET,
  NOT_CONFIRMED_YET,
  NOT_MOVED_YET,
  OPEN,
  OPEN_CALENDAR,
  OPEN_IN_OUTLOOK,
  SENDING_IT,
  SHOW_IT,
  TRY_AGAIN,
  UNDO,
  WAITS_IN_CALENDAR,
  wasNotSent,
} from './words'

/** What its button does. */
export type Act = 'undo' | 'again' | 'look' | 'finish' | 'open' | 'calendar' | 'show' | 'outlook'

const ACT_WORDS: Readonly<Record<Act, string>> = {
  undo: UNDO,
  again: TRY_AGAIN,
  look: CHECK_CALENDAR,
  finish: FINISH,
  open: OPEN,
  calendar: OPEN_CALENDAR,
  show: SHOW_IT,
  outlook: OPEN_IN_OUTLOOK,
}

export function labelOf(act: Act): string {
  return ACT_WORDS[act]
}

export interface Message {
  /** Good news has a tick, and a booking that isn't done yet the sign of one to look at. */
  tone: 'plain' | 'success' | 'warning'
  title: string
  /** Under the title, a line each. */
  lines: string[]
  /** Null: it has no button. */
  act: Act | null
  /** A second button, quieter: the way out when the first one may never work (T1-6). */
  also?: Act
  /** Where "Open in Outlook" leads, in a new tab: the meeting's own page there. */
  href?: string
  /** It stays until it is used, or until the booking moves on. False: it goes by itself. */
  stays: boolean
  /** How long it is there when it goes by itself (ms). Left out: as long as any good news. */
  lastsMs?: number
  /** A swipe may take it away: nothing is lost with it. */
  letsGo: boolean
}

function lines(...given: (string | null)[]): string[] {
  return given.filter((line): line is string => Boolean(line))
}

/** "Tue 5 Jan" and "10:00 am" each stay on one line, however narrow the message is. */
export function keepTimes(words: string): string {
  return words
    .replace(/\b([A-Z][a-z]{2}) (\d{1,2}) ([A-Z][a-z]{2})\b/g, '$1\u00a0$2\u00a0$3')
    .replace(/(\d) (am|pm)\b/g, '$1\u00a0$2')
}

/** A sentence to read, with a button: as long as the "done" notice of a task (DESIGN.md). */
const TO_READ_MS = 10_000

/** "Northwind, Tue 5 Jan, 10:00 am". */
function whoAndWhen(way: OnItsWay): string | null {
  return lines(way.name, way.when).join(', ') || null
}

/** With a guest or without one: an invite is only ever said when one went out. */
function doneWords(moving: boolean, guest: boolean): string {
  if (moving) return guest ? MOVED_AND_TOLD : MOVED_ALONE
  return guest ? BOOKED_AND_INVITED : BOOKED_ALONE
}

/**
 * The same, for one that Outlook gave no Teams link (PLAN-V41 T2-8, choice 23): it waits, with the
 * way to add one. With nothing to press it goes by itself, and the brief says it too.
 */
function withoutLink(done: Message, { booking, moving, repeated }: OnItsWay): Message {
  const href = booking?.outlook_link ?? undefined
  const act = href === undefined ? done.act : 'outlook'
  return {
    ...done,
    tone: 'warning',
    title: repeated ? done.title : moving ? MOVED_NO_TEAMS_LINK : BOOKED_NO_TEAMS_LINK,
    lines: repeated ? [NO_TEAMS_LINK] : done.lines,
    act,
    href,
    stays: act !== null,
  }
}

/**
 * `onCalendar`: the page under it is Calendar already, so it needs no way there. `isShown`: its day
 * is on the screen there too. Else the meeting can't be seen, and "Show it" goes to its day.
 */
export function messageOf(way: OnItsWay, onCalendar: boolean, isShown = true): Message {
  const { moving } = way
  const going = {
    tone: 'plain',
    title: moving ? movingWhat(way.name, way.when) : bookingWhat(way.name, way.when),
    stays: true,
    letsGo: false,
  } as const
  const notDone = { tone: 'warning', stays: true } as const
  switch (way.phase) {
    case 'holding':
      return { ...going, lines: lines(way.clash), act: 'undo' }
    case 'checking':
      return { ...going, lines: [CHECKING_TIME], act: 'undo' }
    case 'sending':
      return { ...going, lines: lines(way.clash, SENDING_IT), act: null }
    case 'unsure':
      return {
        ...notDone,
        title: NOT_CONFIRMED_YET,
        lines: lines(whoAndWhen(way), way.why, way.kept ? WAITS_IN_CALENDAR : null),
        act: 'again',
        also: 'look',
        letsGo: way.kept,
      }
    case 'finish':
      return {
        ...notDone,
        title: moving ? HUBSPOT_MOVED_TITLE : HUBSPOT_TITLE,
        lines: lines(whoAndWhen(way), way.why),
        act: 'finish',
        letsGo: true,
      }
    case 'fix':
      return {
        ...notDone,
        title: moving ? NOT_MOVED_YET : NOT_BOOKED_YET,
        lines: lines(whoAndWhen(way), way.why),
        act: 'open',
        letsGo: false,
      }
    case 'unsent':
      return {
        ...notDone,
        title: moving ? moveWasNotSent(way.name) : wasNotSent(way.name),
        lines: [],
        act: 'open',
        letsGo: true,
      }
    case 'already':
      return {
        ...notDone,
        title: ALREADY_BOOKED,
        // The server's sentence says which meeting stands, and its time, but not always with whom.
        lines: lines(way.name, way.why),
        act: onCalendar ? null : 'calendar',
        stays: false,
        lastsMs: TO_READ_MS,
        letsGo: true,
      }
    case 'booked': {
      const { booking } = way
      // The same key again: it was booked the first time, and nothing new went out.
      const before = way.repeated && booking !== null ? alreadyBooked(booking) : null
      const done: Message = {
        tone: 'success',
        title: before ?? doneWords(moving, Boolean(booking?.contact)),
        // A clash that came late may have shown for only a moment: it stays to the end.
        lines: before === null ? lines(whoAndWhen(way), way.clash) : [],
        act: !onCalendar ? 'calendar' : isShown ? null : 'show',
        stays: false,
        ...(onCalendar && !isShown ? { lastsMs: TO_READ_MS } : {}),
        letsGo: true,
      }
      return booking?.link_missing ? withoutLink(done, way) : done
    }
  }
}
