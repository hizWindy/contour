/**
 * A head start for "Deals with no next meeting" (PLAN-V41 T2-10): on the way to its link, its code
 * and its answer are got. One read of Outlook at most, and a press within a minute uses this one.
 */
import type { QueryClient } from '@tanstack/react-query'
import { readNoNextMeetingAhead } from '@/api/hooks/no-next-meeting'

export const loadDealsToMeet = () => import('./no-next-meeting')

export function warmDealsToMeet(client: QueryClient): void {
  // A failed load is quiet: the panel asks for itself.
  void loadDealsToMeet().catch(() => undefined)
  readNoNextMeetingAhead(client)
}
