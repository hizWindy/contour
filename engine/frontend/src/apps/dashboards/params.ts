/**
 * The Reporting tab's addresses (PLAN-V30 T3-1, choices 2 and 20; `/reporting` since PLAN-V31
 * T3-1, choice 23). The page and its prefetch read the address the same way, from here.
 *
 * - `/reporting` opens the module that opens first: my star, else the first one the server lists
 *   (`DashboardsOut.opens`). It moves on to that module's own address, so a star changed later
 *   never swaps the dashboard on screen.
 * - `/reporting/{module}` shows one module, like `/reporting/bd`.
 * - **Whose numbers** is in the address too, so a link keeps it: `?scope=me` for Just me. The whole
 *   team, the default, has none.
 * - **The old addresses,** `/dashboards` and `/dashboards/{module}`, send people on to the same
 *   place here, with the rest of the address (`apps/assistant/old-addresses.ts`). The API's paths
 *   stay `/dashboards`: people never see them.
 *
 * This file is in the first visit (the menu reads the path), so it holds the addresses and nothing
 * else.
 */
import type { DashboardScope } from '@/api/types'

export const REPORTING_PATH = '/reporting'

/** The tab's address before it was named Reporting: it sends people on (choice 23). */
export const OLD_DASHBOARDS_PATH = '/dashboards'

/**
 * The modules this website has built a page for (`views.tsx` holds the pages), in the switcher's
 * order. A module drops in as one more key here and one more entry there: Claims came with
 * PLAN-V35 T2-5, Card coding with T3-5, Ops with T4-4 and the Strategy meeting with PLAN-V38
 * T7-1. Any other key shows "not built yet", and is never asked for.
 */
export const BUILT_MODULES: readonly string[] = [
  'overview',
  'bd',
  'sales',
  'claims',
  'card_coding',
  'ops',
  'strategy',
]

export function isBuilt(key: string): boolean {
  return BUILT_MODULES.includes(key)
}

/**
 * The module `/reporting` opens: the server's (my star, else its first), while this website has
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

/**
 * The modules that count the whole team only (PLAN-V35 T4-4: Ops' jobs have a project manager, not
 * a HubSpot owner; T3-5: a card line has no owner at all; PLAN-V38 T7-1: the Strategy meeting's
 * key projects and meetings are the team's). The server refuses Just me for them
 * (`scope_not_offered`), so the page and its prefetch ask for the whole team, whatever the address
 * says. The address keeps its scope, so the next report still opens on Just me.
 */
const TEAM_ONLY: readonly string[] = ['ops', 'card_coding', 'strategy']

/** Whose numbers a module is asked for: the address's, or the whole team for a team-only one. */
export function scopeFor(key: string, scope: DashboardScope): DashboardScope {
  return TEAM_ONLY.includes(key) ? 'team' : scope
}

/** One module's address, in a scope: "/reporting/bd" or "/reporting/bd?scope=me". */
export function dashboardHref(key: string, scope: DashboardScope = 'team'): string {
  const path = `${REPORTING_PATH}/${encodeURIComponent(key)}`
  return scope === 'me' ? `${path}?scope=me` : path
}

/** Each module's name, for its crumb before the server answers (the page shows the server's). */
const MODULE_NAMES: Readonly<Record<string, string>> = {
  overview: 'Overview',
  bd: 'BD pipeline',
  sales: 'Sales pipeline',
  claims: 'Claims',
  card_coding: 'Card coding',
  ops: 'Ops',
  strategy: 'Strategy meeting',
}

/** "BD pipeline", or "Report" for a key this website doesn't know: each module is a report. */
export function moduleName(key: string | undefined): string {
  return key !== undefined && Object.hasOwn(MODULE_NAMES, key)
    ? (MODULE_NAMES[key] ?? 'Report')
    : 'Report'
}
