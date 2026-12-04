/**
 * Addresses that moved, and where they went. An old link, a bookmark, an email's link or Back still
 * works: the route sends it on to the new address with the same query and hash, and replaces the
 * old address in the history, so Back doesn't bounce (`old-route.tsx`).
 *
 * - **The Assistant's pages** lived under Companies until PLAN-V22 (T2-1): Meetings at
 *   `/companies/meetings`, a pre-read at `/companies/meetings/{form_id}`, and Call logs at
 *   `/companies/call-logs` (called Activity, at `/companies/activity`, until PLAN-V18 T3-2). Their
 *   query (the tab, the view, the filters, `log=1`) goes along. Activity's old tab Logged opens
 *   History, which took its place.
 * - **Dashboards became Reporting** (PLAN-V31 T3-1, choice 23): `/dashboards/bd?scope=me` opens
 *   `/reporting/bd?scope=me`, and `/dashboards` opens `/reporting`.
 *
 * It is small and in the first visit (the modules draw the routes), so it doesn't load the pages'
 * own `params.ts` (Reporting's is in the first visit already: the menu reads its path).
 */
import { OLD_DASHBOARDS_PATH, REPORTING_PATH } from '@/apps/dashboards/params'
import { isWithin } from '@/shell/nav'
import { CALL_LOGS_PATH, MEETINGS_PATH } from './paths'

type Move = readonly [old: string, now: string]

/** The Assistant's old addresses under Companies. A pre-read keeps its id: only the start changes. */
const MOVED_FROM_COMPANIES: readonly Move[] = [
  ['/companies/meetings', MEETINGS_PATH],
  ['/companies/call-logs', CALL_LOGS_PATH],
  ['/companies/activity', CALL_LOGS_PATH],
]

/** Each old address, and where it went. A module keeps its key: only the start changes. */
const MOVED: readonly Move[] = [...MOVED_FROM_COMPANIES, [OLD_DASHBOARDS_PATH, REPORTING_PATH]]

/** The Assistant's old addresses, under Companies. */
export const OLD_PATHS: readonly string[] = MOVED_FROM_COMPANIES.map(([old]) => old)

/** Activity's tab Logged (PLAN-V17): History took its place. */
const OLD_LOGGED = 'logged'

/**
 * Where an old address goes now, with its query and hash: "/companies/meetings/f1?x=1" gives
 * "/assistant/meetings/f1?x=1", and "/dashboards/bd?scope=me" gives "/reporting/bd?scope=me". Call
 * logs' `tab=logged` is read as `tab=history`. An address that didn't move comes back as it was.
 */
export function movedTo(pathname: string, search = '', hash = ''): string {
  const move = MOVED.find(([old]) => isWithin(pathname, old))
  if (!move) return `${pathname}${search}${hash}`
  const [old, now] = move
  const params = new URLSearchParams(search)
  if (now === CALL_LOGS_PATH && params.get('tab') === OLD_LOGGED) params.set('tab', 'history')
  const query = params.toString()
  return `${now}${pathname.slice(old.length)}${query ? `?${query}` : ''}${hash}`
}
