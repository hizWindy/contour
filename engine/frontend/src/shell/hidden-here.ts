/**
 * Whether the address open now belongs to a project the demo site hides (PLAN-V39 choices 10 and
 * 11). The frame asks it to draw the "not here" page (`hidden-page.tsx`), and the top bar to name
 * the page "Not found". The rule is `isHiddenPath` (`auth/can.ts`), the same one the menus and the
 * links ask. On live nothing is ever hidden, so this is always false.
 */
import { useLocation } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import { isHiddenPath } from '@/auth/can'

export function useHiddenHere(): boolean {
  const me = useMe().data
  const { pathname } = useLocation()
  return isHiddenPath(me, pathname)
}
