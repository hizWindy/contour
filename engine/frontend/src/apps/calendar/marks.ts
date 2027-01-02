/**
 * The marks an event can carry on the week view (PLAN-V35 T6-9), each an icon and a word, never
 * colour alone: a client meeting booked here, a tentative event, and one Outlook shows as free.
 * And one that is only on its way there, or on its way to a new time (PLAN-V41 T1-2).
 */
import { CalendarCheck, CalendarClock, Circle, CircleDashed, type LucideIcon } from 'lucide-react'
import type { CalendarEvent } from '@/api/hooks/calendar'
import { BOOKING_MARK, MOVING_MARK, ON_ITS_WAY_WORDS } from './booking/mark-words'
import { BOOKED_HERE, FREE, MARK_WORDS, TENTATIVE } from './words'

/** An event on the week. `onItsWay`: Outlook hasn't confirmed it yet (`booking/on-the-week.ts`). */
export type WeekEvent = CalendarEvent & { onItsWay?: 'booking' | 'moving' }

export type MarkId = 'booking' | 'moving' | 'booked' | 'tentative' | 'free'

export const MARKS: Readonly<Record<MarkId, { icon: LucideIcon; label: string; words: string }>> = {
  booking: { icon: CalendarClock, label: BOOKING_MARK, words: ON_ITS_WAY_WORDS.booking },
  moving: { icon: CalendarClock, label: MOVING_MARK, words: ON_ITS_WAY_WORDS.moving },
  booked: { icon: CalendarCheck, label: BOOKED_HERE, words: MARK_WORDS.booked },
  tentative: { icon: CircleDashed, label: TENTATIVE, words: MARK_WORDS.tentative },
  free: { icon: Circle, label: FREE, words: MARK_WORDS.free },
}

/** An event's marks, the one that matters most first. */
export function marksOf(event: WeekEvent): MarkId[] {
  const marks: MarkId[] = []
  if (event.onItsWay) marks.push(event.onItsWay)
  else if (event.booked_here) marks.push('booked')
  if (event.tentative) marks.push('tentative')
  if (!event.busy) marks.push('free')
  return marks
}
