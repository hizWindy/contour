/**
 * A change to an action, made at once on every list the website holds (DESIGN.md "Act at once,
 * undo after"): each view and tab the page has read. Each change gives back how to put it back,
 * for a refusal or an Undo, and puts back only what it changed, row by row, so two changes made
 * close together never undo each other (as the Tasks page's `cache.ts`).
 *
 * - **A tick, a close or an Open again** takes the row off every list at once; the motion kit's
 *   `ListExit` lets it leave. The counts and the tiles follow the server's answer, read again.
 * - **Not yet** takes AI's proof off the row at once.
 * - **An invite booked but not ticked** (T6-5) puts the server's own copy of the row in its place,
 *   so its line says "Booked for ..." at once.
 *
 * A read on its way is stopped first, so it can't bring back what was just changed. Only a list
 * that has an answer: a first read stopped would leave its page waiting.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { actionKeys, type Action, type ActionsPage } from './queries'

/** The pages the cache holds, with their keys. */
function pages(client: QueryClient): [QueryKey, ActionsPage][] {
  return client
    .getQueriesData<ActionsPage>({ queryKey: actionKeys.all() })
    .filter((entry): entry is [QueryKey, ActionsPage] => entry[1] !== undefined)
}

export function stopReads(client: QueryClient): void {
  void client.cancelQueries({
    queryKey: actionKeys.all(),
    predicate: (query) => query.state.data !== undefined,
  })
}

/** Puts back what a change took off: every row, or only `ids`. */
export type PutBack = (ids?: readonly string[]) => void

/** Takes the rows off every list, at once. */
export function takeOut(client: QueryClient, ids: readonly string[]): PutBack {
  stopReads(client)
  const wanted = new Set(ids)
  const taken: { key: QueryKey; row: Action; index: number }[] = []
  for (const [key, page] of pages(client)) {
    const kept = page.items.filter((row, index) => {
      if (!wanted.has(row.id)) return true
      taken.push({ key, row, index })
      return false
    })
    if (kept.length === page.items.length) continue
    const gone = page.items.length - kept.length
    client.setQueryData<ActionsPage>(key, {
      ...page,
      items: kept,
      total: Math.max(0, page.total - gone),
    })
  }
  return (only) => {
    const back = only ? new Set(only) : null
    // In the order they were taken, so each lands at its own place again.
    for (const { key, row, index } of taken) {
      if (back && !back.has(row.id)) continue
      const page = client.getQueryData<ActionsPage>(key)
      if (!page || page.items.some((one) => one.id === row.id)) continue
      const items = [...page.items]
      // A fresh copy: the row is drawn anew, its tick open again.
      items.splice(Math.min(index, items.length), 0, { ...row })
      client.setQueryData<ActionsPage>(key, { ...page, items, total: page.total + 1 })
    }
  }
}

/** Takes AI's proof off the row on every list, at once (Not yet). */
export function hideLooks(client: QueryClient, id: string): () => void {
  stopReads(client)
  const hidden: { key: QueryKey; looks: NonNullable<Action['looks_done']> }[] = []
  for (const [key, page] of pages(client)) {
    const row = page.items.find((one) => one.id === id)
    if (!row?.looks_done) continue
    hidden.push({ key, looks: row.looks_done })
    client.setQueryData<ActionsPage>(key, {
      ...page,
      items: page.items.map((one) => (one.id === id ? { ...one, looks_done: null } : one)),
    })
  }
  return () => {
    for (const { key, looks } of hidden) {
      const page = client.getQueryData<ActionsPage>(key)
      if (!page) continue
      client.setQueryData<ActionsPage>(key, {
        ...page,
        items: page.items.map((one) =>
          one.id === id && one.looks_done === null ? { ...one, looks_done: looks } : one,
        ),
      })
    }
  }
}

/** Puts the server's copy of a row in its place on every list that holds it. */
export function putRow(client: QueryClient, action: Action): void {
  stopReads(client)
  for (const [key, page] of pages(client)) {
    if (!page.items.some((one) => one.id === action.id)) continue
    client.setQueryData<ActionsPage>(key, {
      ...page,
      items: page.items.map((one) => (one.id === action.id ? action : one)),
    })
  }
}
