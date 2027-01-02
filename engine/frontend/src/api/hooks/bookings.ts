/**
 * Booking a client meeting (PLAN-V35 T6-4 to T6-8, choices 41 to 46): the draft the booking card
 * shows, book, move, cancel and finish, my free times, the brief before a meeting and "How did it
 * go?" after it. A file of its own, beside `./calendar`: the week view and Home's card never load
 * it, only the booking card and what opens it.
 *
 * - **The draft is a read.** `POST /calendar/bookings/draft` saves and sends nothing, so it is a
 *   query, keyed by what the card knows so far: the same card twice asks once. Only the draft
 *   carries the guest's email, and the browser never sends one back. It doesn't ask Outlook, so it
 *   answers at once (PLAN-V41 T1-3).
 * - **Outlook is asked on its own** (PLAN-V41 T1-3): `POST /calendar/clash` says whether the time
 *   is free, and nothing waits for it. The server keeps what it read for 30 seconds.
 * - **A booking is sent under a key the card makes once** (`send_key`). The same key again books
 *   nothing new: the server answers 200 with the first booking, and `repeated` says so here. A
 *   move and a cancel have their own key (`change_key`), for the same reason.
 * - **Booking and moving are plain functions, not hooks** (PLAN-V41 T1-2): the card has closed by
 *   the time they go, so the store of bookings on their way sends them (`on-its-way.ts`).
 * - **Outlook not answering is two things.** A clash or a list that can't be read is a 503
 *   (`outlook_unavailable`). A booking Outlook never confirmed is an answer: `status` is
 *   `sending`, and Finish does only what is missing, with never a second invite.
 * - **After any change** the week, my bookings, Meetings and Today are asked again
 *   (`bookingsChanged`), so each shows it at once.
 */
import {
  keepPreviousData,
  queryOptions,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys, shouldRetry } from '../query'
import type { Schemas } from '../types'
import { refreshAiWorkSoon } from './ai-work'
import { todayItemsChanged } from './assistant'
import { calendarKeys, isOutlookDown } from './calendar'

export type Booking = Schemas['BookingOut']
export type BookingDraft = Schemas['BookingDraftOut']
export type BookingDraftIn = Schemas['BookingDraftIn']
export type BookingIn = Schemas['BookingIn']
export type BookingMoveIn = Schemas['BookingMoveIn']
export type BookingDraftProblem = Schemas['BookingDraftProblem']
/** Something to know before booking, like a link that isn't on Zoom's own site. It stops nothing. */
export type BookingDraftWarning = Schemas['BookingDraftWarning']
export type BookingGuest = Schemas['BookingDraftContact']
export type BookingSource = BookingIn['source']
export type PlaceKind = BookingDraft['place_kind']
/** The platform of an online meeting: Microsoft Teams, Zoom or Google Meet (PLAN-V41 T2-8). */
export type OnlineWith = NonNullable<BookingDraft['online_with']>
export type BookingWhen = 'upcoming' | 'past' | 'all'
export type Clash = Schemas['Clash']
export type ClashIn = Schemas['ClashIn']
/** Whether one time is free in my Outlook, and what else is on then. */
export type ClashCheck = Schemas['ClashOut']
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
  clashes: () => [...calendarKeys.all, 'clash'] as const,
  clash: (body: ClashIn | null) => [...calendarKeys.all, 'clash', body] as const,
  lists: () => [...calendarKeys.all, 'bookings'] as const,
  list: (when: BookingWhen) => [...calendarKeys.all, 'bookings', when] as const,
  one: (id: string) => [...calendarKeys.all, 'booking', id] as const,
  brief: (id: string) => [...calendarKeys.all, 'booking', id, 'brief'] as const,
  allFreeTimes: () => [...calendarKeys.all, 'free-times'] as const,
  freeTimes: (minutes: number | null, place: PlaceKind, day: string | null = null) =>
    [...calendarKeys.all, 'free-times', minutes, place, day] as const,
  /** My deals with no next meeting, each with a free time (`./no-next-meeting`, PLAN-V41 T2-10). */
  noNextMeeting: () => [...calendarKeys.all, 'no-next-meeting'] as const,
}

/** People, companies and what was said of a time: half a minute is fresh. */
const DRAFT_FRESH_MS = 30_000
/** Outlook changes outside Contour. The server keeps what it read for as long as this. */
const CLASH_FRESH_MS = 30_000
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

/** The booking card, checked by code: who, when, where, and what is missing. */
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

/**
 * Whether one time is free in my Outlook: what else is on then, or that Outlook must be connected
 * again. Nothing waits for it, and a clash never stops a booking.
 */
export function clashQueryOptions(body: ClashIn | null) {
  return queryOptions({
    queryKey: bookingKeys.clash(body),
    queryFn:
      body === null
        ? skipToken
        : async ({ signal }): Promise<ClashCheck> =>
            unwrap(await api.POST('/calendar/clash', { body, signal })),
    staleTime: CLASH_FRESH_MS,
    retry: retryUnlessOutlookDown,
  })
}

