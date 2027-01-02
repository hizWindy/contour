/**
 * Which thank-you emails have their task in HubSpot, and the day it is due (PLAN-V41 T2-11). The
 * email then says "Task added, due Mon 4 Jan" in place of "Make it a task", so nobody adds a second
 * one, or thinks that the email went.
 *
 * The server doesn't know it, so this browser does, across a reload: a draft's id and a day, never
 * a word of the email. A draft is one person's, so on a shared browser nobody sees another's. Only
 * the newest 50. A browser that blocks storage knows it while the page is open.
 */
import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'meetings.thank-you-tasks'
const MOST = 50

/** The day by draft. Null: not read from the browser yet. */
let days: Readonly<Record<string, string>> | null = null
const listeners = new Set<() => void>()

function read(): Readonly<Record<string, string>> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (parsed === null || typeof parsed !== 'object') return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => {
        return typeof entry[1] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry[1])
      }),
    )
  } catch {
    return {} // storage is blocked, or the entry isn't ours
  }
}

/** Its task is in HubSpot, due on this day. */
export function thankYouTaskAdded(draftId: string, due: string): void {
  const { [draftId]: _before, ...others } = days ?? read()
  // The newest is the last one.
  const all: [string, string][] = [...Object.entries(others), [draftId, due]]
  days = Object.fromEntries(all.slice(-MOST))
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(days))
  } catch {
    // Storage is blocked or full: this page knows it while it is open.
  }
  for (const listener of listeners) listener()
}

/** For the tests: as a page that has just loaded. */
export function readAddedAgain(): void {
  days = null
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The day this email's task is due, or null while it has none. */
export function useThankYouTaskDay(draftId: string): string | null {
  return useSyncExternalStore(subscribe, () => {
    days ??= read()
    return days[draftId] ?? null
  })
}
