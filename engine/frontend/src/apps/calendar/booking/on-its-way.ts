/**
 * The bookings on their way (PLAN-V41 T1-2, choices 2 to 6): one store above the pages that owns a
 * booking from the press of "Book it" to its end. The card closes at the press, so nothing that
 * happens after it can live in the card: the 5 seconds, Undo, the check, the send, what the answer
 * meant, and what a spoken "send it" waits for. Several can be on their way at once.
 *
 * In order:
 *
 * 1. **The press** (`sendOff`). What was typed is kept in this browser with its send key
 *    (`unsent.ts`), and the message starts its 5 seconds (`message.tsx`).
 * 2. **The check.** Only the server's answer for exactly what was typed counts, and its times are
 *    the ones sent. Something to fix stops it at once. Not here after the 5 seconds: it waits up to
 *    10 more, then counts as something to fix. My calendar is read at that time too, and nothing
 *    waits for it: a clash the card hadn't shown is said beside Undo (PLAN-V41 T1-3, choice 7).
 * 3. **The send,** once, under the card's key. "Try again" sends the same booking again, so the
 *    server never books it twice.
 * 4. **The end,** one of four: booked; something to fix, so the card comes back; not confirmed;
 *    or in Outlook without HubSpot's half.
 *
 * - **Undo, and something to fix, bring the card back** with everything typed and the same key.
 *   The card is drawn by Calendar's part of the frame (`returned.tsx`), which is on every page.
 *   Undo does it on any page. Something to fix does it only on the page of the press, with nothing
 *   open over it and nobody typing. Anywhere else the message says it, with Open.
 * - **Only for the person who pressed.** A sign-out stops what hasn't gone, and takes the messages
 *   and the cards away. What was typed waits for that person to sign in again.
 * - **A page that closes** in the 5 seconds sends nothing. The next page offers it (`watchUnsent`).
 *   So does one that leaves with a card that came back still open, like for Microsoft's sign-in.
 * - **Not confirmed has a way out** (T1-6): Check Calendar lets go of the booking and shows its week,
 *   read from Outlook again. Until then its meeting can be neither moved nor cancelled.
 * - **One meeting is booked once** (T1-6), whatever the card: two tabs, or a card that wasn't sent
 *   and a new one, each have a key. Another card's press is held back while the meeting is being
 *   booked (`takenBy`), and once it is booked no older card for it is offered (`endOlder`). The
 *   server has the last word: "Already booked."
 *
 * The rules are plain functions in `way.ts`. This file keeps the time and the order.
 */
