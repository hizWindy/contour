/**
 * The Strategy meeting's status line (PLAN-V33 choice 33, PLAN-V38 choice 41), on the phone Home's
 * "Your work": "Your updates for tomorrow · **2 to check**", Home's card's sentence with its count
 * in bold. The row has no card around it, so on the meeting's day it says when first: "Today,
 * 9:00 am · **12 of 18 ready**" (TBC at the look). The words are `nowStatus` in `now-words.ts`.
 *
 * The same read as Home's card (`GET /strategy-meeting/now`, counts from Contour HQ's own tables,
 * no AI), which Home starts while its code downloads (`prefetchSummary`), so the line asks nothing
 * new. Loaded late (`lateSummary`), so the first visit stays as it was. A failed read leaves no
 * line: the row keeps its name and arrow.
 */
import { useStrategyNow } from '@/api/hooks/strategy-meeting'
import { useCan } from '@/auth/can'
import { StatusRoom, StatusStrong, StatusText } from '@/shell/status-line'
import { STRATEGY_TICKS } from './names'
import { nowStatus } from './now-words'

function NowLine() {
  const now = useStrategyNow()
  if (now.data === undefined) return now.isError ? null : <StatusRoom />
  const { lead, strong, tail } = nowStatus(now.data)
  return (
    <StatusText>
      {lead === null ? null : `${lead} · `}
      {strong === null ? null : <StatusStrong>{strong}</StatusStrong>}
      {strong !== null && tail !== null ? ' ' : null}
      {tail}
    </StatusText>
  )
}

/** Only with either tick, as the tab itself. */
export default function StrategyMeetingSummary() {
  return useCan(...STRATEGY_TICKS) ? <NowLine /> : null
}
