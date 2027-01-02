/**
 * What we promised a company (PLAN-V41 T3-3, choice 35): what Contour said it would do for it in the
 * last 90 days, and nobody has ticked off yet. Free to read: our own tables only. Behind the
 * Meetings tick, and shown to Contour's own people only.
 *
 * - **The list** (`GET /companies/promises`) is one company's: all of it on a meeting's row and on
 *   its pre-read, the first 3 in its brief. `on: false` means the helper is switched off: show
 *   nothing. An empty list shows nothing either.
 * - **It sits under Meetings' key,** so a Sync and a booking read it again with the rows, which
 *   have its count (`MeetingItem.promises`).
 * - **Done, Not a promise and Undo** are one route (`PATCH`, with the new state). What happens on
 *   screen is `promises/decide.ts`.
 * - **Make it a task** is the Assistant's own card. Once its task is in HubSpot, `joinPromiseTask`
 *   tells the promise which one it is.
 *
 * In a file of its own: only the pages that show a promise, and that card, ask for it.
 */
import { mutationOptions, queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { MeetingPage, Schemas } from '../types'

export type CompanyPromises = Schemas['CompanyPromises']
/** One thing Contour said it would do. */
export type ClientPromise = Schemas['PromiseOut']
export type PromiseState = ClientPromise['state']

/** As many as the server gives at once: what was promised one company in 90 days fits in it. */
export const EVERY_PROMISE = 50

/** Every company's promises. */
export const promisesKey = () => [...queryKeys.companies.meetings(), 'promises'] as const
/** One company's, however many were asked for. */
export const companyPromisesKey = (companyKey: string) => [...promisesKey(), companyKey] as const

export function companyPromisesQueryOptions(companyKey: string, limit: number = EVERY_PROMISE) {
  return queryOptions({
    queryKey: [...companyPromisesKey(companyKey), limit] as const,
    queryFn: async ({ signal }): Promise<CompanyPromises> =>
      unwrap(
        await api.GET('/companies/promises', {
          params: { query: { company_key: companyKey, limit } },
          signal,
        }),
      ),
  })
}

/** What we promised a company. Null or `enabled: false`: nothing is asked. */
export function useCompanyPromises(
  companyKey: string | null,
  { limit = EVERY_PROMISE, enabled = true }: { limit?: number; enabled?: boolean } = {},
) {
  return useQuery({
    ...companyPromisesQueryOptions(companyKey ?? '', limit),
    enabled: enabled && companyKey !== null,
  })
}

/** Changes one company's promises on screen, in every length they were asked for. */
export function changeCompanyPromises(
  client: QueryClient,
  companyKey: string,
  change: (list: CompanyPromises) => CompanyPromises,
): void {
  client.setQueriesData<CompanyPromises>({ queryKey: companyPromisesKey(companyKey) }, (list) =>
    list ? change(list) : list,
  )
}

/**
 * Changes the count on every row of this company, in every page of meetings in the cache. The row
 * says "2 promises" from it, and nothing when it is 0.
 */
export function changePromiseCounts(
  client: QueryClient,
  companyKey: string,
  change: (count: number) => number,
): void {
  client.setQueriesData<MeetingPage>({ queryKey: queryKeys.companies.meetingLists() }, (page) => {
    if (!page) return page
    let changed = false
    const items = page.items.map((item) => {
      if (item.meeting.company_id !== companyKey) return item
      const before = item.promises ?? 0
      const count = Math.max(0, change(before))
      if (count === before) return item
      changed = true
      return { ...item, promises: count }
    })
    return changed ? { ...page, items } : page
  })
}

/** Every Done, Not a promise and Undo on its way to the server. */
export const decidingKey = () => [...promisesKey(), 'decide'] as const

/** Done, Not a promise, or open again (Undo). Nothing goes to HubSpot, and twice is fine. */
export function decidePromiseOptions() {
  return mutationOptions<ClientPromise, ApiProblem, { id: string; state: PromiseState }>({
    mutationKey: decidingKey(),
    mutationFn: async ({ id, state }) =>
      unwrap(
        await api.PATCH('/companies/promises/{promise_id}', {
          params: { path: { promise_id: id } },
          body: { state },
        }),
      ),
  })
}

/**
 * The task made for a promise is in HubSpot (`writeId`: the `id` in the card's answer), so the
 * promise says "In HubSpot tasks" at once and offers no second one. If the server can't join the
 * two, nothing is said: the morning's look finds the task by its words.
 */
export async function joinPromiseTask(
  client: QueryClient,
  promiseId: string,
  writeId: string,
): Promise<void> {
  const show = (change: (promise: ClientPromise) => ClientPromise): void => {
    client.setQueriesData<CompanyPromises>({ queryKey: promisesKey() }, (list) =>
      list
        ? {
            ...list,
            promises: list.promises.map((one) => (one.id === promiseId ? change(one) : one)),
          }
        : list,
    )
  }
  show((promise) => ({ ...promise, task_state: 'open' }))
  try {
    const joined = unwrap(
      await api.PUT('/companies/promises/{promise_id}/task', {
        params: { path: { promise_id: promiseId } },
        body: { write_id: writeId },
      }),
    )
    show(() => joined)
  } catch {
    void client.invalidateQueries({ queryKey: promisesKey() })
  }
}