import { QueryObserver, type QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { toApiProblem, type ApiProblem } from '@/api/client'
import type { SignIn } from '@/api/hooks/auth'
import {
  bookingDraftQueryOptions,
  bookingKeys,
  bookingsChanged,
  bookingsQueryOptions,
  clashQueryOptions,
  finishBooking,
  sendBooking,
  type Booking,
  type BookingDraft,
  type BookingSend,
  type ClashCheck,
} from '@/api/hooks/bookings'
import { queryKeys } from '@/api/query'
import { HOLD_MS, runHold, type HoldTimer } from '@/lib/hold'
import { isTyping } from '@/lib/is-typing'
import { changeDetail } from '@/lib/problems'
import { MAIN_ID } from '@/shell/in-frame'
import { safeZone } from '../time'
import { CALENDAR_PATH } from '../words'
import { checkCalendar } from './check-calendar'
import { allThen, clashAsk, clashWords, connectProblem } from './clash'
import { sayCancelled, sayWay, unsayWay, type MessageActs } from './message'
import { noteBooking, rememberNoteBooking, type NoteBooking } from './note-bookings'
import { ownThen } from './own-then'
import { guardPresses } from './press-guard'
import { isSameMeeting, meetingOf, type Meeting } from './same-meeting'
import { draftBody, type BookingFields, type BookingStart } from './start'
import {
  dropUnsent,
  endOffers,
  heldBy,
  keepUnsent,
  leaveUnsent,
  markKept,
  onUnsentElsewhere,
  takenElsewhere,
  takeUnsent,
  unsentOf,
  type Unsent,
} from './unsent'
import {
  endingOf,
  isDone,
  isUnderway,
  isWaiting,
  keptAfter,
  nameOf,
  reasonOf,
  refusalOf,
  saysNo,
  sendOf,
  waitsForOpen,
  whyNotReady,
  whyUnsure,
  type OnItsWay,
  type Phase,
} from './way'
import { wayToBooking } from './way-to-day'
import {
  ALREADY_BOOKED,
  BEING_BOOKED,
  BEING_BOOKED_HERE,
  bookedAlready,
  CANCELLED_TITLE,
  CANCELLED_WORDS,
  CHECK_LATE,
  CHECK_THE_CARD,
  NO_ANSWER_WORDS,
  NOT_BOOKED_YET,
  NOT_CONFIRMED_YET,
  NOT_MOVED_YET,
  OFFLINE_WORDS,
  unfinishedWords,
  WAITS_IN_CALENDAR,
} from './words'

/** How long a check that is late is still waited for, after the 5 seconds (choice 3). */
export const LATE_CHECK_MS = 10_000
/** A check that failed (no connection, say) is asked again this often while it is waited for. */
const CHECK_AGAIN_MS = 2_000
/** The server answers a booking within 2 minutes, or the website stops waiting (`api/client.ts`). */
const ANSWER_MS = 130_000
/** One that nobody knows the end of is looked for on my own list this often, for this long. */
export const ASK_AGAIN_MS = 10_000
export const ASK_FOR_MS = 120_000
/** Another tab leaves one that waits in this tab's message alone for this long. */
const SAID_HERE_MS = 60 * 60_000
/** A closed tab's booking is offered this long after its moment, so a slow tab is never beaten. */
const GRACE_MS = 2_000
/** A booked meeting stays here this long at most, until the week itself has it. */
const STAYS_MS = 60_000
/** A card that came back has left the screen by then, and is let go. */
const GONE_MS = 400

/** How a press ended, for what waits to hear (a spoken "send it"). */
export type BookingOutcome =
  /** Booked or moved. */
  | { kind: 'done'; booking: Booking; moved: boolean }
  /** Undo, or the page closing in the 5 seconds: nothing was sent. */
  | { kind: 'undone' }
  /** It didn't go through, or not all of it. The card or the message says these words too. */
  | { kind: 'trouble'; words: string }

/** What the card hands over as "Book it" is pressed. */
export interface Press {
  client: QueryClient
  start: BookingStart
  fields: BookingFields
  /** The card's own key, made as it opened. */
  sendKey: string
  /** The card's last check, for a name until the check for these very values is here. */
  last?: BookingDraft | null
  /** What the card said of a clash as it was pressed: it isn't said again. */
  clashSaid?: string | null
  /** Where the focus goes when a card that came back closes. */
  returnFocus?: () => HTMLElement | null
  holdMs?: number
}

/** A card that came back, for the frame to draw. */
export interface ReturnedCard {
  id: string
  /** Whose it is: null when sign-in is off. */
  by: string | null
  start: BookingStart
  open: boolean
  returnFocus: () => HTMLElement | null
}

/** One booking's own workings, beside what the screen sees of it (`way`). */
interface Run {
  way: OnItsWay
  client: QueryClient
  /** Who pressed: null when sign-in is off. */
  by: string | null
  /** The page of the press, and what was open over it then. */
  page: string | null
  under: ReadonlySet<Element>
  returnFocus: (() => HTMLElement | null) | null
  holdMs: number
  hold: HoldTimer | null
  /** When it was pressed, in this tab or in the one that kept it. */
  at: number
  /** Other tabs leave it alone until then, as this browser keeps it. */
  until: number
  stopCheck: () => void
  clashSaid: string | null
  stopClash: () => void
  /** What was sent: "Try again" sends exactly this. */
  send: BookingSend | null
  /** It went once, and nobody knows what became of it. */
  inDoubt: boolean
  message: string
  outcome: Promise<BookingOutcome>
  tell: (outcome: BookingOutcome) => void
  timer: number | undefined
}

/** The page on screen, as the frame's part says it. */
export interface Here {
  path: string
  /** What its address asks for: on Calendar, the days on the screen. */
  search: string
  navigate: (to: string, options?: { replace?: boolean }) => void
}

const runs = new Map<string, Run>()
let here: Here | null = null
let ways: readonly OnItsWay[] = []
let returned: readonly ReturnedCard[] = []
let made = 0
const listeners = new Set<() => void>()

/** What keeps Esc for itself, and what a card must not cover, while it is open. */
const OPEN_OVER = ['dialog', 'alertdialog', 'menu', 'listbox']
  .map((role) => `[role="${role}"]:not([data-state="closed"])`)
  .join(', ')

// --- What the screen reads --------------------------------------------------------------------------

function changed(): void {
  ways = [...runs.values()].map((run) => run.way)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Every booking on its way, for the week. */
export function useOnItsWay(): readonly OnItsWay[] {
  return useSyncExternalStore(subscribe, () => ways)
}

/** The one that fits, for the button it came from. */
export function useWay(fits: (way: OnItsWay) => boolean): OnItsWay | null {
  return useSyncExternalStore(subscribe, () => wayOf(fits))
}

export function useReturnedCards(): readonly ReturnedCard[] {
  return useSyncExternalStore(subscribe, () => returned)
}

/**
 * The same, outside React, as it stands at a press. One that is on its way comes first: beside it,
 * an older one that waits for Open would turn the button on.
 */
export function wayOf(fits: (way: OnItsWay) => boolean): OnItsWay | null {
  const those = ways.filter(fits)
  return those.find(isUnderway) ?? those.at(-1) ?? null
}

// --- Who and where ----------------------------------------------------------------------------------

/** Who is signed in. Null with sign-in off, and with nobody signed in. */
function signedInAs(client: QueryClient): string | null {
  const signIn = client.getQueryData<SignIn>(queryKeys.auth.me())
  return signIn?.state === 'signed_in' ? signIn.user.id : null
}

/** One page, whatever its tab or search says: as the frame counts pages (`app-frame.tsx`). */
function pageOf(path: string): string {
  return path.split('/').slice(0, 3).join('/')
}

/** The frame's part says which page is on screen, and how to go to another. Null: it left. */
export function setHere(next: Here | null): void {
  here = next
}

function onCalendar(): boolean {
  return here !== null && pageOf(here.path) === CALENDAR_PATH
}

/** In a box with words in it: a card that opened now would take the rest of them. */
function isWriting(): boolean {
  const at = document.activeElement
  if (at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) return at.value !== ''
  return at instanceof HTMLElement && at.isContentEditable && at.textContent !== ''
}

/** Only the page of the press, with nothing new open over it and nobody writing (choice 4). */
function canComeBack(run: Run): boolean {
  if (here === null || pageOf(here.path) !== run.page || isWriting()) return false
  return ![...document.querySelectorAll(OPEN_OVER)].some(
    (one) => !run.under.has(one) && !one.matches('[data-slot="voice-bar"]'),
  )
}

// --- One booking ------------------------------------------------------------------------------------

function isOn(run: Run): boolean {
  return runs.get(run.way.key) === run
}

/**
 * What a message's buttons do. Each acts only while the booking is still where its button was: a
 * double press, or a press on a message that is just leaving, does nothing more.
 */
function actsOf(run: Run): MessageActs {
  const from = (phases: readonly Phase[], act: () => void) => (): void => {
    if (isOn(run) && phases.includes(run.way.phase)) act()
  }
  return {
    undo: from(['holding', 'checking'], () => run.hold?.undo()),
    again: from(['unsure'], () => {
      post(run)
    }),
    look: from(['unsure'], () => {
      lookForIt(run)
    }),
    finish: from(['finish'], () => {
      finish(run)
    }),
    open: from(['fix', 'unsent'], () => {
      comeBack(run, run.way.why)
    }),
    calendar: () => {
      leaveTheMessage()
      unsayWay(run.message)
      // On Calendar it only changes the days, and Back leaves the page, as with its own arrows.
      here?.navigate(wayTo(run) ?? CALENDAR_PATH, { replace: onCalendar() })
    },
    // Swiped away. A booked one stays on the week until the week itself has it.
    gone: from(['unsure', 'finish', 'unsent'], () => {
      letGo(run)
    }),
  }
}

/** The address that shows its day on Calendar. Null: nobody knows it, or Calendar opens on it. */
function wayTo({ way: { booking } }: Run): string | null {
  return booking && wayToBooking(onCalendar() ? (here?.search ?? '') : '', booking, new Date())
}

/** Shows a booking as it is now: on the week, on its button and in its message. */
function show(run: Run, changes: Partial<OnItsWay>): void {
  run.way = { ...run.way, ...changes }
  changed()
  sayWay(run.message, run.way, {
    acts: actsOf(run),
    holdMs: run.holdMs,
    onCalendar: onCalendar(),
    isShown: wayTo(run) === null,
  })
}

/** Keeps it in this browser: other tabs leave it alone until `until`. */
function keep(run: Run, until: number, state: Unsent['state'] = 'going'): void {
  const { way, at, send: sent } = run
  const { key, start, fields, name, when, meeting } = way
  run.until = until
  keepUnsent(run.by, { key, start, fields, name, when, meeting, state, at, until, sent })
}

function stopReading(run: Run): void {
  run.stopCheck()
  run.stopClash()
}

/** Stops what runs, and takes it and its message away. What was typed stays where it is kept. */
function letGo(run: Run): void {
  run.hold?.stop()
  run.hold = null
  stopReading(run)
  window.clearTimeout(run.timer)
  if (isOn(run)) runs.delete(run.way.key)
  // The server keeps it. Only the message held back other cards for its meeting.
  if (run.way.phase === 'unsure' && run.way.kept) dropUnsent(run.by, run.way.key)
  unsayWay(run.message)
  // What waits to hear the end never waits for nothing. The first words told are the ones heard.
  run.tell(
    run.way.phase === 'sending'
      ? { kind: 'trouble', words: NOT_CONFIRMED_YET }
      : { kind: 'undone' },
  )
  changed()
  restIfDone()
}

function begin(
  press: Omit<Press, 'holdMs' | 'last'> & { by: string | null; holdMs: number },
  way: Pick<OnItsWay, 'phase' | 'name' | 'when'> & {
    meeting?: Meeting
    at?: number
    send?: BookingSend | null
  },
): Run {
  let tell: Run['tell'] = () => undefined
  const outcome = new Promise<BookingOutcome>((resolve) => {
    tell = resolve
  })
  const { client, fields, sendKey, by, holdMs } = press
  made += 1
  const run: Run = {
    way: {
      key: sendKey,
      // Of a card that came back, only what opened it first: the rest is the new press's own.
      start: { ...press.start, typed: null, sendKey: null, reason: null },
      fields,
      moving: Boolean(press.start.bookingId),
      meeting: way.meeting ?? meetingOf(press.start, fields),
      phase: way.phase,
      name: way.name,
      when: way.when,
      check: null,
      clash: null,
      booking: null,
      bookingId: press.start.bookingId ?? null,
      kept: false,
      repeated: false,
      why: null,
    },
    client,
    by,
    page: here === null ? null : pageOf(here.path),
    under: new Set(document.querySelectorAll(OPEN_OVER)),
    returnFocus: press.returnFocus ?? null,
    holdMs,
    hold: null,
    at: way.at ?? Date.now(),
    until: 0,
    stopCheck: () => undefined,
    clashSaid: press.clashSaid ?? null,
    stopClash: () => undefined,
    send: way.send ?? null,
    inDoubt: way.phase === 'unsure',
    message: `booking-${String(made)}`,
    outcome,
    tell,
    timer: undefined,
  }
  // The same card again, after an Undo or a fix: its last life is over.
  const before = runs.get(sendKey)
  if (before) letGo(before)
  runs.set(sendKey, run)
  watch(client)
  return run
}

/**
 * "Book it" was pressed: the booking is this store's from here, and its card closes. The promise
 * says how it ended. The second press of a double press gets the first one's.
 */
export function sendOff(press: Press): Promise<BookingOutcome> {
  const { client, fields, sendKey, last = null, holdMs = HOLD_MS } = press
  const already = runs.get(sendKey)
  if (already && isUnderway(already.way)) return already.outcome
  const run = begin(
    { ...press, by: signedInAs(client), holdMs },
    { phase: 'holding', name: nameOf(fields, last), when: null },
  )
  keep(run, Date.now() + holdMs)
  show(run, {})
  run.hold = runHold({
    ms: holdMs,
    send: () => {
      run.hold = null
      held(run)
    },
    onUndo: () => {
      undone(run)
    },
    stillSignedIn: () => isOn(run),
  })
  check(run)
  return run.outcome
}

/** Why a card can't be pressed. `booked`: there is nothing left to book. */
export interface Taken {
  words: string
  booked: boolean
}

/**
 * Why a card that is still open can't be pressed: another card books its meeting, in another tab
 * or in this one, or has booked it. Each card has its own key, and the client would get two
 * invites. `check`: the server's answer for what is on the card now. `before`: the note's booking
 * as the card opened. Null: go.
 */
export function takenBy(
  client: QueryClient,
  card: { start: BookingStart; fields: BookingFields; check: BookingDraft | null },
  sendKey: string,
  before: NoteBooking | null,
): Taken | null {
  const meeting = meetingOf(card.start, card.fields, card.check)
  // A move changes a meeting that is booked. Moved twice, it is still one.
  if (meeting.booking !== null) return null
  const booking = meeting.note === null ? null : noteBooking(meeting.note)
  if (booking !== null && booking.id !== before?.id) {
    return { words: bookedAlready(booking.when), booked: true }
  }
  const other = heldBy(signedInAs(client), sendKey, meeting)
  if (other === null) return null
  const going = other.here ? BEING_BOOKED_HERE : BEING_BOOKED
  return { words: other.inCalendar ? WAITS_IN_CALENDAR : going, booked: false }
}

/** Asks for the check of exactly what was typed. The card may have its answer already. */
function check(run: Run): void {
  const { start: from, fields } = run.way
  const observer = new QueryObserver(run.client, {
    ...bookingDraftQueryOptions(draftBody(from, fields)),
    refetchInterval: (query) => (query.state.status === 'error' ? CHECK_AGAIN_MS : false),
    refetchIntervalInBackground: true,
  })
  const look = ({ data, error }: { data: BookingDraft | undefined; error: unknown }): void => {
    if (!isOn(run) || !isWaiting(run.way)) return
    if (error && data === undefined) {
      const problem = toApiProblem(error)
      // Not found, or not allowed: asking again changes nothing. (A 401 is the sign-in's own.)
      if (saysNo(problem) && problem.status !== 401) toFix(run, reasonOf(problem))
      return
    }
    if (data === undefined || data === run.way.check) return
    const words = { name: nameOf(fields, data), when: data.when_label }
    const why = whyNotReady(data)
    if (why !== null) {
      // The message on another page says which meeting it is, and its time.
      run.way = { ...run.way, ...words }
      toFix(run, why || CHECK_THE_CARD)
      return
    }
    const meeting = meetingOf(from, fields, data)
    show(run, { check: data, meeting, ...words })
    // Other tabs know which meeting it is from now. (A tab that took it up meanwhile keeps it.)
    if (!takenElsewhere(run.by, run.way.key)) keep(run, run.until)
    if (run.way.phase === 'checking') {
      run.hold?.stop()
      run.hold = null
      post(run)
      return
    }
    lookAtCalendar(run, data)
  }
  const stop = observer.subscribe(look)
  run.stopCheck = stop
  look(observer.getCurrentResult())
  // Settled within the look above, so nobody listens any more.
  if (!isWaiting(run.way) || !isOn(run)) stop()
}

/**
 * Reads my calendar at the check's own time, while it can still be undone. After the send the
 * answer could be this very meeting. Nothing waits for it, and no answer says nothing but what this
 * browser knows by itself (`own-then.ts`).
 */
function lookAtCalendar(run: Run, check: BookingDraft): void {
  run.stopClash()
  const asked = draftBody(run.way.start, run.way.fields)
  const ask = clashAsk(asked, { asked, draft: check })
  if (ask === null) return
  const observer = new QueryObserver(run.client, clashQueryOptions(ask))
  const look = ({ data }: { data: ClashCheck | undefined }): void => {
    if (!isOn(run) || !isWaiting(run.way)) return
    const connect = connectProblem(data)
    if (connect !== null) {
      // No invite could go out, so it is said now and not after the send.
      toFix(run, connect.words)
      return
    }
    const own = ownThen(run.client, ways, { key: run.way.key, bookingId: run.way.bookingId })
    const words = clashWords(allThen(ask, data?.clashes ?? [], own), safeZone(check.time_zone))
    // Nothing of mine, and no answer yet: what was said stays.
    if (words === null && data === undefined) return
    if (words !== run.way.clash && words !== run.clashSaid) show(run, { clash: words })
  }
  run.stopClash = observer.subscribe(look)
  look(observer.getCurrentResult())
  // Settled within the look above, so nobody listens any more.
  if (!isWaiting(run.way) || !isOn(run)) run.stopClash()
}

/** The 5 seconds are over. */
function held(run: Run): void {
  if (run.way.check) {
    post(run)
    return
  }
  keep(run, Date.now() + LATE_CHECK_MS)
  show(run, { phase: 'checking' })
  run.hold = runHold({
    ms: LATE_CHECK_MS,
    send: () => {
      run.hold = null
      toFix(run, CHECK_LATE)
    },
    onUndo: () => {
      undone(run)
    },
    stillSignedIn: () => isOn(run),
  })
}

/** Sends it: the first time with the check's own times, and again with the very same booking. */
function post(run: Run): void {
  stopReading(run)
  // The computer slept, and another tab has offered this booking: that tab has it now.
  if (takenElsewhere(run.by, run.way.key)) {
    letGo(run)
    return
  }
  run.send ??= run.way.check ? sendOf(run.way, run.way.check) : null
  const { send } = run
  if (send === null) {
    toFix(run, CHECK_LATE)
    return
  }
  window.clearTimeout(run.timer)
  // Kept with what was sent: a tab that closes now can't say whether it was booked.
  keep(run, Date.now() + ANSWER_MS)
  show(run, { phase: 'sending', why: null })
  sendBooking(run.client, send).then(
    ({ booking, repeated }) => {
      settle(run, send, booking, repeated)
    },
    (error: unknown) => {
      refused(run, toApiProblem(error))
    },
  )
}

/** Finish: only HubSpot's missing half goes. */
function finish(run: Run): void {
  const { booking } = run.way
  if (!booking) return
  show(run, { phase: 'sending', why: null })
  finishBooking(run.client, booking.id).then(
    (now) => {
      if (!isOn(run)) return
      if (now.status === 'cancelled') cancelled(run)
      else if (now.needs_finish) show(run, unfinished(now))
      else booked(run, now, false)
    },
    (error: unknown) => {
      if (!isOn(run)) return
      show(run, { phase: 'finish', why: changeDetail(toApiProblem(error)) ?? NO_ANSWER_WORDS })
    },
  )
}

// --- How it ends -----------------------------------------------------------------------------------

function unfinished(booking: Booking): Partial<OnItsWay> {
  return {
    phase: 'finish',
    booking,
    bookingId: booking.id,
    when: booking.when_label,
    kept: true,
    why: unfinishedWords(booking),
  }
}

function settle(run: Run, send: BookingSend, booking: Booking, repeated: boolean): void {
  // The server has it, whoever is signed in by now: this browser needn't keep it.
  dropUnsent(run.by, run.way.key)
  const ending = endingOf(send, booking)
  if (ending === 'booked' || ending === 'finish') endOlder(run)
  if (!isOn(run)) return
  switch (ending) {
    case 'booked':
      booked(run, booking, repeated)
      return
    case 'cancelled':
      cancelled(run)
      return
    case 'finish': {
      show(run, unfinished(booking))
      remember(run, booking)
      run.tell({ kind: 'trouble', words: unfinishedWords(booking) })
      return
    }
    case 'unsure':
      // The server's own words say "Press Finish", which is Calendar's button, not this one.
      unsure(run, { booking, bookingId: booking.id, kept: true, why: null })
  }
}

/**
 * Its meeting is booked, so no older card for it that wasn't sent is offered any more, here or in
 * another tab. Its Open would book the meeting a second time.
 */
function endOlder({ by, way: { key, meeting } }: Run): void {
  for (const other of [...runs.values()]) {
    if (other.by !== by || !waitsForOpen(other.way)) continue
    if (isSameMeeting(other.way.meeting, meeting)) letGo(other)
  }
  endOffers(by, key, meeting)
}

function refused(run: Run, problem: ApiProblem): void {
  const how = refusalOf(problem)
  if (how === 'already') {
    already(run, problem)
    return
  }
  if (how === 'signed_out') {
    // The server took nothing this time. It is offered again to the same person, once they sign
    // in: as one that wasn't sent, or as one that nobody knows about, when it had gone before.
    if (!run.inDoubt) run.send = null
    keep(run, Date.now())
    if (isOn(run)) letGo(run)
    return
  }
  // After a lost answer a no is only about this try: the first one may be in Outlook (T1-6).
  if (how === 'fix' && !run.inDoubt) {
    run.send = null
    if (!isOn(run)) {
      keep(run, Date.now())
      return
    }
    // What was refused may have changed since the check: the card checks again.
    void run.client.invalidateQueries({ queryKey: bookingKeys.drafts() })
    toFix(run, reasonOf(problem))
    return
  }
  const kept = keptAfter(problem, run.way.kept)
  if (!isOn(run)) {
    // Signed out meanwhile: a booking the server kept waits in Calendar, and the rest waits here.
    if (kept) dropUnsent(run.by, run.way.key)
    else keep(run, Date.now())
    return
  }
  unsure(run, {
    bookingId: problem.booking_id ?? run.way.bookingId,
    kept,
    why: whyUnsure(problem) ?? (problem.code === 'offline' ? OFFLINE_WORDS : NO_ANSWER_WORDS),
  })
}

function unsure(run: Run, changes: Partial<OnItsWay>): void {
  run.inDoubt = true
  show(run, { ...changes, phase: 'unsure' })
  const { kept, why } = run.way
  const until = Date.now() + SAID_HERE_MS
  if (kept) markKept(run.by, { ...run.way, at: run.at, until })
  else keep(run, until)
  run.tell({
    kind: 'trouble',
    words: [NOT_CONFIRMED_YET, why, kept ? WAITS_IN_CALENDAR : null].filter(Boolean).join(' '),
  })
  askAgain(run)
}

/** Looks for it on my own list of bookings. False: it isn't there as booked, or nobody answers. */
async function isFound(run: Run): Promise<boolean> {
  const { client, send } = run
  if (send === null) return false
  const list = bookingsQueryOptions()
  const mine = await client.fetchQuery({ ...list, staleTime: 0 }).catch(() => null)
  const booking = mine?.items.find((one) => isDone(send, one))
  // Let go meanwhile, or "Try again" was pressed: that one says how it ends.
  if (booking === undefined || !isOn(run) || run.way.phase !== 'unsure') return false
  bookingsChanged(client)
  settle(run, send, booking, false)
  return true
}

/**
 * Its answer was lost, and the booking may not be (T1-6). So it is looked for a while, and the
 * message says "Booked." by itself. Nothing is sent: only "Try again" does that.
 */
function askAgain(run: Run, left = ASK_FOR_MS / ASK_AGAIN_MS): void {
  window.clearTimeout(run.timer)
  if (left <= 0) return
  run.timer = window.setTimeout(() => {
    void isFound(run).then((found) => {
      if (!found && isOn(run) && run.way.phase === 'unsure') askAgain(run, left - 1)
    })
  }, ASK_AGAIN_MS)
}

/**
 * Nobody knows what became of it, so the person looks for themselves (T1-6). It is let go: its
 * meeting can be moved, cancelled or booked again, and this browser asks about it no more. Calendar
 * opens on its week, with the days read from Outlook again.
 */
function lookForIt(run: Run): void {
  leaveTheMessage()
  const { client, send, way } = run
  dropUnsent(run.by, way.key)
  letGo(run)
  if (send === null) return
  here?.navigate(checkCalendar(client, send.body.starts_at, way.check?.time_zone ?? null))
}

/** The note it came from knows it is booked, on this device at once. */
function remember(run: Run, booking: Booking): void {
  const { source, sourceRef } = run.way.start
  if (source === 'call_note' && sourceRef) {
    rememberNoteBooking(sourceRef, { id: booking.id, when: booking.when_label })
  }
}

function booked(run: Run, booking: Booking, repeated: boolean): void {
  remember(run, booking)
  show(run, {
    phase: 'booked',
    booking,
    bookingId: booking.id,
    when: booking.when_label,
    repeated,
    why: null,
  })
  run.tell({ kind: 'done', booking, moved: run.way.moving })
  run.timer = window.setTimeout(() => {
    forget(run)
  }, STAYS_MS)
}

/** Another card booked its meeting: nothing of this one is left to send or to fix. */
function already(run: Run, { detail }: ApiProblem): void {
  dropUnsent(run.by, run.way.key)
  endOlder(run)
  if (!isOn(run)) return
  show(run, { phase: 'already', why: detail })
  run.tell({ kind: 'trouble', words: [ALREADY_BOOKED, detail].filter(Boolean).join(' ') })
  forget(run)
}

/** Its key was used for a meeting that was cancelled since. */
function cancelled(run: Run): void {
  run.tell({ kind: 'trouble', words: `${CANCELLED_TITLE} ${CANCELLED_WORDS}` })
  letGo(run)
  sayCancelled()
}

/** It is over, and its message goes by itself. */
function forget(run: Run): void {
  window.clearTimeout(run.timer)
  if (!isOn(run)) return
  runs.delete(run.way.key)
  changed()
  restIfDone()
}

// --- A card that comes back ------------------------------------------------------------------------

function undone(run: Run): void {
  run.tell({ kind: 'undone' })
  comeBack(run, null)
}

/** Something to fix, and nothing was sent (choice 4). */
function toFix(run: Run, why: string): void {
  run.hold?.stop()
  run.hold = null
  stopReading(run)
  const title = run.way.moving ? NOT_MOVED_YET : NOT_BOOKED_YET
  run.tell({ kind: 'trouble', words: `${title} ${why}` })
  if (canComeBack(run)) {
    comeBack(run, why)
    return
  }
  keep(run, Date.now() + SAID_HERE_MS, 'waiting')
  show(run, { phase: 'fix', why })
}

/** Where the focus goes as a card that came back closes: where it was, else the page itself. */
function focusAfter(run: Run): () => HTMLElement | null {
  const before = document.activeElement
  const can = (element: Element | null): element is HTMLElement =>
    element instanceof HTMLElement &&
    element !== document.body &&
    element.isConnected &&
    element.closest('[inert], [data-sonner-toaster]') === null
  return () => {
    const own = run.returnFocus?.() ?? null
    return can(own) ? own : can(before) ? before : document.getElementById(MAIN_ID)
  }
}

/**
 * Takes the focus off the message, whose button goes now. The toaster (Sonner 2.0.8) gives it back
 * to where it was before, and forgets that place. Left alone it does so as the card takes the
 * focus: the card would open without it, and Enter would press what is under it.
 */
function leaveTheMessage(): void {
  const at = document.activeElement
  if (at instanceof HTMLElement && at.closest('[data-sonner-toaster]')) at.blur()
}

/** The card opens again with everything typed, under the same key. `reason`: why it came back. */
function comeBack(run: Run, reason: string | null): void {
  leaveTheMessage()
  const { key, start: from, fields } = run.way
  const card: ReturnedCard = {
    id: run.message,
    by: run.by,
    start: { ...from, typed: fields, sendKey: key, reason },
    open: true,
    returnFocus: focusAfter(run),
  }
  // Kept until the card closes or is sent again: its "Connect Outlook calendar" leaves this page.
  // With nobody to draw it (the frame's part couldn't be downloaded), the next page offers it.
  keep(run, here === null ? Date.now() : Date.now() + SAID_HERE_MS, 'waiting')
  returned = [...returned, card]
  // The second press of a double press on Undo or Open would land beside the card, and close it.
  guardPresses()
  letGo(run)
}

/**
 * Opens the card that waits, from the button it came from: one to fix, or one that a closed tab
 * didn't send (T1-6). A new card would have a second key for the same meeting. False: none waits.
 */
export function openAgain(way: OnItsWay | null): boolean {
  const run = way === null ? undefined : runs.get(way.key)
  if (!run || !waitsForOpen(run.way)) return false
  comeBack(run, run.way.why)
  return true
}

/** Whether a card with this key is back on the screen. */
function isBack(key: string): boolean {
  return returned.some((card) => card.open && card.start.sendKey === key)
}

/** Something was changed in a card that came back, so what this browser keeps of it changes too. */
export function keepTyped(key: string, fields: BookingFields): void {
  const card = returned.find((one) => one.open && one.start.sendKey === key)
  const kept = card ? unsentOf(card.by).find((one) => one.key === key) : undefined
  if (!card || !kept) return
  const meeting = meetingOf(kept.start, fields)
  keepUnsent(card.by, { ...kept, fields, meeting, name: nameOf(fields, null) ?? kept.name })
}

/** A card that came back was sent, or closed for good: it slides shut, then it is gone. */
export function closeReturned(id: string): void {
  const closing = returned.find((card) => card.id === id)
  returned = returned.map((card) => (card.id === id ? { ...card, open: false } : card))
  const key = closing?.start.sendKey ?? null
  if (key !== null && !runs.has(key) && !isBack(key)) dropUnsent(closing?.by ?? null, key)
  window.setTimeout(() => {
    returned = returned.filter((card) => card.id !== id)
    changed()
    restIfDone()
  }, GONE_MS)
  changed()
}

// --- What runs beside them --------------------------------------------------------------------------

/** Undoes the newest one that still waits: Esc, and a spoken "cancel". False: none waits. */
export function undoNewest(): boolean {
  const newest = [...runs.values()].filter((run) => isWaiting(run.way)).at(-1)
  if (!newest?.hold) return false
  newest.hold.undo()
  return true
}

/** Esc undoes the newest hold, as Undo does: never from a box, or under a dialog or a menu. */
function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || isTyping(event)) return
  if (document.querySelector(OPEN_OVER) !== null) return
  // A form that is open keeps its own Esc (Key projects').
  if (event.target instanceof Element && event.target.closest('[data-holds-escape]')) return
  if (!undoNewest()) return
  event.preventDefault()
  event.stopPropagation()
}

