/**
 * Which call note's meeting was booked (PLAN-V35 T6-6), kept in this browser as the fast path.
 * The server says it for every device: a booking carries the note it came from (`source_ref`),
 * and the note card reads my bookings and believes them first (`note-meeting.tsx`). This memory
 * shows "Booked" before that list arrives, and stands in while the list has no booking for the
 * note. Only the booking's id and its time in words are kept: no name, no email. The 200 newest
 * stay.
 *
 * Every card on the page and every open tab hears a new one at once (PLAN-V41 T1-2): "Book it" is
 * gone from a second tab too, so its meeting isn't booked twice.
 */
import { useSyncExternalStore } from 'react'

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

type Kept = Readonly<Record<string, NoteBooking>>

// A browser that blocks storage keeps them while the page is open.
const inMemory = new Map<string, NoteBooking>()
const listeners = new Set<() => void>()
/** What storage held when it was last read: the same words are the same answer, so nothing redraws. */
let read: { raw: string | null; kept: Kept } | null = null

function isBooking(value: unknown): value is NoteBooking {
  if (typeof value !== 'object' || value === null) return false
  const { id, when, at } = value as Record<string, unknown>
  return typeof id === 'string' && typeof when === 'string' && typeof at === 'number'
}

function parse(raw: string | null): Kept {
  try {
    const parsed: unknown = raw === null ? null : JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, NoteBooking] => isBooking(entry[1])),
    )
  } catch {
    return {}
  }
}

function stored(): Kept {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return {}
  }
  if (read === null || read.raw !== raw) read = { raw, kept: parse(raw) }
  return read.kept
}

/** The booking made from this note in this browser, or null. This page's own is the newest. */
export function noteBooking(noteId: string): NoteBooking | null {
  const mine = inMemory.get(noteId)
  const theirs = stored()[noteId]
  if (mine && theirs) return theirs.at > mine.at ? theirs : mine
  return mine ?? theirs ?? null
}

/** The same, for a card: it hears a booking made by another card, or in another tab. */
export function useNoteBooking(noteId: string): NoteBooking | null {
  return useSyncExternalStore(subscribe, () => noteBooking(noteId))
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === null || event.key === STORAGE_KEY) listener()
  }
  listeners.add(listener)
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function rememberNoteBooking(noteId: string, booking: { id: string; when: string }): void {
  inMemory.set(noteId, { ...booking, at: Date.now() })
  // Another tab may have booked one of this page's notes again since: the newest of each stays.
  const all: Record<string, NoteBooking> = { ...stored() }
  for (const id of inMemory.keys()) {
    const newer = noteBooking(id)
    if (newer) all[id] = newer
  }
  const newest = Object.entries(all)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_KEPT)
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(newest)))
  } catch {
    // Kept in memory, above.
  }
  for (const listener of listeners) listener()
}

/** For tests: nothing remembered. */
export function forgetNoteBookings(): void {
  inMemory.clear()
  read = null
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to remove.
  }
}
