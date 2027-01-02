/**
 * A fake backend for the booking tests (PLAN-V35 T6-4 to T6-8), on top of Calendar's own
 * (`../fake-server.ts`). It answers as the routes do (`apps/calendar/api_bookings.py`), keeps what
 * changes between requests (a booking made, moved, cancelled, finished or followed up), and
 * records every request with what it carried. One `send_key` books once: the same key again
 * answers 200 with the first booking, as the server does. And one meeting is booked once, whatever
 * the key: 409 `already_booked` (PLAN-V41 T1-6). Made-up names only (`fixtures.ts`).
 *
 *     const server = bookingServer({ bookings: [NORTHWIND_BOOKING] })
 *     ... server.booked() lists what each "Book it" sent.
 */
import type {
  Booking,
  BookingBrief,
  BookingDraft,
  BookingDraftIn,
  BookingIn,
  BookingMoveIn,
  ClashCheck,
  ClashIn,
  FollowUpCard,
  FollowUpSend,
  FollowUpSent,
  FreeTimes,
} from '@/api/hooks/bookings'
import {
  calendarServer,
  refused,
  sentTo,
  type CalendarServer,
  type CalendarServerOptions,
  type Sent,
} from '../fake-server'
import {
  bookingOut,
  briefOut,
  clashOut,
  draftOut,
  followUpCard,
  freeTimesOut,
  puts,
  whenLabel,
} from './fixtures'
import { forgetAnswers } from './follow-up-kept'
import { forgetNoteBookings } from './note-bookings'
import { forgetOnItsWay } from './on-its-way'
import { endGuard } from './press-guard'
import { forgetUnsent } from './unsent'

export const BOOKINGS_PATH = '/api/v1/calendar/bookings'
export const DRAFT_PATH = '/api/v1/calendar/bookings/draft'
export const FREE_TIMES_PATH = '/api/v1/calendar/free-times'
export const CLASH_PATH = '/api/v1/calendar/clash'

type Answer<In, Out> = Out | Response | ((body: In) => Out | Response | Promise<Out | Response>)

export interface BookingServerOptions extends CalendarServerOptions {
  /** The meetings booked here so far. */
  bookings?: Booking[]
  /** What the draft answers. Default: a draft that is ready, with the body's own time. */
  draft?: Answer<BookingDraftIn, BookingDraft>
  freeTimes?: Answer<URLSearchParams, FreeTimes>
  /** Whether a time is free. Default: it is. */
  clash?: Answer<ClashIn, ClashCheck>
  /** What a new key's "Book it" answers. Default: 201 with the booking. */
  book?: Answer<BookingIn, Booking>
  move?: Answer<BookingMoveIn, Booking>
  cancel?: Answer<unknown, Booking>
  finish?: Answer<unknown, Booking>
  brief?: Answer<string, BookingBrief>
  sort?: Answer<{ text: string; source: string }, FollowUpCard>
  sendFollowUp?: Answer<FollowUpSend, FollowUpSent>
  skip?: Answer<unknown, Booking>
  /** True: the server does what was asked, and its answer never arrives. */
  lost?: (call: Sent) => boolean
}

export interface BookingServer extends CalendarServer {
  /** Change what the server answers from now on. */
  set: (changes: Partial<BookingServerOptions>) => void
  /** A meeting booked somewhere else meanwhile, like on another computer. */
  add: (booking: Booking) => void
  /** What each `POST /bookings` carried, in order. */
  booked: () => BookingIn[]
  /** What each draft was asked, in order. */
  drafts: () => BookingDraftIn[]
  /** Each time that my calendar was asked about, in order. */
  clashes: () => ClashIn[]
  /** Each write to one booking: `move`, `cancel`, `finish`, `follow-up/send` ... */
  wrote: (what: string) => Sent[]
  /** The bookings as they stand now. */
  bookings: () => Booking[]
}

async function answer<In, Out>(
  given: Answer<In, Out> | undefined,
  body: In,
  otherwise: () => Out,
  status = 200,
): Promise<{ response: Response; value: Out | null }> {
  const value =
    given === undefined
      ? otherwise()
      : typeof given === 'function'
        ? await (given as (body: In) => Out | Response | Promise<Out | Response>)(body)
        : given
  if (value instanceof Response) return { response: value, value: null }
  return { response: Response.json(value, { status }), value }
}