/** The page is going, or hides in the browser's own memory: what hasn't gone never goes. */
function onPageHide(): void {
  for (const run of [...runs.values()]) {
    const { phase, kept, key } = run.way
    if (isWaiting(run.way)) letGo(run)
    // It waits in this tab's message. With the tab gone, the next page may offer it at once, or
    // another card may book its meeting when only the server keeps it.
    else if (phase === 'unsure' && kept) dropUnsent(run.by, key)
    else if (phase === 'fix' || phase === 'unsure') leaveUnsent(run.by, key)
  }
  leaveCards(() => true)
}

/** What was typed in these cards that came back waits for the next page. */
function leaveCards(leaves: (card: ReturnedCard) => boolean): void {
  for (const card of returned) {
    if (card.open && card.start.sendKey && leaves(card)) leaveUnsent(card.by, card.start.sendKey)
  }
}

/**
 * Somebody else signed in, or nobody is: theirs stop, and nothing of them stays on the screen. What
 * was typed waits for them in this browser. One that went is still followed to its end (`settle`).
 */
function onSignIn(client: QueryClient): void {
  const now = signedInAs(client)
  for (const run of [...runs.values()]) {
    if (run.client !== client || run.by === now) continue
    const { phase, kept } = run.way
    if (isWaiting(run.way) || phase === 'fix' || (phase === 'unsure' && !kept)) {
      keep(run, Date.now())
    }
    letGo(run)
  }
  if (returned.some((card) => card.by !== now)) {
    leaveCards((card) => card.by !== now)
    returned = returned.filter((card) => card.by === now)
    changed()
    restIfDone()
  }
}

