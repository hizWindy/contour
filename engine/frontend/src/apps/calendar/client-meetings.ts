/**
 * Client meetings among the events of Outlook (PLAN-V41 T2-2, choices 12 and 13): one meeting, one
 * box. Plain functions with no screen, so each rule has its test.
 *
 * - **The same meeting** is the one of my booking, or else the one with the same start and the same
 *   title. It is drawn once, as Outlook has it, and it carries what we know: its company and its
 *   step.
 * - **One that Outlook doesn't have** is drawn too, from our own copy: Outlook may not be
 *   connected, and a meeting in HubSpot may never have been in it. With no end time it is an hour
 *   long, as the server counts it for its step.
 * - **A cancelled one** shows only while Outlook still has it. Table has the rest, behind its
 *   filter.
 * - **The step is the server's** (`MeetingRangeItem.step`). It is never worked out here.
 */
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import type { WeekEvent } from './marks'
import { wallTime } from './time'
import { whereWords } from './view-words'

/** How long a meeting with no end time counts as: the server's own rule (`meeting_step.py`). */
const NO_END_MS = 60 * 60_000

/** The same minute. Never for a start that can't be read. */
function sameStart(one: string, other: string): boolean {
  const minute = (at: string): number => Math.floor(Date.parse(at) / 60_000)
  return minute(one) === minute(other)
}

/** A title as words to compare: no capitals, and one space between them. */
const plain = (title: string): string => title.trim().replaceAll(/\s+/g, ' ').toLowerCase()

// What our copy of HubSpot has in place of a contact detail (`core/scrub.py`, with its patterns).
const EMAIL = /[\w.+'-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,10}/g
const PHONE = /(?<!\w)\+?\(?\d[\d\s()./-]{6,}\d(?!\w)/g
const withoutContacts = (title: string): string =>
  title
    .replaceAll(EMAIL, '[email left out]')
    .replaceAll(PHONE, (found) =>
      found.replaceAll(/\D/g, '').length >= 8 ? '[number left out]' : found,
    )

/** The same title. Ours never holds an email address or a phone number, and Outlook's may. */
function sameTitle(outlooks: string, ours: string): boolean {
  const kept = plain(ours)
  return plain(outlooks) === kept || plain(withoutContacts(outlooks)) === kept
}

/** When a meeting ends: its own end, or an hour after it starts. */
export function endOf(item: Pick<MeetingRangeItem, 'starts_at' | 'ends_at'>): string {
  const start = Date.parse(item.starts_at)
  const end = item.ends_at === null ? Number.NaN : Date.parse(item.ends_at)
  if (end > start) return new Date(end).toISOString()
  return Number.isNaN(start) ? item.starts_at : new Date(start + NO_END_MS).toISOString()
}

/** The ones that start on these days. An answer holds whole weeks, so a day or a month picks its own. */
export function itemsOn(
  items: readonly MeetingRangeItem[],
  days: readonly string[],
  zone: string,
): MeetingRangeItem[] {
  const own = new Set(days)
  return items.filter((item) => own.has(wallTime(item.starts_at, zone)?.day ?? ''))
}

/** A meeting of our own copy as an event, for one that Outlook doesn't have. Its key is its id. */
export function asEvent(item: MeetingRangeItem): WeekEvent {
  return {
    id: item.key,
    title: item.title,
    starts_at: item.starts_at,
    ends_at: endOf(item),
    all_day: false,
    busy: true,
    tentative: false,
    place: whereWords(item),
    booked_here: item.booked_here,
    booking_id: item.booking_id,
    company_name: item.company_name,
    client: item,
  }
}

/** An event of Outlook that is this meeting: its own words and times, with what we know of it. */
function joined(event: WeekEvent, item: MeetingRangeItem): WeekEvent {
  return {
    ...event,
    place: event.place ?? whereWords(item),
    booked_here: event.booked_here || item.booked_here,
    booking_id: event.booking_id ?? item.booking_id,
    company_name: event.company_name ?? item.company_name,
    client: item,
  }
}

export function withClientMeetings(
  events: readonly WeekEvent[],
  items: readonly MeetingRangeItem[],
): readonly WeekEvent[] {
  if (items.length === 0) return events
  const found = new Map<WeekEvent, MeetingRangeItem>()
  const left: MeetingRangeItem[] = []
  for (const item of items) {
    const own =
      item.booking_id === null
        ? undefined
        : events.find((event) => event.booking_id === item.booking_id && !found.has(event))
    if (own) found.set(own, item)
    else left.push(item)
  }
  // One that was cancelled and booked again has the same start and title as the new one: the new
  // one is looked for first.
  const live = left.filter((item) => item.step !== 'cancelled')
  const cancelled = left.filter((item) => item.step === 'cancelled')
  const alone: MeetingRangeItem[] = []
  for (const item of [...live, ...cancelled]) {
    const event = events.find(
      (at) =>
        !at.all_day &&
        !found.has(at) &&
        (at.booking_id === null || item.booking_id === null) &&
        sameStart(at.starts_at, item.starts_at) &&
        sameTitle(at.title, item.title),
    )
    if (event) found.set(event, item)
    else if (item.step !== 'cancelled') alone.push(item)
  }
  return [
    ...events.map((event) => {
      const item = found.get(event)
      return item ? joined(event, item) : event
    }),
    ...alone.map(asEvent),
  ]
}
