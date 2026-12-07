/**
 * Booking a client meeting (PLAN-V35 T6-4 to T6-8, choices 41 to 46): the draft the booking card
 * shows, book, move, cancel and finish, my free times, the brief before a meeting and "How did it
 * go?" after it. A file of its own, beside `./calendar`: the week view and Home's card never load
 * it, only the booking card and what opens it.
 *
 * - **The draft is a read.** `POST /calendar/bookings/draft` saves and sends nothing, so it is a
 *   query, keyed by what the card knows so far: the same card twice asks once. Only the draft
 *   carries the guest's email, and the browser never sends one back.
 * - **A booking is sent under a key the card makes once** (`send_key`). The same key again books
 *   nothing new: the server answers 200 with the first booking, and `repeated` says so here. A
 *   move and a cancel have their own key (`change_key`), for the same reason.
 * - **Outlook not answering is two things.** A draft or a list that can't be read is a 503
 *   (`outlook_unavailable`). A booking Outlook never confirmed is an answer: `status` is
 *   `sending`, and Finish does only what is missing, with never a second invite.
 * - **After any change** the week, my bookings, Meetings and Today are asked again
 *   (`bookingsChanged`), so each shows it at once.
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys, shouldRetry } from '../query'
import type { Schemas } from '../types'
import { todayItemsChanged } from './assistant'
import { calendarKeys, isOutlookDown } from './calendar'

export type Booking = Schemas['BookingOut']
export type BookingDraft = Schemas['BookingDraftOut']
export type BookingDraftIn = Schemas['BookingDraftIn']
export type BookingIn = Schemas['BookingIn']
export type BookingMoveIn = Schemas['BookingMoveIn']
export type BookingDraftProblem = Schemas['BookingDraftProblem']
export type BookingGuest = Schemas['BookingDraftContact']
export type BookingSource = BookingIn['source']
export type PlaceKind = BookingDraft['place_kind']
export type BookingWhen = 'upcoming' | 'past' | 'all'
export type Clash = Schemas['Clash']
export type FreeTimes = Schemas['FreeTimesOut']
export type FreeSlot = Schemas['Slot']
export type BookingBrief = Schemas['BookingBriefOut']
export type FollowUpCard = Schemas['BookingFollowUpCard']
export type FollowUpTask = Schemas['BookingFollowUpTask']
export type FollowUpSend = Schemas['BookingFollowUpSend']
export type FollowUpSent = Schemas['BookingFollowUpSent']

/** Every key starts with `calendar`, so `calendarChanged` refreshes these too. */
export const bookingKeys = {
  drafts: () => [...calendarKeys.all, 'booking-draft'] as const,
  draft: (body: BookingDraftIn) => [...calendarKeys.all, 'booking-draft', body] as const,
  lists: () => [...calendarKeys.all, 'bookings'] as const,
  list: (when: BookingWhen) => [...calendarKeys.all, 'bookings', when] as const,
  one: (id: string) => [...calendarKeys.all, 'booking', id] as const,
  brief: (id: string) => [...calendarKeys.all, 'booking', id, 'brief'] as const,
  freeTimes: (minutes: number | null, place: PlaceKind) =>
    [...calendarKeys.all, 'free-times', minutes, place] as const,
}

/** A clash is read from Outlook, which changes outside Contour: half a minute is fresh. */
const DRAFT_FRESH_MS = 30_000
/** Free times come from Outlook too. A minute, as the week's. */
const FREE_TIMES_FRESH_MS = 60_000

/** The server asked Outlook again before it gave up, so the website doesn't ask a third time. */
function retryUnlessOutlookDown(failureCount: number, error: unknown): boolean {
  return !isOutlookDown(error) && shouldRetry(failureCount, error)
}

/** A new key for one send, one move or one cancel: letters, digits and dashes, as the server asks. */
export function newBookingKey(): string {
  return crypto.randomUUID()
}

