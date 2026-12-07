/**
 * The marks an event can carry on the week view (PLAN-V35 T6-9), each an icon and a word, never
 * colour alone: a client meeting booked here, a tentative event, and one Outlook shows as free.
 */
import { CalendarCheck, Circle, CircleDashed, type LucideIcon } from 'lucide-react'
import type { CalendarEvent } from '@/api/hooks/calendar'
import { BOOKED_HERE, FREE, MARK_WORDS, TENTATIVE } from './words'

export type MarkId = 'booked' | 'tentative' | 'free'

export const MARKS: Readonly<Record<MarkId, { icon: LucideIcon; label: string; words: string }>> = {
  booked: { icon: CalendarCheck, label: BOOKED_HERE, words: MARK_WORDS.booked },
  tentative: { icon: CircleDashed, label: TENTATIVE, words: MARK_WORDS.tentative },
  free: { icon: Circle, label: FREE, words: MARK_WORDS.free },
}

/** An event's marks, the one that matters most first. */
export function marksOf(event: CalendarEvent): MarkId[] {
  const marks: MarkId[] = []
  if (event.booked_here) marks.push('booked')
  if (event.tentative) marks.push('tentative')
  if (!event.busy) marks.push('free')
  return marks
}