/**
 * For `beforeEach` and `afterEach`: no booking on its way, none kept in this browser, no answer to
 * "How did it go?" kept, and no press held back. They live above the pages, so one test would hand
 * them to the next.
 */
export function forgetBookings(): void {
  forgetOnItsWay()
  forgetUnsent()
  forgetNoteBookings()
  forgetAnswers()
  endGuard()
}

/** The booking that stands for the same meeting, as the server finds it (`booking_store.py`). */
function sameMeeting(bookings: Iterable<Booking>, body: BookingIn): Booking | undefined {
  const note = body.source === 'call_note' ? (body.source_ref ?? null) : null
  const isOfNote = ({ source, source_ref, ends_at }: Booking): boolean =>
    note !== null &&
    source === 'call_note' &&
    source_ref === note &&
    Date.parse(ends_at) > Date.now()
  const isWithGuest = ({ contact, starts_at }: Booking): boolean =>
    Boolean(body.contact_id) &&
    contact?.id === body.contact_id &&
    Date.parse(starts_at) === Date.parse(body.starts_at)
  // One that Outlook refused makes room, and a cancelled one is no meeting any more.
  return [...bookings].find(
    (one) =>
      one.status !== 'cancelled' && one.status !== 'failed' && (isOfNote(one) || isWithGuest(one)),
  )
}

/** In the server's own words (`already_booked` in `booking.py`). */
export function alreadyBooked(stands: Booking, note: string | null = null): Response {
  const { status, source_ref, contact, when_label: when } = stands
  const words =
    status === 'sending'
      ? `The first booking, for ${when}, isn't confirmed yet. Finish it in Calendar.`
      : note !== null && source_ref === note
        ? `This call note's meeting is booked for ${when}. Move it in Calendar.`
        : `You have a meeting with ${contact?.name ?? 'this person'} at that time already: ${when}.`
  return refused(409, 'already_booked', 'Already booked', words)
}

const notFound = (): Response =>
  refused(404, 'booking_not_found', 'Booking not found', "That meeting isn't one you booked here.")