/** The booking card, checked by code: who, when (with any clash), where, and what is missing. */
export function bookingDraftQueryOptions(body: BookingDraftIn) {
  return queryOptions({
    queryKey: bookingKeys.draft(body),
    queryFn: async ({ signal }): Promise<BookingDraft> =>
      unwrap(await api.POST('/calendar/bookings/draft', { body, signal })),
    staleTime: DRAFT_FRESH_MS,
    retry: retryUnlessOutlookDown,
  })
}

/**
 * The draft for what the card knows so far. While the next one is on its way the last one stays
 * on screen (`isPlaceholderData`), so the card never empties between two picks.
 */
export function useBookingDraft(body: BookingDraftIn, enabled = true) {
  return useQuery({ ...bookingDraftQueryOptions(body), enabled, placeholderData: keepPreviousData })
}

/** My free times: the best 3, for a meeting of this length at this kind of place. */
export function freeTimesQueryOptions(
  minutes: number | null = null,
  place: PlaceKind = 'their_office',
) {
  return queryOptions({
    queryKey: bookingKeys.freeTimes(minutes, place),
    queryFn: async ({ signal }): Promise<FreeTimes> =>
      unwrap(
        await api.GET('/calendar/free-times', {
          params: { query: { ...(minutes === null ? {} : { minutes }), place_kind: place } },
          signal,
        }),
      ),
    staleTime: FREE_TIMES_FRESH_MS,
    retry: retryUnlessOutlookDown,
  })
}

export function useFreeTimes(
  minutes: number | null = null,
  place: PlaceKind = 'their_office',
  enabled = true,
) {
  return useQuery({ ...freeTimesQueryOptions(minutes, place), enabled })
}

/** The meetings I booked here. Never anyone else's. */
export function bookingsQueryOptions(when: BookingWhen = 'upcoming') {
  return queryOptions({
    queryKey: bookingKeys.list(when),
    queryFn: async ({ signal }): Promise<Schemas['BookingPage']> =>
      unwrap(
        await api.GET('/calendar/bookings', { params: { query: { when, limit: 100 } }, signal }),
      ),
  })
}

export function useMyBookings(when: BookingWhen = 'upcoming', enabled = true) {
  return useQuery({ ...bookingsQueryOptions(when), enabled })
}

export function bookingQueryOptions(id: string) {
  return queryOptions({
    queryKey: bookingKeys.one(id),
    queryFn: async ({ signal }): Promise<Booking> =>
      unwrap(
        await api.GET('/calendar/bookings/{booking_id}', {
          params: { path: { booking_id: id } },
          signal,
        }),
      ),
  })
}

/** One meeting I booked. `id` null asks for nothing. */
export function useBooking(id: string | null, enabled = true) {
  return useQuery({ ...bookingQueryOptions(id ?? ''), enabled: enabled && id !== null })
}

/** The brief before a meeting, built by code from saved data: no AI. */
export function bookingBriefQueryOptions(id: string) {
  return queryOptions({
    queryKey: bookingKeys.brief(id),
    queryFn: async ({ signal }): Promise<BookingBrief> =>
      unwrap(
        await api.GET('/calendar/bookings/{booking_id}/brief', {
          params: { path: { booking_id: id } },
          signal,
        }),
      ),
  })
}

export function useBookingBrief(id: string | null) {
  return useQuery({ ...bookingBriefQueryOptions(id ?? ''), enabled: id !== null })
}

/**
 * After a booking, a move, a cancel, a finish or a follow-up: every Calendar read (the week, my
 * bookings, free times, an open draft), Meetings' lists (the "Booked here" mark and the pre-read),
 * and Today's items (the brief, "How did it go?") are asked again.
 */
export function bookingsChanged(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: calendarKeys.all })
  void client.invalidateQueries({ queryKey: queryKeys.companies.meetings() })
  todayItemsChanged(client)
}

function keep(client: QueryClient, booking: Booking): void {
  client.setQueryData(bookingKeys.one(booking.id), booking)
}

