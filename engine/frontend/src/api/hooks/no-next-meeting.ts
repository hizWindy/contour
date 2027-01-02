/**
 * My open deals with no next meeting, each with a free time to book (PLAN-V41 T2-10, choice 27):
 * `GET /companies/deals/no-next-meeting`. A file of its own, so only the list on Calendar loads it.
 *
 * - **The server picks the deals, their order and their times.** Nothing is worked out here.
 * - **One read asks Outlook once at most,** so it is slower than the page's other reads. It is asked
 *   for when the list is opened, or is about to be, and never holds the page back.
 * - **Asked again after a booking,** because a deal leaves the list as soon as its company has a
 *   meeting (the key is one of Calendar's: `bookingsChanged`), after Sync, and when a read of
 *   HubSpot's meetings has ended.
 */
import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { api, unwrap } from '../client'
import type { Schemas } from '../types'
import { bookingKeys } from './bookings'

export type NoNextMeeting = Schemas['NoNextMeeting']
/** An open deal of mine, with its own free time when there is one. */
export type DealToMeet = Schemas['DealToMeet']
/** Where the free times come from, or why there are none. */
export type DealTimes = Schemas['DealTimes']

/** The free times are Outlook's: a minute, as the booking card's own. */
const FRESH_MS = 60_000

export function noNextMeetingQueryOptions() {
  return queryOptions({
    queryKey: bookingKeys.noNextMeeting(),
    queryFn: async ({ signal }): Promise<NoNextMeeting> =>
      unwrap(await api.GET('/companies/deals/no-next-meeting', { signal })),
    staleTime: FRESH_MS,
  })
}

/** `enabled`: the list is open, and this person has the Deals tick. */
export function useNoNextMeeting(enabled: boolean) {
  return useQuery({ ...noNextMeetingQueryOptions(), enabled })
}

/** On the way to the list: it opens with its answer, or sooner to it. */
export function readNoNextMeetingAhead(client: QueryClient): void {
  void client.prefetchQuery(noNextMeetingQueryOptions())
}

/** For the page: HubSpot's meetings were read again, so another deal may have a meeting now. */
export function useDealsAfterSync(syncing: boolean): void {
  const client = useQueryClient()
  const before = useRef(syncing)
  useEffect(() => {
    if (before.current && !syncing) {
      void client.invalidateQueries({ queryKey: bookingKeys.noNextMeeting() })
    }
    before.current = syncing
  }, [client, syncing])
}
