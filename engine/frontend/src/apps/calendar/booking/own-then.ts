/**
 * What is mine at a time and may not be in Outlook (PLAN-V41 T1-6 and T2-11): my bookings on their
 * way, and the client meetings that the page behind the card shows. The rules are in `clash.ts`.
 *
 * **Nothing is asked for here.** Calendar has read its days' client meetings already, in every look.
 * For other days, and on a page without them, only Outlook is known, and the card's words say so.
 */
import type { QueryClient } from '@tanstack/react-query'
import { meetingRangesKey, type MeetingRange } from '@/api/hooks/meetings'
import { clientMeetings, ownBookings, type AskingCard, type OnThen } from './clash'
import type { OnItsWay } from './way'

export function ownThen(
  client: QueryClient,
  ways: readonly OnItsWay[],
  card: AskingCard,
): readonly OnThen[] {
  const shown = client.getQueriesData<MeetingRange>({
    queryKey: meetingRangesKey(),
    // Days that were looked at before may be out of date: a meeting on them may have moved since.
    type: 'active',
  })
  const items = shown.flatMap(([, range]) => range?.items ?? [])
  return [...ownBookings(ways, card), ...clientMeetings(items, ways, card)]
}
