/**
 * Status updates' row in the menu (PLAN-V38 choice 1): how many of my updates for the next
 * meeting wait for my check, like Call logs' calls to confirm. Nothing with none, and nothing for
 * someone without either tick (the server would refuse them). It reads where the meeting's week is
 * (`GET /strategy-meeting/now`), the read Home's card and the Now tile share: free, no AI and no
 * HubSpot request. Loaded late, only when the menu draws the row.
 */
import { useStrategyNow } from '@/api/hooks/strategy-meeting'
import { useCan } from '@/auth/can'
import { MenuCount } from '@/shell/menu-count'
import { STRATEGY_TICKS } from './names'
import { toCheckWords } from './now-words'

function ToCheck() {
  const count = useStrategyNow().data?.to_check ?? 0
  return count > 0 ? <MenuCount value={count} words={toCheckWords(count)} /> : null
}

export function UpdatesToCheck() {
  if (!useCan(...STRATEGY_TICKS)) return null
  return <ToCheck />
}