/** A booking changed elsewhere, like Finish in "Bookings to finish", or a cancel. */
function onBooking(booking: Booking): void {
  for (const run of [...runs.values()]) {
    const { phase, bookingId } = run.way
    if (bookingId !== booking.id || booking === run.way.booking) continue
    const over = booking.status === 'cancelled'
    if (phase === 'booked') {
      if (over || booking.starts_at !== run.way.booking?.starts_at) forget(run)
    } else if (phase === 'finish' || (phase === 'unsure' && run.way.kept)) {
      if (over || !booking.needs_finish) letGo(run)
    }
  }
}

let unwatch: (() => void) | null = null

/** Watches who is signed in and what becomes of the bookings, while any is on its way. */
function watch(client: QueryClient): void {
  if (unwatch) return
  const stop = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' && event.type !== 'removed') return
    const key = event.query.queryKey as readonly unknown[]
    const [area, what] = key
    if (area === 'auth' && what === 'me') {
      onSignIn(client)
      return
    }
    if (area === 'calendar' && what === 'booking' && key.length === 3) {
      const booking = event.query.state.data as Booking | undefined
      if (booking) onBooking(booking)
    }
  })
  document.addEventListener('keydown', onKey, true)
  // Before any hold's own, so it runs first and knows what was still counting.
  window.addEventListener('pagehide', onPageHide)
  unwatch = () => {
    stop()
    document.removeEventListener('keydown', onKey, true)
    window.removeEventListener('pagehide', onPageHide)
  }
}