/** `body` null: there is no time to ask about yet. */
export function useClash(body: ClashIn | null) {
  return useQuery(clashQueryOptions(body))
}

/**
 * My free times: the best 3, for a meeting of this length at this kind of place. `minutes` null:
 * the length in Settings, which the answer names, so the same question with that length is answered
 * too (the booking card that call prep's times open). `day`: the day that was picked, whose times
 * come first (PLAN-V41 T2-11). Null: the next 5 working days.
 */
export function freeTimesQueryOptions(
  minutes: number | null = null,
  place: PlaceKind = 'their_office',
  day: string | null = null,
) {
  return queryOptions({
    queryKey: bookingKeys.freeTimes(minutes, place, day),
    queryFn: async ({ signal, client }): Promise<FreeTimes> => {
      const times = unwrap(
        await api.GET('/calendar/free-times', {
          params: {
            query: {
              ...(minutes === null ? {} : { minutes }),
              place_kind: place,
              ...(day === null ? {} : { day }),
            },
          },
          signal,
        }),
      )
      if (minutes === null) {
        client.setQueryData(bookingKeys.freeTimes(times.minutes, place, day), times)
      }
      return times
    },
    staleTime: FREE_TIMES_FRESH_MS,
    retry: retryUnlessOutlookDown,
  })
}

export function useFreeTimes(
  minutes: number | null = null,
  place: PlaceKind = 'their_office',
  enabled = true,
  day: string | null = null,
) {
  return useQuery({ ...freeTimesQueryOptions(minutes, place, day), enabled })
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

/** After Sync: what the booking card read from Outlook is asked again when it is next needed. */
export function outlookReadAgain(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: bookingKeys.clashes() })
  void client.invalidateQueries({ queryKey: bookingKeys.allFreeTimes() })
  void client.invalidateQueries({ queryKey: bookingKeys.noNextMeeting() })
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

async function moveMeeting(id: string, body: BookingMoveIn): Promise<Booked> {
  const moved = unwrap(
    await api.POST('/calendar/bookings/{booking_id}/move', {
      params: { path: { booking_id: id } },
      body,
    }),
  )
  return { booking: moved, repeated: false }
}

/** What the booking card sends: a new meeting, or a move of one I booked. */
export type BookingSend =
  { kind: 'book'; body: BookingIn } | { kind: 'move'; id: string; body: BookingMoveIn }

/** What every change to a booking does once it is answered, whoever sent it. */
function changeOptions<Out, In>(client: QueryClient, bookingOf: (out: Out) => Booking) {
  return {
    onSuccess: (out: Out) => {
      keep(client, bookingOf(out))
    },
    // A refusal may have saved a failed booking too, so the lists are read again either way.
    onSettled: () => {
      bookingsChanged(client)
    },
  } satisfies UseMutationOptions<Out, ApiProblem, In>
}

/**
 * Runs a change outside React, for a card that has closed. It goes through the mutation cache as a
 * hook's does, so a session that ended and a server out of reach are noticed as everywhere else.
 * `networkMode: 'always'`: with no connection it fails now. The library's own way is to keep it and
 * send it when the connection is back, which could be an hour later, when nobody expects it.
 */
function change<Out, In>(
  client: QueryClient,
  options: UseMutationOptions<Out, ApiProblem, In>,
  body: In,
): Promise<Out> {
  return client
    .getMutationCache()
    .build(client, { ...options, networkMode: 'always', retry: false })
    .execute(body)
}

/** Sends a booking or a move, for the store of bookings on their way (PLAN-V41 T1-2). */
export function sendBooking(client: QueryClient, send: BookingSend): Promise<Booked> {
  return change<Booked, BookingSend>(
    client,
    {
      mutationFn: (now) =>
        now.kind === 'move' ? moveMeeting(now.id, now.body) : bookMeeting(now.body),
      ...changeOptions<Booked, BookingSend>(client, ({ booking }) => booking),
    },
    send,
  )
}

async function finishMeeting(id: string): Promise<Booking> {
  return unwrap(
    await api.POST('/calendar/bookings/{booking_id}/finish', {
      params: { path: { booking_id: id } },
    }),
  )
}

/** Finish, from the same store: only what is missing, and never a second invite. */
export function finishBooking(client: QueryClient, id: string): Promise<Booking> {
  return change<Booking, string>(
    client,
    {
      mutationFn: finishMeeting,
      ...changeOptions<Booking, string>(client, (booking) => booking),
    },
    id,
  )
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
    mutationFn: finishMeeting,
    ...changeOptions<Booking, string>(client, (booking) => booking),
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
    onSuccess: ({ booking, status }) => {
      keep(client, booking)
      // Its thank-you email starts a moment after, with the panel open or closed.
      if (status === 'done') refreshAiWorkSoon(client)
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
