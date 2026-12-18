/**
 * A page of a project the demo site hides, opened by its address (PLAN-V39 choices 10 and 11): it
 * shows today's "not here" page ("We can't find that", with "Go to Home"), for every role, the
 * Platform admin too. The route still matches, so the frame draws this in the page's place and the
 * top bar names it "Not found". The server answers 404 for the project's routes either way.
 *
 * The rule is `useHiddenHere` (`hidden-here.ts`). On live nothing is ever hidden, so this is always
 * the page.
 */
import { Outlet } from 'react-router'
import { useHiddenHere } from './hidden-here'
import { NotFound } from './route-error'

/** The page at this address, or the "not here" page when its project is hidden. */
export function PageOrNotHere() {
  return useHiddenHere() ? <NotFound /> : <Outlet />
}
