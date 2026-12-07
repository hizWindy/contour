/**
 * Which call note's meeting was booked (PLAN-V35 T6-6), kept in this browser as the fast path.
 * The server says it for every device: a booking carries the note it came from (`source_ref`),
 * and the note card reads my bookings and believes them first (`note-meeting.tsx`). This memory
 * shows "Booked" before that list arrives, and stands in while the list has no booking for the
 * note. Only the booking's id and its time in words are kept: no name, no email. The 200 newest
 * stay.
 */
const STORAGE_KEY = 'calendar.note-bookings'
const MAX_KEPT = 200

export interface NoteBooking {
  /** The booking's id, for its brief. */
  id: string
  /** "Tue 8 Dec, 10:00 am to 11:00 am", as the server said it. */
  when: string
  /** When it was remembered (ms), so the oldest go first. */
  at: number
}

type Kept = Record<string, NoteBooking>

// A browser that blocks storage keeps them while the page is open.
const inMemory = new Map<string, NoteBooking>()

function isBooking(value: unknown): value is NoteBooking {
  if (typeof value !== 'object' || value === null) return false
  const { id, when, at } = value as Record<string, unknown>
  return typeof id === 'string' && typeof when === 'string' && typeof at === 'number'
}

function readAll(): Kept {
  const kept: Kept = Object.fromEntries(inMemory)
  let parsed: unknown = null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    return kept
  }
  if (typeof parsed !== 'object' || parsed === null) return kept
  for (const [noteId, value] of Object.entries(parsed)) {
    if (isBooking(value) && !(noteId in kept)) kept[noteId] = value
  }
  return kept
}

/** The booking made from this note in this browser, or null. */
export function noteBooking(noteId: string): NoteBooking | null {
  return readAll()[noteId] ?? null
}

export function rememberNoteBooking(noteId: string, booking: { id: string; when: string }): void {
  const entry: NoteBooking = { ...booking, at: Date.now() }
  inMemory.set(noteId, entry)
  const newest = Object.entries({ ...readAll(), [noteId]: entry })
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_KEPT)
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(newest)))
  } catch {
    // Kept in memory, above.
  }
}

/** For tests: nothing remembered. */
export function forgetNoteBookings(): void {
  inMemory.clear()
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to remove.
  }
}
