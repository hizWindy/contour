/**
 * The marks an event can carry on Calendar (PLAN-V35 T6-9), each an icon and a word, never colour
 * alone: a client meeting's step (PLAN-V41 T2-2), one booked here, a tentative event, and one
 * Outlook shows as free. And one that is only on its way there, or on its way to a new time
 * (PLAN-V41 T1-2).
 */
import { CalendarCheck, CalendarClock, Circle, CircleDashed, type LucideIcon } from 'lucide-react'
import type { CalendarEvent } from '@/api/hooks/calendar'
import type { MeetingRangeItem, MeetingStep } from '@/api/hooks/meetings'
import { BOOKING_MARK, MOVING_MARK, ON_ITS_WAY_WORDS } from './booking/mark-words'
import { STEPS } from './steps'
import { BOOKED_HERE, FREE, MARK_WORDS, TENTATIVE } from './words'

/**
 * An event on the page. `client`: it is this client meeting, with its step (`client-meetings.ts`);
 * left out for any other event, and for someone without the Meetings tick. `onItsWay`: Outlook
 * hasn't confirmed it yet (`booking/on-the-week.ts`).
 */
export type WeekEvent = CalendarEvent & {
  client?: MeetingRangeItem
  onItsWay?: 'booking' | 'moving'
}

export type MarkId = 'booking' | 'moving' | 'booked' | 'tentative' | 'free' | MeetingStep

export const MARKS: Readonly<Record<MarkId, { icon: LucideIcon; label: string; words: string }>> = {
  booking: { icon: CalendarClock, label: BOOKING_MARK, words: ON_ITS_WAY_WORDS.booking },
  moving: { icon: CalendarClock, label: MOVING_MARK, words: ON_ITS_WAY_WORDS.moving },
  ...STEPS,
  booked: { icon: CalendarCheck, label: BOOKED_HERE, words: MARK_WORDS.booked },
  tentative: { icon: CircleDashed, label: TENTATIVE, words: MARK_WORDS.tentative },
  free: { icon: Circle, label: FREE, words: MARK_WORDS.free },
}

/** The order the marks are explained in, under the grid. */
const IN_ORDER = Object.keys(MARKS) as MarkId[]

/** An event's marks, the one that matters most first. */
export function marksOf(event: WeekEvent): MarkId[] {
  const marks: MarkId[] = []
  if (event.onItsWay) marks.push(event.onItsWay)
  if (event.client) marks.push(event.client.step)
  if (event.booked_here && !event.onItsWay) marks.push('booked')
  if (event.tentative) marks.push('tentative')
  if (!event.busy) marks.push('free')
  return marks
}

/** A client meeting, by our own copy or because it was booked here. */
export function isClient(event: WeekEvent): boolean {
  return event.client !== undefined || event.booked_here
}

/**
 * The marks that these events' boxes show without a word, so the line under the grid explains
 * them: each box's own icon, and the edges of a tentative one and a free one.
 */
export function marksShown(events: readonly WeekEvent[]): MarkId[] {
  const seen = new Set<MarkId>()
  for (const event of events) {
    marksOf(event).forEach((mark, index) => {
      if (index === 0 || mark === 'tentative' || mark === 'free') seen.add(mark)
    })
  }
  return IN_ORDER.filter((mark) => seen.has(mark))
}
