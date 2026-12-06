/**
 * Next up's "Not now" (PLAN-V33 T4-2, choice 22): an item put off goes to the end of Next up's
 * list (`nextUpList` in `rows.ts`) for the rest of the day, Melbourne time. Undo brings it back to
 * its place.
 *
 * Kept in this browser, like "Keep listening" (`voice/keep-listening.ts`), so the server needs no
 * table: the ids put off, in the order they were put off, with the Melbourne day they were put off
 * on. On a new day in Melbourne the list starts empty again. Storage that is blocked (a private
 * window) or full keeps the list for this visit; storage that holds junk counts as empty.
 *
 * It is not the server's Not now for a deal's step, which hid the step for 7 days on PLAN-V29's
 * Today (`POST /companies/assistant/today/deals/{deal_id}/not-now`). Today no longer calls it
 * (PLAN-V33 T4-3).
 */
import { useSyncExternalStore } from 'react'
import { melbourneDate } from '@/lib/format'

const KEY = 'assistant.next-up.not-now'
/** The most ids a day keeps: the oldest go first. A day never comes close. */
const MOST = 100
const NONE: readonly string[] = []

interface Kept {
  day: string
  ids: readonly string[]
}

/** This visit's list, when storage couldn't keep it. */
let visit: Kept | null = null
/** The last answer, so the same list is the same array (React compares them). */
let last: { raw: string | null; day: string; ids: readonly string[] } = {
  raw: null,
  day: '',
  ids: NONE,
}
const listeners = new Set<() => void>()

function stored(): string | null {
  if (visit) return JSON.stringify(visit)
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** The ids kept for `day`, or none: another day's list, nothing kept, or junk. */
function idsOf(raw: string | null, day: string): readonly string[] {
  if (!raw) return NONE
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return NONE
    const kept = value as Record<string, unknown>
    if (kept.day !== day || !Array.isArray(kept.ids)) return NONE
    const ids = kept.ids.filter((id): id is string => typeof id === 'string' && id !== '')
    return ids.length > 0 ? ids : NONE
  } catch {
    return NONE
  }
}

/** The ids put off with Not now today (Melbourne), in the order they were put off. */
export function notNowToday(now: Date = new Date()): readonly string[] {
  const day = melbourneDate(now)
  const raw = stored()
  if (raw === last.raw && day === last.day) return last.ids
  const ids = idsOf(raw, day)
  last = { raw, day, ids }
  return ids
}

function keep(day: string, ids: readonly string[]): void {
  const kept: Kept = { day, ids: ids.slice(-MOST) }
  try {
    if (kept.ids.length === 0) window.localStorage.removeItem(KEY)
    else window.localStorage.setItem(KEY, JSON.stringify(kept))
    visit = null
  } catch {
    // Storage is blocked or full: the list holds for this visit.
    visit = kept
  }
  for (const listener of listeners) listener()
}

/** Not now: the item goes to the end of Next up's list until the day ends in Melbourne. */
export function putOffToday(id: string, now: Date = new Date()): void {
  const ids = notNowToday(now).filter((one) => one !== id)
  keep(melbourneDate(now), [...ids, id])
}

/** Undo: the item is back in its place in Next up's list. */
export function bringBackToday(id: string, now: Date = new Date()): void {
  const ids = notNowToday(now)
  if (!ids.includes(id)) return
  keep(
    melbourneDate(now),
    ids.filter((one) => one !== id),
  )
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  // Another tab of this browser put something off, or brought it back.
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** The ids put off today, kept up to date: for Today's Next up and Home's "Needs you today". */
export function useNotNowToday(): readonly string[] {
  return useSyncExternalStore(
    subscribe,
    () => notNowToday(),
    () => NONE,
  )
}
