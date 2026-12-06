/**
 * The Assistant's status line in plain data (PLAN-V33 T5-1, choice 33): "**2 calls** to confirm",
 * then "**1 pre-read** to fill", then "**1 meeting** today", from Today's own answer, for the parts
 * this person sees (`parts`). The line is `summary.tsx`.
 *
 * A pre-read to fill (TBC at the look): a meeting today or tomorrow whose pre-read isn't sent yet,
 * not started, being written, ready to check or failed.
 */
import type { Today, TodayMeeting } from '@/api/types'
import type { StatusFact, StatusWords } from '@/shell/status-facts'
import { sees } from './today/rows'

export const CALLS_TO_CONFIRM: StatusWords = { noun: ['call', 'calls'], tail: 'to confirm' }
export const PRE_READS_TO_FILL: StatusWords = { noun: ['pre-read', 'pre-reads'], tail: 'to fill' }
export const MEETINGS_TODAY: StatusWords = { noun: ['meeting', 'meetings'], tail: 'today' }

/** Today's and tomorrow's meetings whose pre-read isn't sent. */
export function preReadsToFill(meetings: readonly TodayMeeting[]): number {
  return meetings.filter((meeting) => meeting.form?.status !== 'sent').length
}

/** The Assistant's facts, in choice 33's order, for the parts this person sees. */
export function assistantFacts(today: Today): StatusFact[] {
  const facts: StatusFact[] = []
  if (sees(today, 'calls')) facts.push({ count: today.calls.to_confirm, ...CALLS_TO_CONFIRM })
  if (sees(today, 'meetings')) {
    facts.push(
      { count: preReadsToFill(today.meetings), ...PRE_READS_TO_FILL },
      {
        count: today.meetings.filter((meeting) => meeting.day === 'today').length,
        ...MEETINGS_TODAY,
      },
    )
  }
  return facts
}
