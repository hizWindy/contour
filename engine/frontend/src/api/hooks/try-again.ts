/**
 * Call logs' Try again (PLAN-V41 T3-1, choices 31 to 33): who to ring again, and when. The server
 * reads our own tables only, so it is free: no AI, and nothing is asked of HubSpot.
 *
 * - **The list** (`GET /companies/try-again`) comes 25 at a time, the best to ring first. Its
 *   `total` is the tab's count, so the page reads the first 25 as it opens (`useTryAgainCount`).
 * - **It sits under the call notes' key,** so a call that is saved, changed, sent or removed has
 *   it read again with the other lists (`refreshCallNoteLists`).
 * - **Stop trying** (`POST /companies/try-again/stops`) takes one person off my own list. Undo is
 *   the DELETE. Nothing goes to HubSpot. What happens on screen is `call-logs/stop-trying.ts`.
 *
 * In a file of its own: only Call logs asks for it.
 */
import {
  infiniteQueryOptions,
  mutationOptions,
  useInfiniteQuery,
  type InfiniteData,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { Schemas } from '../types'

export type TryAgain = Schemas['TryAgain']
export type TryAgainItem = Schemas['TryAgainItem']
/** Who to stop ringing: the row's contact, or its company when the call named nobody. */
export type StopTryingIn = Schemas['StopTryingIn']
/** The list as the cache keeps it: the pages that are in, in order. */
export type TryAgainPages = InfiniteData<TryAgain, number>

/** "Show more" brings this many more (choice 33). */
export const TRY_AGAIN_PAGE_SIZE = 25

/** The list's key. It matches `refreshCallNoteLists`, which names it too. */
export const tryAgainKey = () => [...queryKeys.companies.callNotes(), 'try-again'] as const

export function tryAgainQueryOptions() {
  return infiniteQueryOptions({
    queryKey: tryAgainKey(),
    queryFn: async ({ pageParam, signal }): Promise<TryAgain> =>
      unwrap(
        await api.GET('/companies/try-again', {
          params: { query: { limit: TRY_AGAIN_PAGE_SIZE, offset: pageParam } },
          signal,
        }),
      ),
    initialPageParam: 0,
    // By how many are here, not by page: someone taken off leaves the server's list one shorter.
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((count, page) => count + page.items.length, 0)
      return loaded < last.total && last.items.length > 0 ? loaded : undefined
    },
  })
}

export function useTryAgain() {
  return useInfiniteQuery(tryAgainQueryOptions())
}

/** How many people there are to ring again: the tab's count. It draws only when the count moves. */
export function useTryAgainCount(enabled: boolean) {
  return useInfiniteQuery({
    ...tryAgainQueryOptions(),
    enabled,
    select: (list) => list.pages.at(-1)?.total ?? 0,
  })
}

/** Stop trying: 201 with the id that Undo takes back. Pressed twice, it is one. */
export function stopTryingOptions() {
  return mutationOptions<string, ApiProblem, StopTryingIn>({
    mutationKey: [...tryAgainKey(), 'stop'],
    mutationFn: async (who) =>
      unwrap(await api.POST('/companies/try-again/stops', { body: who })).id,
  })
}

/** Undo: they are on my list again, when the rules still have them on it. Twice is fine. */
export function undoStopTryingOptions() {
  return mutationOptions<void, ApiProblem, string>({
    mutationKey: [...tryAgainKey(), 'undo'],
    mutationFn: async (id) => {
      unwrap(
        await api.DELETE('/companies/try-again/stops/{stop_id}', {
          params: { path: { stop_id: id } },
        }),
      )
    },
  })
}