export function bookingServer(options: BookingServerOptions = {}): BookingServer {
  const state: BookingServerOptions = { ...options }
  const bookings = new Map<string, Booking>((options.bookings ?? []).map((b) => [b.id, b]))
  const byKey = new Map<string, string>()

  const routes = async (call: Sent): Promise<Response | undefined> => {
    const response = await route(call)
    if (state.lost?.(call)) throw new TypeError('Failed to fetch')
    return response
  }

  const route = async (call: Sent): Promise<Response | undefined> => {
    const { method, path, search } = call
    if (path === FREE_TIMES_PATH && method === 'GET') {
      return (await answer(state.freeTimes, search, () => freeTimesOut())).response
    }
    if (path === CLASH_PATH && method === 'POST') {
      return (await answer(state.clash, call.body as ClashIn, () => clashOut())).response
    }
    if (path === DRAFT_PATH && method === 'POST') {
      const body = (call.body ?? {}) as BookingDraftIn
      return (
        await answer(state.draft, body, () =>
          // A time that was asked for is the draft's own; anything else is Wednesday at 10.
          body.starts_at
            ? draftOut({
                starts_at: body.starts_at,
                ends_at: new Date(
                  Date.parse(body.starts_at) + (body.minutes ?? 60) * 60_000,
                ).toISOString(),
                minutes: body.minutes ?? 60,
              })
            : draftOut(),
        )
      ).response
    }
    if (path === BOOKINGS_PATH && method === 'GET') {
      const items = [...bookings.values()]
      return Response.json({ items, total: items.length, limit: 100, offset: 0 })
    }
    if (path === BOOKINGS_PATH && method === 'POST') {
      const body = call.body as BookingIn
      const before = byKey.get(body.send_key)
      const first = before ? bookings.get(before) : undefined
      // The same key again: the first booking, and nothing new is sent.
      if (first) return Response.json(first, { status: 200 })
      const stands = sameMeeting(bookings.values(), body)
      if (stands) {
        return alreadyBooked(stands, body.source === 'call_note' ? (body.source_ref ?? null) : null)
      }
      const { response, value } = await answer(
        state.book,
        body,
        () =>
          bookingOut({
            title: body.title,
            starts_at: body.starts_at,
            ends_at: body.ends_at,
            when_label: whenLabel(body.starts_at),
            ...puts(body),
            source: body.source,
            source_ref: body.source_ref ?? null,
          }),
        201,
      )
      if (value) {
        bookings.set(value.id, value)
        byKey.set(body.send_key, value.id)
      }
      return response
    }
    if (!path.startsWith(`${BOOKINGS_PATH}/`)) return undefined
    const [id = '', ...rest] = path.slice(BOOKINGS_PATH.length + 1).split('/')
    const what = rest.join('/')
    const booking = bookings.get(id)
    const keep = (value: Booking | null): void => {
      if (value) bookings.set(value.id, value)
    }
    if (what === '' && method === 'GET') return booking ? Response.json(booking) : notFound()
    if (what === 'brief' && method === 'GET') {
      if (!booking && state.brief === undefined) return notFound()
      return (await answer(state.brief, id, () => briefOut({ booking: booking ?? bookingOut() })))
        .response
    }
    if (method !== 'POST') return undefined
    if (!booking) return notFound()
    if (what === 'move') {
      const body = call.body as BookingMoveIn
      const moved = await answer(state.move, body, () => ({
        ...booking,
        status: 'moved' as const,
        // A change that lands ends one that was half-done.
        needs_finish: false,
        error: null,
        starts_at: body.starts_at,
        ends_at: body.ends_at,
        when_label: whenLabel(body.starts_at),
        ...puts(body),
      }))
      keep(moved.value)
      return moved.response
    }
    if (what === 'cancel') {
      const cancelled = await answer(state.cancel, call.body, () => ({
        ...booking,
        status: 'cancelled' as const,
        cancelled_at: '2026-12-07T23:20:00Z',
      }))
      keep(cancelled.value)
      return cancelled.response
    }
    if (what === 'finish') {
      const finished = await answer(state.finish, call.body, () => ({
        ...booking,
        status: booking.status === 'moved' ? ('moved' as const) : ('booked' as const),
        needs_finish: false,
        error: null,
        hubspot_state: 'done' as const,
      }))
      keep(finished.value)
      return finished.response
    }
    if (what === 'follow-up/sort') {
      const body = call.body as { text: string; source: string }
      return (await answer(state.sort, body, () => followUpCard({ booking_id: id }))).response
    }
    if (what === 'follow-up/send') {
      const sent = await answer(state.sendFollowUp, call.body as FollowUpSend, () => ({
        status: 'done' as const,
        detail: null,
        booking: { ...booking, follow_up: 'done' as const },
      }))
      keep(sent.value?.booking ?? null)
      return sent.response
    }
    if (what === 'follow-up/skip') {
      const skipped = await answer(state.skip, call.body, () => ({
        ...booking,
        follow_up: 'skipped' as const,
      }))
      keep(skipped.value)
      return skipped.response
    }
    return undefined
  }

  const server = calendarServer({
    ...options,
    // A test's own routes come after these, like the Assistant's command step.
    routes: async (call) => (await routes(call)) ?? options.routes?.(call),
  })
  return {
    ...server,
    set: (changes) => {
      Object.assign(state, changes)
      server.set(changes)
    },
    add: (booking) => {
      bookings.set(booking.id, booking)
    },
    booked: () => sentTo(server, 'POST', BOOKINGS_PATH).map((call) => call.body as BookingIn),
    drafts: () => sentTo(server, 'POST', DRAFT_PATH).map((call) => call.body as BookingDraftIn),
    clashes: () => sentTo(server, 'POST', CLASH_PATH).map((call) => call.body as ClashIn),
    wrote: (what) =>
      server.sent.filter(
        (call) =>
          call.method === 'POST' &&
          call.path.startsWith(`${BOOKINGS_PATH}/`) &&
          call.path.endsWith(`/${what}`),
      ),
    bookings: () => [...bookings.values()],
  }
}
