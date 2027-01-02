/**
 * Finds the client meeting an address names (PLAN-V41 T2-2), for its panel: the one on the page
 * already, or else its own day is asked for.
 *
 * - **On the page:** the answers the page has are looked through first, so a press in Table or on
 *   Board opens with no wait, and the panel changes with the page.
 * - **Anywhere else** (a pasted link, Today, Plan my day): the meeting's own record says its day, and
 *   that day's meetings are asked for, everyone's. A teammate's booking has no record I may read, so
 *   its address says its day (`on`).
 * - **Everything about it comes from that one list,** so its step is the server's here too.
 */
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { isMissing } from '@/api/client'
import { useBooking } from '@/api/hooks/bookings'
import {
  isFormMissing,
  meetingFormQueryOptions,
  useMeeting,
  useMeetingRange,
  type MeetingRangeItem,
} from '@/api/hooks/meetings'
import type { MeetingKey } from './address'
import { readDay, wallTime } from './time'

/** The meeting, or why there is none to show. */
export type FoundMeeting =
  | { state: 'found'; item: MeetingRangeItem }
  | { state: 'loading' }
  | { state: 'gone' }
  | { state: 'failed'; error: unknown; again: () => void }

/** One day's meetings, everyone's. A day that isn't known yet asks for nothing. */
function useDayOf(day: string | null) {
  const read = useMeetingRange({ start: day ?? '', days: 1, who: 'all' }, { enabled: day !== null })
  const own = day !== null && read.data !== undefined && !read.isPlaceholderData
  return { read, items: own ? read.data.items : null }
}

export function useMeetingAt(
  open: MeetingKey | null,
  {
    on,
    zone,
    known,
  }: {
    /** The day its address names, if it does. */
    on: string | null
    zone: string
    /** The meeting, when the page has it already. */
    known: (key: string) => MeetingRangeItem | undefined
  },
): FoundMeeting | null {
  const key = open?.key ?? null
  const here = key === null ? undefined : known(key)
  const id = open !== null && here === undefined ? open.id : null
  const its = (items: readonly MeetingRangeItem[] | null): MeetingRangeItem | undefined =>
    items?.find((item) => item.key === key)

  // The day the address says, which only a booking needs.
  const hint = id !== null && open?.kind === 'booking' ? readDay(on) : null
  const there = useDayOf(hint)
  // Its own record, when there is no such day, or when it isn't on it.
  const ask = hint === null || (there.items !== null && !its(there.items)) ? id : null
  const booking = useBooking(open?.kind === 'booking' ? ask : null)
  const meeting = useMeeting(open?.kind === 'meeting' ? ask : null)
  const form = useQuery({
    ...meetingFormQueryOptions(ask ?? ''),
    enabled: open?.kind === 'form' && ask !== null,
  })
  const record = open?.kind === 'booking' ? booking : open?.kind === 'meeting' ? meeting : form
  const startsAt =
    ask === null
      ? undefined
      : open?.kind === 'booking'
        ? booking.data?.starts_at
        : open?.kind === 'meeting'
          ? meeting.data?.meeting.starts_at
          : form.data?.meeting.starts_at
  const day = startsAt === undefined ? null : (wallTime(startsAt, zone)?.day ?? null)
  const then = useDayOf(day)

  const item = here ?? its(there.items) ?? its(then.items)
  // Kept while the page shows other days, so the panel never empties under the reader.
  const [last, setLast] = useState<MeetingRangeItem | undefined>(undefined)
  if (item !== undefined && item !== last) setLast(item)

  if (key === null) return null
  const shown = item ?? (last?.key === key ? last : undefined)
  if (shown !== undefined) return { state: 'found', item: shown }
  if (ask !== null && record.isError) {
    return isMissing(record.error) || isFormMissing(record.error)
      ? { state: 'gone' }
      : { state: 'failed', error: record.error, again: () => void record.refetch() }
  }
  const failed = there.read.isError ? there.read : then.read.isError ? then.read : null
  if (failed !== null) {
    return { state: 'failed', error: failed.error, again: () => void failed.refetch() }
  }
  return then.items !== null ? { state: 'gone' } : { state: 'loading' }
}