export interface Booked {
  booking: Booking
  /** True when this key had booked it before: the server answered 200, and nothing new was sent. */
  repeated: boolean
}

/** Book it. The same `send_key` again books nothing new. */
export async function bookMeeting(body: BookingIn): Promise<Booked> {
  const result = await api.POST('/calendar/bookings', { body })
  return { booking: unwrap(result), repeated: result.response.status === 200 }
}

export function useBookMeeting() {
  const client = useQueryClient()
  return useMutation<Booked, ApiProblem, BookingIn>({
    mutationFn: bookMeeting,
    onSuccess: ({ booking }) => {
      keep(client, booking)
    },
    // A refusal may have saved a failed booking too, so the lists are read again either way.
    onSettled: () => {
      bookingsChanged(client)
    },
  })
}

export function useMoveBooking() {
  const client = useQueryClient()
  return useMutation<Booking, ApiProblem, { id: string; body: BookingMoveIn }>({
    mutationFn: async ({ id, body }) =>
      unwrap(
        await api.POST('/calendar/bookings/{booking_id}/move', {
          params: { path: { booking_id: id } },
          body,
        }),
      ),
    onSuccess: (booking) => {
      keep(client, booking)
    },
    onSettled: () => {
      bookingsChanged(client)
    },
  })
}

export function useCancelBooking() {
  const client = useQueryClient()
  return useMutation<Booking, ApiProblem, { id: string; changeKey: string }>({
    mutationFn: async ({ id, changeKey }) =>
      unwrap(
        await api.POST('/calendar/bookings/{booking_id}/cancel', {
          params: { path: { booking_id: id } },
          body: { change_key: changeKey },
        }),
      ),
    onSuccess: (booking) => {
      keep(client, booking)
    },
    onSettled: () => {
      bookingsChanged(client)
    },
  })
}

/** Finish a half-sent booking: only what is missing, and never a second invite. */
export function useFinishBooking() {
  const client = useQueryClient()
  return useMutation<Booking, ApiProblem, string>({
    mutationFn: async (id) =>
      unwrap(
        await api.POST('/calendar/bookings/{booking_id}/finish', {
          params: { path: { booking_id: id } },
        }),
      ),
    onSuccess: (booking) => {
      keep(client, booking)
    },
    onSettled: () => {
      bookingsChanged(client)
    },
  })
}

/** Sorts my answer to "How did it go?" into one card to check. Nothing is saved or sent. */
export function useSortFollowUp(id: string) {
  return useMutation<FollowUpCard, ApiProblem, Schemas['BookingFollowUpIn']>({
    mutationFn: async (body) =>
      unwrap(
        await api.POST('/calendar/bookings/{booking_id}/follow-up/sort', {
          params: { path: { booking_id: id } },
          body,
        }),
      ),
  })
}

/** Sends the card as I confirmed it to HubSpot. A second send writes only what is missing. */
export function useSendFollowUp(id: string) {
  const client = useQueryClient()
  return useMutation<FollowUpSent, ApiProblem, FollowUpSend>({
    mutationFn: async (body) =>
      unwrap(
        await api.POST('/calendar/bookings/{booking_id}/follow-up/send', {
          params: { path: { booking_id: id } },
          body,
        }),
      ),
    onSuccess: ({ booking }) => {
      keep(client, booking)
    },
    onSettled: () => {
      bookingsChanged(client)
    },
  })
}

/** Closes "How did it go?" for this meeting, with nothing sent. */
export function useSkipFollowUp(id: string) {
  const client = useQueryClient()
  return useMutation<Booking, ApiProblem>({
    mutationFn: async () =>
      unwrap(
        await api.POST('/calendar/bookings/{booking_id}/follow-up/skip', {
          params: { path: { booking_id: id } },
        }),
      ),
    onSuccess: (booking) => {
      keep(client, booking)
    },
    onSettled: () => {
      bookingsChanged(client)
    },
  })
}
