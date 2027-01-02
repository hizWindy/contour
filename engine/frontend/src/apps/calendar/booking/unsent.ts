/**
 * Bookings that were pressed and aren't settled yet, kept in this browser (PLAN-V41 T1-2, choice
 * 6): a tab closed in the 5 seconds sends nothing, and what was typed isn't lost.
 *
 * - **Kept from the press,** with its send key and the moment its 5 seconds end. Dropped once the
 *   server has it, or once its card came back and was closed.
 * - **Every open tab reads the same list,** so each booking names the tab that has it, and a moment
 *   (`until`): another tab leaves it alone before then. So a booking that still counts down, or
 *   waits for the server, is never offered a second time.
 * - **Taken up once** (`takeUnsent`): the tab that offers it writes its own name on it. With
 *   nothing sent, only its key and which meeting it is stay then, and nothing that was typed.
 * - **One meeting, one booking** (T1-6, `same-meeting.ts`): each says which meeting it is. While
 *   one is being booked, or the server keeps it, another card for that meeting books nothing
 *   (`heldBy`). Once the meeting is booked, no tab offers an older card for it (`endOffers`).
 * - **Each person's are their own** (as the review card's drafts are): a signed-in person has an
 *   entry of their own. So on a shared computer nobody is offered a colleague's booking.
 * - **Kept a week from the press** (`at`) at most, however often a page has said it since, and the
 *   newest 10. As a page opens, what is older goes, whoever's it is (`sweepUnsent`): on a shared
 *   computer its person may never sign in again.
 * - **A browser that blocks storage** keeps them while the page is open: every read and write is in
 *   try/catch.
 *
 * What is kept is what the card held: ids, a company's name, a day, a place and its link, a title
 * and "What it's about". Never the guest's email, which only the server's draft carries.
 */
import type { BookingSend } from '@/api/hooks/bookings'
import { asMeeting, isSameMeeting, type Meeting } from './same-meeting'
import { wholeFields, type BookingFields, type BookingStart } from './start'

const STORAGE_KEY = 'calendar.unsent-bookings'
const MOST = 10
/** After a week it is old news. */
const KEEP_MS = 7 * 24 * 60 * 60_000

/** This tab's own name, for as long as it is open. */
export const THIS_TAB: string = crypto.randomUUID()

export interface Unsent {
  /** Its send key: sent again, it is still the same booking. */
  key: string
  /** What opened its card, and everything typed in it. */
  start: BookingStart
  fields: BookingFields
  /** Who the meeting is with and when, for the words. Null: not known. */
  name: string | null
  when: string | null
  meeting: Meeting
  /**
   * `going`: it is being booked, or may be. `waiting`: nothing was sent and nothing goes by itself,
   * because its card is back on the screen, or waits to be opened.
   */
  state: 'going' | 'waiting'
  /** When it was pressed (ms since 1970). */
  at: number
  /** Other tabs leave it alone until this moment. */
  until: number
  /** What was sent, once it was, while nobody has answered. Null: nothing was sent. */
  sent: BookingSend | null
  /** The tab that has it. */
  tab: string
}

/** What stays of one that no tab offers: nothing that was typed. */
interface Mark {
  key: string
  meeting: Meeting
  /**
   * `offered`: once is enough, or its meeting was booked from another card. `server`: the server
   * keeps it, so it waits in Calendar, and no other card books its meeting until `until`.
   */
  state: 'offered' | 'server'
  at: number
  until: number
  tab: string
}

type Stored = Unsent | Mark

/** Each entry's bookings, for a browser that blocks storage. */
const inMemory = new Map<string, Stored[]>()
/** Entries whose storage refused the last write: this page's own copy is newer. */
const behind = new Set<string>()

function entryOf(by: string | null): string {
  return by === null ? STORAGE_KEY : `${STORAGE_KEY}.${by}`
}

