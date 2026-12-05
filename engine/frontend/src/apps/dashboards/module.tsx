/**
 * Reporting as a module of the website (PLAN-V30 T3-1, choices 2, 19 and 20; named Reporting and
 * moved under Home by PLAN-V31 T3-1, choices 22 to 24): one tab, right after Home in the menu. It
 * holds the modules, one dashboard each: Overview, BD pipeline and Sales pipeline (PLAN-V30 T4-1
 * to T4-3), and later Claims, Card coding and Ops. Home is "my day"; Reporting is "how are we
 * doing". The folder keeps its old name, as the API (`/dashboards`) and the ticks do.
 *
 * - **Who sees it:** anyone with one of the three ticks (`dashboards.overview`, `.bd`, `.sales`),
 *   which no role starts with (PLAN-V30 choice 2, TBC with Levi, L3). An Admin has them all.
 *   Someone with none sees no Reporting in the menu, on Home or in Ctrl+K, and the page says it
 *   isn't open to them.
 * - **One page in the menu,** so a plain link, the first under Home. The page's switcher moves
 *   between the modules (`/reporting/{module}`).
 * - **The old addresses** (`/dashboards`, `/dashboards/{module}`) send people on with the rest of
 *   the address, so a bookmark or a link with `?scope=me` still works (`MovedAddress`).
 * - **No colour of its own:** a project colour would be a new rule (TBC at Al-khair's look), so
 *   its tile is Stone. The tab's look is its frosted glass (DESIGN.md "Dashboards").
 * - **Its prefetches load late,** from their own small file, so the Dashboards hooks stay out of
 *   the first visit. Not `warm`: a dashboard's first read counts every module on the server.
 * - **On Home** (PLAN-V31 T3-2, choice 25): a slim card after the Lead Finder's and Companies',
 *   one line for each module with its status (`home-card.tsx`).
 */
import { LayoutDashboard } from 'lucide-react'
import { MovedAddress } from '@/apps/assistant/old-route'
import { DASHBOARD_FEATURES } from '@/auth/can'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { ReportingHomeCard } from './home-card'
import { moduleName, OLD_DASHBOARDS_PATH, REPORTING_PATH } from './params'
import {
  REPORTING_DESCRIPTION,
  REPORTING_KEYWORDS,
  REPORTING_NAME,
  REPORTING_PURPOSE,
} from './names'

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

export const REPORTING: AppModule = {
  id: 'dashboards',
  app: 'dashboards',
  name: REPORTING_NAME,
  icon: LayoutDashboard,
  description: REPORTING_DESCRIPTION,
  // Home's slim card (PLAN-V31 T3-2, choice 25): each module's status, linking in. Its lines and
  // their list load late, from small files of their own.
  homeCards: [{ id: 'reporting', component: ReportingHomeCard }],
  prefetchSummary: (client) => {
    void import('./prefetch')
      .then(({ prefetchReportingHome }) => {
        prefetchReportingHome(client)
      })
      .catch(() => undefined)
  },
  // Its status line on the phone Home's "Your work" (PLAN-V33 T5-1, choice 33), loaded late.
  summary: lateSummary(() => import('./summary')),
  pages: [
    {
      to: REPORTING_PATH,
      label: REPORTING_NAME,
      icon: LayoutDashboard,
      features: DASHBOARD_FEATURES,
      keywords: REPORTING_KEYWORDS,
      purpose: REPORTING_PURPOSE,
    },
  ],
  routes: [
    {
      path: REPORTING_PATH.slice(1),
      handle: { crumb: REPORTING_NAME } satisfies RouteHandle,
      children: [
        {
          index: true,
          handle: { crumb: REPORTING_NAME, prefetch: prefetchDashboards } satisfies RouteHandle,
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
    // The tab's old addresses (PLAN-V31 choice 23): on to Reporting, with the query and hash. They
    // start what the new address asks for, so an old link loses no time.
    {
      path: OLD_DASHBOARDS_PATH.slice(1),
      handle: { prefetch: prefetchDashboards } satisfies RouteHandle,
      element: <MovedAddress />,
    },
    {
      path: `${OLD_DASHBOARDS_PATH.slice(1)}/:module`,
      handle: { prefetch: prefetchDashboard } satisfies RouteHandle,
      element: <MovedAddress />,
    },
  ],
}