function stopWatching(): void {
  unwatch?.()
  unwatch = null
}

/** Nothing on its way and no card back on the screen: there is nothing to watch. */
function restIfDone(): void {
  if (runs.size === 0 && returned.length === 0) stopWatching()
}

// --- A closed tab ----------------------------------------------------------------------------------

/** One that a closed tab left: offered once, or asked about again when it had gone. */
function offer(client: QueryClient, by: string | null, one: Unsent): void {
  const run = begin(
    { client, by, start: one.start, fields: one.fields, sendKey: one.key, holdMs: HOLD_MS },
    {
      phase: one.sent ? 'unsure' : 'unsent',
      name: one.name,
      when: one.when,
      meeting: one.meeting,
      at: one.at,
      send: one.sent,
    },
  )
  if (one.sent) {
    keep(run, Date.now() + SAID_HERE_MS)
    changed()
    // It had two minutes to end, so my own list may know: nothing is said before that answer.
    void isFound(run).then((found) => {
      if (found || !isOn(run) || run.way.phase !== 'unsure') return
      show(run, { why: NO_ANSWER_WORDS })
      askAgain(run)
    })
  } else {
    show(run, {})
  }
}

/**
 * Offers what a closed tab didn't send, once its moment is over: as a page opens, as the tab comes
 * back into view, and as another tab writes. Only a tab that is looked at offers, and only to the
 * person who typed it. Returns what stops it.
 */
