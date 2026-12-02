/**
 * The Dashboards tab's addresses (PLAN-V30 T3-1, choices 2 and 20). The page and its prefetch read
 * the address the same way, from here.
 *
 * - `/dashboards` opens the module that opens first: my star, else the first one the server lists
 *   (`DashboardsOut.opens`). It moves on to that module's own address, so a star changed later
 *   never swaps the dashboard on screen.
 * - `/dashboards/{module}` shows one module, like `/dashboards/bd`.
 * - **Whose numbers** is in the address too, so a link keeps it: `?scope=me` for Just me. The whole
 *   team, the default, has none.
 *
 * This file is in the first visit (the menu reads the path), so it holds the addresses and nothing
 * else.
 */
import type { DashboardScope } from '@/api/types'

export const DASHBOARDS_PATH = '/dashboards'

/**
 * The modules this website has built a page for (`views.tsx` holds the pages), in the switcher's
 * order. A module drops in as one more key here and one more entry there (Claims, Card coding and
 * Ops come with PLAN-V30 Parts 5 and 6). Any other key shows "not built yet", and is never asked
 * for.
 */
export const BUILT_MODULES: readonly string[] = ['overview', 'bd', 'sales']

export function isBuilt(key: string): boolean {
  return BUILT_MODULES.includes(key)
}

/**
 * The module `/dashboards` opens: the server's (my star, else its first), while this website has
 * built it; else the first one listed that it has. The server may list a module before this website
 * has its page (the backend lands first): then the tab never opens on "not built yet" when a built
 * one is there.
 */
export function openingOf(list: {
  opens: string | null
  modules: readonly { key: string }[]
}): string | null {
  if (list.opens !== null && isBuilt(list.opens)) return list.opens
  return list.modules.map((module) => module.key).find(isBuilt) ?? list.opens
}

/** Whose numbers the address asks for: Just me (`?scope=me`), else the whole team. */
export function readScope(search: URLSearchParams): DashboardScope {
  return search.get('scope') === 'me' ? 'me' : 'team'
}

/** The address's search with another scope. The whole team leaves the address plain. */
export function writeScope(search: URLSearchParams, scope: DashboardScope): URLSearchParams {
  const next = new URLSearchParams(search)
  if (scope === 'me') next.set('scope', 'me')
  else next.delete('scope')
  return next
}

/** One module's address, in a scope: "/dashboards/bd" or "/dashboards/bd?scope=me". */
export function dashboardHref(key: string, scope: DashboardScope = 'team'): string {
  const path = `${DASHBOARDS_PATH}/${encodeURIComponent(key)}`
  return scope === 'me' ? `${path}?scope=me` : path
}

/** Each module's name, for its crumb before the server answers (the page shows the server's). */
const MODULE_NAMES: Readonly<Record<string, string>> = {
  overview: 'Overview',
  bd: 'BD pipeline',
  sales: 'Sales pipeline',
}

/** "BD pipeline", or "Dashboard" for a key this website doesn't know. */
export function moduleName(key: string | undefined): string {
  return key !== undefined && Object.hasOwn(MODULE_NAMES, key)
    ? (MODULE_NAMES[key] ?? 'Dashboard')
    : 'Dashboard'
}
