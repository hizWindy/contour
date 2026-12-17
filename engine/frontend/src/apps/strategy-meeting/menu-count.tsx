/**
 * Status updates' count in the side menu (PLAN-V38 choice 1, T3-3): how many of my updates for the
 * next meeting wait for my check, from `GET /strategy-meeting/updates/count`, the same rule as the
 * Now tile's (`updates.count_for` and `now.to_check_of`). Nothing with none, and nothing asked
 * without either tick. A save reads it again: every key of the tab starts with `strategy-meeting`.
 *
 * Its own file, loaded late, so the read stays out of the first visit.
 */
import { useUpdatesCount } from '@/api/hooks/strategy-updates'
import { useCan } from '@/auth/can'
import { MenuCount } from '@/shell/menu-count'
import { STRATEGY_TICKS } from './names'
import { toCheckWords } from './now-words'

function ToCheck() {
  const count = useUpdatesCount().data?.to_check ?? 0
  return count > 0 ? <MenuCount value={count} words={toCheckWords(count)} /> : null
}

export function UpdatesToCheck() {
  if (!useCan(...STRATEGY_TICKS)) return null
  return <ToCheck />
}
