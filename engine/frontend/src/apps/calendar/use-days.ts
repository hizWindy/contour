/**
 * What the days on the Calendar tab hold (PLAN-V41 T2-2): my events in Outlook, and client
 * meetings from our own copy. Both are asked for the same whole weeks (`view.ts`), and both stay
 * asked for in every look, so a switch of look asks for nothing.
 *
 * - **This week has no day in its request:** the server says which week it is, in the person's own
 *   time zone. Home's card asks the same, so the two share one answer. If the answer is another
 *   week (the page was left open past Sunday night), this week is asked for by its Monday.
 * - **Other days of the same people** keep the last answer of our own copy for what isn't about the
 *   days: the line at the top, and Board's follow-ups. `range` is only ever the days on the screen.
 */
import { useState } from 'react'
import { useCalendarWeek } from '@/api/hooks/calendar'
import { useMeetingRange, type MeetingRange } from '@/api/hooks/meetings'
import type { MeetingWho } from '@/api/types'
import { safeZone, wallTime } from './time'
import { rangeQuery, startOf, type Period } from './view'

/**
 * The first day to ask for, or null for this week (`startOf`). `answered` is told which week "this
 * week" came back as: another one, and this week is asked for by its Monday from then on.
 */
function useStart(period: Period, today: string) {
  const [named, setNamed] = useState<string | null>(null)
  const start = named === period.from ? period.from : startOf(period, today)
  return {
    start,
    answered: (first: string | null): void => {
      if (start === null && first !== null && first !== period.from) setNamed(period.from)
    },
  }
}

/** My events in Outlook on these days. `start` is what Sync asks for again. */
export function useOutlookDays(period: Period, today: string, enabled: boolean) {
  const { start, answered } = useStart(period, today)
  const query = useCalendarWeek(start, enabled, period.asked)
  const { data } = query
  answered(data ? (wallTime(data.starts_at, safeZone(data.time_zone))?.day ?? null) : null)
  return { query, start }
}

/** Client meetings on these days, and the last answer whatever its days were. */
export function useClientDays(
  period: Period,
  today: string,
  { who = 'mine', enabled }: { who?: MeetingWho; enabled: boolean },
) {
  const { start, answered } = useStart(period, today)
  const query = useMeetingRange(rangeQuery(start, period.asked, who), { enabled })
  const fresh = query.isPlaceholderData ? undefined : query.data
  answered(fresh?.start ?? null)
  // The last answer for the same people stays when the next one fails too.
  const [kept, setKept] = useState<MeetingRange | undefined>(query.data)
  if (query.data !== undefined && query.data !== kept) setKept(query.data)
  return {
    query,
    latest: query.data ?? (enabled && kept?.who === who ? kept : undefined),
    range: fresh?.start === period.from ? fresh : undefined,
  }
}