export function watchUnsent(client: QueryClient): () => void {
  let timer: number | undefined
  const look = (): void => {
    window.clearTimeout(timer)
    const signIn = client.getQueryData<SignIn>(queryKeys.auth.me())
    if (!signIn || signIn.state === 'signed_out') return
    const by = signedInAs(client)
    // Another tab booked its meeting, or offers it now: this tab's Open goes, looked at or not.
    for (const run of [...runs.values()]) {
      const isGone = run.by === by && waitsForOpen(run.way) && takenElsewhere(by, run.way.key)
      if (isGone) letGo(run)
    }
    if (document.visibilityState === 'hidden') return
    const now = Date.now()
    const isHere = (one: Unsent): boolean => runs.has(one.key) || isBack(one.key)
    const due = takeUnsent(by, (one) => !isHere(one) && one.until + GRACE_MS <= now)
    for (const one of due) offer(client, by, one)
    const next = unsentOf(by)
      .filter((one) => !isHere(one))
      .map((one) => one.until + GRACE_MS - now)
    if (next.length > 0) {
      timer = window.setTimeout(look, Math.min(Math.max(0, Math.min(...next)), SAID_HERE_MS))
    }
  }
  look()
  const stop = onUnsentElsewhere(look)
  document.addEventListener('visibilitychange', look)
  window.addEventListener('pageshow', look)
  return () => {
    window.clearTimeout(timer)
    stop()
    document.removeEventListener('visibilitychange', look)
    window.removeEventListener('pageshow', look)
  }
}

/** For tests: nothing on its way, and no card that came back. */
export function forgetOnItsWay(): void {
  for (const run of [...runs.values()]) letGo(run)
  returned = []
  here = null
  changed()
  stopWatching()
}