/** An entry of these, whoever's it is. */
function isEntry(key: string): boolean {
  return key === STORAGE_KEY || key.startsWith(`${STORAGE_KEY}.`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const SOURCES: readonly unknown[] = ['assistant', 'call_prep', 'call_note', 'calendar']

/** One as stored, checked enough to open its card again. Anything else (an old shape) is dropped. */
function asStored(value: unknown): Stored | null {
  if (!isRecord(value)) return null
  const { key, at, until, tab, start, fields, sent, name, when, state } = value
  const meeting = asMeeting(value.meeting)
  if (typeof key !== 'string' || typeof tab !== 'string' || meeting === null) return null
  if (typeof at !== 'number' || typeof until !== 'number') return null
  if (state === 'offered' || state === 'server') return { key, meeting, state, at, until, tab }
  if (state !== 'going' && state !== 'waiting') return null
  if (!isRecord(start) || !SOURCES.includes(start.source) || !isRecord(fields)) return null
  return {
    key,
    meeting,
    state,
    at,
    until,
    tab,
    start: start as unknown as BookingStart,
    fields: wholeFields(fields),
    name: typeof name === 'string' ? name : null,
    when: typeof when === 'string' ? when : null,
    sent: isRecord(sent) && isRecord(sent.body) ? (sent as unknown as BookingSend) : null,
  }
}

/** One pressed then is still worth keeping. */
function isRecent(at: number): boolean {
  return at > Date.now() - KEEP_MS
}

/** An entry's list, as stored. Anything else in it reads as nothing. */
function listIn(raw: string | null): unknown[] {
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function readAll(by: string | null): Stored[] {
  const entry = entryOf(by)
  const mine = (): Stored[] => (inMemory.get(entry) ?? []).filter((one) => isRecent(one.at))
  if (behind.has(entry)) return mine()
  let raw: string | null
  try {
    raw = window.localStorage.getItem(entry)
  } catch {
    return mine()
  }
  return listIn(raw)
    .map(asStored)
    .filter((one): one is Stored => one !== null && isRecent(one.at))
}

function writeAll(by: string | null, all: readonly Stored[]): void {
  const entry = entryOf(by)
  const newest = [...all].sort((a, b) => b.at - a.at).slice(0, MOST)
  inMemory.set(entry, newest)
  try {
    if (newest.length === 0) window.localStorage.removeItem(entry)
    else window.localStorage.setItem(entry, JSON.stringify(newest))
    behind.delete(entry)
  } catch {
    // Storage is blocked or full: this page's own copy stands in.
    behind.add(entry)
  }
}

function put(by: string | null, one: Stored): void {
  writeAll(by, [one, ...readAll(by).filter((other) => other.key !== one.key)])
}

/** Keeps one, as this tab's own. The same key again replaces it. */
export function keepUnsent(by: string | null, one: Omit<Unsent, 'tab'>): void {
  put(by, { ...one, tab: THIS_TAB })
}

/** The server keeps it, and this tab's message says so until `until`: nothing typed stays here. */
export function markKept(
  by: string | null,
  { key, meeting, at, until }: Pick<Unsent, 'key' | 'meeting' | 'at' | 'until'>,
): void {
  put(by, { key, meeting, state: 'server', at, until, tab: THIS_TAB })
}

/** Its card's page is going: the next page may offer it at once. */
export function leaveUnsent(by: string | null, key: string): void {
  const one = unsentOf(by).find((its) => its.key === key && its.tab === THIS_TAB)
  if (one) put(by, { ...one, until: Date.now() })
}

/** The server has it, or nobody wants it any more. */
export function dropUnsent(by: string | null, key: string): void {
  const all = readAll(by)
  if (all.some((one) => one.key === key)) {
    writeAll(
      by,
      all.filter((one) => one.key !== key),
    )
  }
}

/**
 * As a page opens: what is over a week old is removed, for everyone who uses this browser (T1-6).
 * So is one that doesn't say when it was pressed, because it would never be old.
 */
export function sweepUnsent(): void {
  const stays = (one: unknown): boolean =>
    isRecord(one) && typeof one.at === 'number' && isRecent(one.at)
  try {
    const storage = window.localStorage
    for (const entry of Object.keys(storage).filter(isEntry)) {
      const all = listIn(storage.getItem(entry))
      const recent = all.filter(stays)
      if (recent.length === 0) storage.removeItem(entry)
      else if (recent.length < all.length) storage.setItem(entry, JSON.stringify(recent))
    }
  } catch {
    // Storage is blocked, so nothing outlives the page.
  }
}

function isUnsent(one: Stored): one is Unsent {
  return one.state === 'going' || one.state === 'waiting'
}

/** The person's bookings that no tab has offered yet, in any tab. */
export function unsentOf(by: string | null): Unsent[] {
  return readAll(by).filter(isUnsent)
}

/**
 * What keeps another card, `key`, from booking this meeting now: one that is being booked, or one
 * that the server keeps (`inCalendar`). `here`: it is this tab's own. Null: nothing does.
 */
export function heldBy(
  by: string | null,
  key: string,
  meeting: Meeting,
): { inCalendar: boolean; here: boolean } | null {
  const now = Date.now()
  const other = readAll(by).find(
    (one) =>
      one.key !== key &&
      one.until > now &&
      (one.state === 'going' || one.state === 'server') &&
      isSameMeeting(one.meeting, meeting),
  )
  if (other === undefined) return null
  return { inCalendar: other.state === 'server', here: other.tab === THIS_TAB }
}

/**
 * Another tab has taken this booking up, so this one lets go of it: a computer that slept through
 * the 5 seconds can wake with both. One that isn't there at all wasn't taken: the person cleared
 * their browser, and the booking still goes as they were told.
 */
export function takenElsewhere(by: string | null, key: string): boolean {
  const found = readAll(by).find((one) => one.key === key)
  return found !== undefined && found.tab !== THIS_TAB
}

/** No tab offers it again. It is this tab's now, so a tab that shows it lets go of it. */
function offered({ key, meeting, at, until }: Stored): Mark {
  return { key, meeting, state: 'offered', at, until, tab: THIS_TAB }
}

/**
 * Takes up the ones that are due, each once: they are this tab's from now. One with nothing sent is
 * offered, so only its key and its meeting stay. One that was sent keeps what was sent, until
 * somebody knows.
 */
export function takeUnsent(by: string | null, isDue: (one: Unsent) => boolean): Unsent[] {
  const all = readAll(by)
  const due = all.filter((one): one is Unsent => isUnsent(one) && isDue(one))
  if (due.length > 0) {
    writeAll(
      by,
      all.map((one): Stored => {
        if (!isUnsent(one) || !isDue(one)) return one
        return one.sent ? { ...one, tab: THIS_TAB } : offered(one)
      }),
    )
  }
  return due
}

/**
 * This meeting is booked now, under `key`. An older card for it that wasn't sent is offered no
 * more, in any tab. One that was sent, or that another tab is about to send, hears it from the
 * server.
 */
export function endOffers(by: string | null, key: string, meeting: Meeting): void {
  const now = Date.now()
  const ends = (one: Stored): boolean => {
    if (one.key === key || !isSameMeeting(one.meeting, meeting)) return false
    return isUnsent(one)
      ? one.sent === null && (one.state === 'waiting' || one.until <= now)
      : one.state === 'offered'
  }
  const all = readAll(by)
  if (all.some(ends)) {
    writeAll(
      by,
      all.map((one) => (ends(one) ? offered(one) : one)),
    )
  }
}

/** Runs `look` when another tab changes the list. The browser never tells the tab that wrote. */
export function onUnsentElsewhere(look: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    // A null key: everything was cleared.
    if (event.key === null || isEntry(event.key)) look()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener('storage', onStorage)
  }
}

/** For tests: nothing kept, for anyone. */
export function forgetUnsent(): void {
  for (const entry of inMemory.keys()) {
    try {
      window.localStorage.removeItem(entry)
    } catch {
      // Nothing to remove.
    }
  }
  inMemory.clear()
  behind.clear()
}
