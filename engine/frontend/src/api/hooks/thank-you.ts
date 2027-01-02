/**
 * My thank-you email after a meeting (PLAN-V41 T3-4, choice 36): the draft that waits once I sent a
 * meeting's notes, or answered "How did it go?". Contour emails no client: I copy it, and send it
 * from Outlook. Behind the Meetings tick, in Calendar too: without it, don't ask.
 *
 * - **Which one:** a meeting has one draft. Meetings asks by HubSpot's id, and Calendar by the id of
 *   its booking. The two are two entries here, so an answer goes in each entry that has the draft.
 * - **`state: 'none'`** means show nothing at all, not even a heading.
 * - **While it is written** it is asked for again every 2 seconds. With a `body` there already, new
 *   notes are going in, and the old words stay on screen.
 * - **It sits under Meetings' key,** so a follow-up sent in Calendar reads it again with the rows,
 *   which say whether a meeting has one (`MeetingItem.thank_you`).
 *
 * Reading it is free. Only "Try again" has Claude write.
 */
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { FRESH_MS, queryKeys } from '../query'
import type { Schemas } from '../types'

export type ThankYou = Schemas['ThankYouOut']
/** My own words: the subject, the email, or both. What isn't given stays as it is. */
export type ThankYouChange = Schemas['ThankYouPatch']

/** The meeting it is about: HubSpot's id, or the id of a booking made in Contour. */
export type ThankYouOf = { meetingId: string } | { bookingId: string }

/** How often it is asked for while it is being written. */
export const THANK_YOU_POLL_MS = 2_000

/** Every meeting's. */
const thankYousKey = () => [...queryKeys.companies.meetings(), 'thank-you'] as const

export function thankYouQueryOptions(of: ThankYouOf) {
  return queryOptions({
    queryKey: [...thankYousKey(), of] as const,
    queryFn: async ({ signal }): Promise<ThankYou> =>
      unwrap(
        await api.GET('/companies/meetings/thank-you', {
          params: {
            query: 'meetingId' in of ? { meeting_id: of.meetingId } : { booking_id: of.bookingId },
          },
          signal,
        }),
      ),
  })
}

/** One meeting's draft. `enabled: false`: nothing is asked. */
export function useThankYou(of: ThankYouOf, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    ...thankYouQueryOptions(of),
    enabled,
    refetchInterval: ({ state }) => (state.data?.state === 'drafting' ? THANK_YOU_POLL_MS : false),
    // Opened again, from "Thank-you email ready": what was kept still says it is being written.
    staleTime: ({ state }) => (state.data?.state === 'drafting' ? 0 : FRESH_MS),
  })
}

/** Puts an answer in each entry that holds the same draft. */
async function keep(client: QueryClient, answer: ThankYou): Promise<void> {
  // A read still on its way was answered before this, and would put the older words on top.
  await client.cancelQueries({ queryKey: thankYousKey() })
  client.setQueriesData<ThankYou>({ queryKey: thankYousKey() }, (before) =>
    before?.id === answer.id ? answer : before,
  )
}

/**
 * Saves my words. From then on nothing writes over them, and there is no Try again. One save at a
 * time for a draft (`scope`), in the order they were typed, so an older one never lands on top.
 */
export function useEditThankYou(id: string) {
  const client = useQueryClient()
  return useMutation<ThankYou, ApiProblem, ThankYouChange>({
    scope: { id: `thank-you-${id}` },
    mutationFn: async (words) =>
      unwrap(
        await api.PATCH('/companies/meetings/thank-you/{draft_id}', {
          params: { path: { draft_id: id } },
          body: words,
        }),
      ),
    onSuccess: (answer) => keep(client, answer),
  })
}

/** Writes it once more, after a writing that failed (`can_try_again`). */
export function useTryThankYouAgain() {
  const client = useQueryClient()
  return useMutation<ThankYou, ApiProblem, string>({
    mutationFn: async (id) =>
      unwrap(
        await api.POST('/companies/meetings/thank-you/{draft_id}/try-again', {
          params: { path: { draft_id: id } },
        }),
      ),
    onSuccess: (answer) => keep(client, answer),
    onError: () => {
      // It was changed, or it is being written already: show what is there now.
      void client.invalidateQueries({ queryKey: thankYousKey() })
    },
  })
}
