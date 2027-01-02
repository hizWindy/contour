/**
 * Bookings that were pressed and aren't settled yet, kept in this browser (PLAN-V41 T1-2, choice
 * 6): a tab closed in the 5 seconds sends nothing, and what was typed isn't lost.
 *
 * - **Kept from the press,** with its send key and the moment its 5 seconds end. Dropped once the
 *   server has it, or its card is back on the screen.
 * - **Every open tab reads the same list,** so each booking names the tab that has it, and a moment
 *   (`until`): another tab leaves it alone before then. So a booking that still counts down, or
 *   waits for the server, is never offered a second time.
 * - **Taken up once** (`takeUnsent`): the tab that offers it writes its own name on it. With
 *   nothing sent, only its key stays then, and nothing that was typed.
 * - **Each person's are their own** (as the review card's drafts are): a signed-in person has an
 *   entry of their own. So on a shared computer nobody is offered a colleague's booking.
 * - **Kept a week** at most, and the newest 10.
 * - **A browser that blocks storage** keeps them while the page is open: every read and write is in
 *   try/catch.
 *
 * What is kept is what the card held: ids, a company's name, a day, a place and its link, a title
 * and "What it's about". Never the guest's email, which only the server's draft carries.
 */
import type { BookingSend } from '@/api/hooks/bookings'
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
  /** Other tabs leave it alone until this moment (ms since 1970). */
  until: number
  /** What was sent, once it was, while nobody has answered. Null: nothing was sent. */
  sent: BookingSend | null
  /** The tab that has it. */
  tab: string
}

/** One that was offered: only its key stays, so no tab offers it again. */
interface Offered {
  key: string
  until: number
  tab: string
  offered: true
}

type Stored = Unsent | Offered

/** Each entry's bookings, for a browser that blocks storage. */
const inMemory = new Map<string, Stored[]>()
/** Entries whose storage refused the last write: this page's own copy is newer. */
const behind = new Set<string>()

function entryOf(by: string | null): string {
  return by === null ? STORAGE_KEY : `${STORAGE_KEY}.${by}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const SOURCES: readonly unknown[] = ['assistant', 'call_prep', 'call_note', 'calendar']

/** One as stored, checked enough to open its card again. Anything else (an old shape) is dropped. */
function asStored(value: unknown): Stored | null {
  if (!isRecord(value)) return null
  const { key, until, tab, start, fields, sent, name, when, offered } = value
  if (typeof key !== 'string' || typeof until !== 'number' || typeof tab !== 'string') return null
  if (offered === true) return { key, until, tab, offered }
  if (!isRecord(start) || !SOURCES.includes(start.source) || !isRecord(fields)) return null
  return {
    key,
    until,
    tab,
    start: start as unknown as BookingStart,
    fields: wholeFields(fields),
    name: typeof name === 'string' ? name : null,
    when: typeof when === 'string' ? when : null,
    sent: isRecord(sent) && isRecord(sent.body) ? (sent as unknown as BookingSend) : null,
  }
}

function readAll(by: string | null): Stored[] {
  const entry = entryOf(by)
  const mine = (): Stored[] => [...(inMemory.get(entry) ?? [])]
  if (behind.has(entry)) return mine()
  let raw: string | null
  try {
    raw = window.localStorage.getItem(entry)
  } catch {
    return mine()
  }
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    const oldest = Date.now() - KEEP_MS
    return Array.isArray(parsed)
      ? parsed.map(asStored).filter((one): one is Stored => one !== null && one.until > oldest)
      : []
  } catch {
    return []
  }
}

function writeAll(by: string | null, all: readonly Stored[]): void {
  const entry = entryOf(by)
  const newest = [...all].sort((a, b) => b.until - a.until).slice(0, MOST)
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

/** Keeps one, as this tab's own. The same key again replaces it. */
export function keepUnsent(by: string | null, one: Omit<Unsent, 'tab'>): void {
  writeAll(by, [{ ...one, tab: THIS_TAB }, ...readAll(by).filter((other) => other.key !== one.key)])
}

/** The server has it, or its card is back on the screen. */
export function dropUnsent(by: string | null, key: string): void {
  const all = readAll(by)
  if (all.some((one) => one.key === key)) {
    writeAll(
      by,
      all.filter((one) => one.key !== key),
    )
  }
}

/** The person's bookings that no tab has offered yet, in any tab. */
export function unsentOf(by: string | null): Unsent[] {
  return readAll(by).filter((one): one is Unsent => !('offered' in one))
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

/**
 * Takes up the ones that are due, each once: they are this tab's from now. One with nothing sent is
 * offered, so only its key stays. One that was sent keeps what was sent, until somebody knows.
 */
export function takeUnsent(by: string | null, isDue: (one: Unsent) => boolean): Unsent[] {
  const all = readAll(by)
  const due = all.filter((one): one is Unsent => !('offered' in one) && isDue(one))
  if (due.length > 0) {
    writeAll(
      by,
      all.map((one): Stored => {
        if ('offered' in one || !isDue(one)) return one
        return one.sent
          ? { ...one, tab: THIS_TAB }
          : { key: one.key, until: one.until, tab: THIS_TAB, offered: true }
      }),
    )
  }
  return due
}

/** Runs `look` when another tab changes the list. The browser never tells the tab that wrote. */
export function onUnsentElsewhere(look: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    // A null key: everything was cleared.
    if (event.key === null || event.key.startsWith(STORAGE_KEY)) look()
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
