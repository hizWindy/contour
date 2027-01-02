/**
 * The quiet lines over Table and Board (PLAN-V41 T2-3): why some meetings may be missing, in the
 * server's words, that some of these days aren't held, and that HubSpot didn't answer last time.
 * `said`: the list is empty and says the first two itself.
 */
import type { MeetingRange } from '@/api/hooks/meetings'
import { isOutside } from './client-list'
import { Line } from './line'
import type { Period } from './view'
import { HELD_LINE } from './view-words'

export function ClientLines({
  range,
  period,
  said,
}: {
  range: MeetingRange | undefined
  period: Period
  said: boolean
}) {
  if (range === undefined) return null
  const why = range.sentence?.trim()
  const problem = range.sync_problem?.trim()
  return (
    <>
      {why && !said ? <Line>{why}</Line> : null}
      {isOutside(range, period) && !said ? <Line>{HELD_LINE}</Line> : null}
      {problem ? <Line trouble>{problem}</Line> : null}
    </>
  )
}
