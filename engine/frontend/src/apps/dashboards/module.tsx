/**
 * Dashboards as a module of the website (PLAN-V30 T3-1, choices 2 and 18 to 20): one tab, first in
 * the menu, above Home. It holds the modules, one dashboard each: BD pipeline now (T4-1), then
 * Sales pipeline (T4-2) and Overview (T4-3), and later Claims, Card coding and Ops. It takes
 * Dashboards' place in the projects still to be developed (`src/modules.ts`).
 *
 * - **Who sees it:** anyone with one of the three Dashboards ticks (`dashboards.overview`, `.bd`,
 *   `.sales`), which no role starts with (choice 2, TBC with Levi, L3). An Admin has them all.
 *   Someone with none sees no Dashboards in the menu, on Home or in Ctrl+K, and the page says it
 *   isn't open to them.
 * - **One page in the menu,** so a plain link, drawn above Home (`aboveHome`). The page's switcher
 *   moves between the modules (`/dashboards/{module}`).
 * - **No colour of its own:** a project colour would be a new rule (TBC at Al-khair's look), so
 *   its tile is Stone. The tab's look is its frosted glass (DESIGN.md "Dashboards").
 * - **Its prefetches load late,** from their own small file, so the Dashboards hooks stay out of
 *   the first visit. Not `warm`: a dashboard's first read counts every module on the server.
 */
import { LayoutDashboard } from 'lucide-react'
import { DASHBOARD_FEATURES } from '@/auth/can'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { DASHBOARDS_PATH, moduleName } from './params'
import {
  DASHBOARDS_DESCRIPTION,
  DASHBOARDS_KEYWORDS,
  DASHBOARDS_NAME,
  DASHBOARDS_PURPOSE,
} from './words'

type Prefetch = (args: PrefetchArgs) => void

/** A prefetch that loads its own small file first. A failed load is quiet: the page asks itself. */
function late(load: () => Promise<Prefetch>): Prefetch {
  return (args) => {
    void load()
      .then((start) => {
        start(args)
      })
      .catch(() => undefined)
  }
}

const prefetchDashboards = late(async () => (await import('./prefetch')).prefetchDashboards)
const prefetchDashboard = late(async () => (await import('./prefetch')).prefetchDashboard)

export const DASHBOARDS: AppModule = {
  id: 'dashboards',
  app: 'dashboards',
  name: DASHBOARDS_NAME,
  icon: LayoutDashboard,
  aboveHome: true,
  description: DASHBOARDS_DESCRIPTION,
  pages: [
    {
      to: DASHBOARDS_PATH,
      label: DASHBOARDS_NAME,
      icon: LayoutDashboard,
      features: DASHBOARD_FEATURES,
      keywords: DASHBOARDS_KEYWORDS,
      purpose: DASHBOARDS_PURPOSE,
    },
  ],
  routes: [
    {
      path: DASHBOARDS_PATH.slice(1),
      handle: { crumb: DASHBOARDS_NAME } satisfies RouteHandle,
      children: [
        {
          index: true,
          handle: { crumb: DASHBOARDS_NAME, prefetch: prefetchDashboards } satisfies RouteHandle,
          ...page(() => import('./index')),
        },
        {
          path: ':module',
          handle: {
            crumb: (params) => moduleName(params.module),
            prefetch: prefetchDashboard,
          } satisfies RouteHandle,
          ...page(() => import('./index')),
        },
      ],
    },
  ],
}
