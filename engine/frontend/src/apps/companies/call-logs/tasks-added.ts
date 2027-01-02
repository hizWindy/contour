/**
 * Who on Try again has a task by now (PLAN-V41 T3-9), so their row says "Task added, due Tue 5 Jan"
 * and nobody makes it twice by mistake. The card's send says it, once HubSpot has the task
 * (`assistant/card/send.ts`), wherever the person is by then.
 *
 * Kept in this tab's memory until the website is opened again, for the person who made it. It holds
 * the row's key (HubSpot's id) and a day, never a name.
 */
import { useSyncExternalStore } from 'react'

let added: ReadonlyMap<string, string> = new Map()
const listeners = new Set<() => void>()

function entry(by: string | null, row: string): string {
  return `${by ?? ''} ${row}`
}

/** HubSpot has a task made from this row, due on this day (YYYY-MM-DD). The newest one counts. */
export function keepTaskAdded(by: string | null, row: string, due: string): void {
  added = new Map(added).set(entry(by, row), due)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The day a row's newest task is due, or null while none was made from it. */
export function useTasksAdded(by: string | null): (row: string) => string | null {
  const now = useSyncExternalStore(
    subscribe,
    () => added,
    () => added,
  )
  return (row) => now.get(entry(by, row)) ?? null
}
