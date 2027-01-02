/**
 * The bookings on their way, on the week (PLAN-V41 T1-2, choice 2): the meeting shows, marked
 * "Booking…", as soon as the server's check has its time. Plain functions, so each rule has its
 * case.
 *
 * - **Nothing is drawn twice.** Once the week itself has the meeting, only the week's is drawn.
 *   Until then a booked one stays here, as booked, so it never blinks out between the two.
 * - **A move** shows the meeting at its new time. When that is in another week, it stays where it
 *   is, marked "Moving…", until it has moved.
 * - **Nobody knows, or something to fix:** nothing is drawn. The week says only what is so, and the
 *   message says the rest.
 */
import type { Booking } from '@/api/hooks/bookings'
import type { CalendarEvent } from '@/api/hooks/calendar'
import { piecesOf } from '../layout'
import type { WeekEvent } from '../marks'
import type { OnItsWay } from './way'
import { PLACE_WORDS } from './words'

/** Its id on the week until Outlook's own is here: the same from the press to the end. */
function idOf(way: OnItsWay): string {
  return `on-its-way:${way.key}`
}

function sameMoment(a: string, b: string): boolean {
  return Date.parse(a) === Date.parse(b)
}

/** As `events` has it, with this one changed, or added when it isn't there. */
function put(events: readonly WeekEvent[], at: WeekEvent | undefined, to: WeekEvent): WeekEvent[] {
  return at === undefined ? [...events, to] : events.map((event) => (event === at ? to : event))
}

/** The meeting as the check has it, before any of it is in Outlook. */
function fromCheck(way: OnItsWay): WeekEvent | null {
  const { check } = way
  if (!check?.starts_at || !check.ends_at) return null
  return {
    id: idOf(way),
    title: check.title,
    starts_at: check.starts_at,
    ends_at: check.ends_at,
    all_day: false,
    busy: true,
    tentative: false,
    place: check.place?.trim() || PLACE_WORDS[check.place_kind],
    booked_here: false,
    booking_id: null,
    company_name: way.name,
  }
}

/** The meeting as the server has it, until the week is read again. */
function fromBooking(booking: Booking, id: string): WeekEvent {
  return {
    id,
    title: booking.title,
    starts_at: booking.starts_at,
    ends_at: booking.ends_at,
    all_day: false,
    busy: true,
    tentative: false,
    place: booking.place?.trim() || PLACE_WORDS[booking.place_kind],
    booked_here: true,
    booking_id: booking.id,
    company_name: booking.company?.name ?? null,
  }
}

/** One booking on the week. `isHere`: whether an event is on one of the days shown. */
function withOne(
  events: readonly WeekEvent[],
  way: OnItsWay,
  isHere: (event: WeekEvent) => boolean,
): readonly WeekEvent[] {
  const known = way.booking?.id ?? way.bookingId
  const own = known === null ? undefined : events.find((event) => event.booking_id === known)
  if (way.phase === 'booked' || way.phase === 'finish') {
    const { booking } = way
    if (booking === null || (own && sameMoment(own.starts_at, booking.starts_at))) return events
    return put(events, own, { ...fromBooking(booking, own?.id ?? idOf(way)) })
  }
  if (way.phase !== 'holding' && way.phase !== 'checking' && way.phase !== 'sending') return events
  const next = fromCheck(way)
  if (way.moving) {
    if (next !== null && isHere(next)) {
      return put(events, own, {
        ...(own ?? next),
        starts_at: next.starts_at,
        ends_at: next.ends_at,
        place: next.place,
        onItsWay: 'moving',
      })
    }
    return own ? put(events, own, { ...own, onItsWay: 'moving' }) : events
  }
  if (next === null) return events
  // Outlook may have it before its answer is here, when the week is read again meanwhile.
  const there = events.find(
    (event) =>
      !event.all_day &&
      event.title === next.title &&
      sameMoment(event.starts_at, next.starts_at) &&
      sameMoment(event.ends_at, next.ends_at),
  )
  return put(events, there, { ...(there ?? next), onItsWay: 'booking' })
}

/** The week's events, with every booking on its way where it will be. */
export function withOnItsWay(
  events: readonly CalendarEvent[],
  ways: readonly OnItsWay[],
  days: readonly string[],
  zone: string,
): readonly WeekEvent[] {
  return ways.reduce<readonly WeekEvent[]>(
    (now, way) => withOne(now, way, (event) => piecesOf(event, days, zone).length > 0),
    events,
  )
}
