/**
 * Ops as a module of the website (PLAN-V35 T4-3, choices 4, 5 and 9): one job for each fit-out
 * after its deal is won, with its stage, handover dates, budget and variations.
 *
 * - **The tab is "Ops"** (choice 9: never "Ops Dashboard"). It has one page, the Jobs list, so the
 *   menu shows it as a plain link named Ops, and the page's own title is "Jobs". `/ops` sends
 *   people on to `/ops/jobs`, the address Reporting's links and Today's items use.
 * - **One tick:** `ops.jobs` (choice 4). A Viewer with it reads only.
 * - **Ctrl+K gets "Add a job"** (the plan's "How each part touches the other tabs"), for whoever
 *   may change jobs. It loads late, with the menu's own parts.
 * - **On Home** it is the plain card, with its status line: late jobs first, then handovers due
 *   this week, then variations waiting. The plan names no Home quick action for Ops.
 * - **No colour of its own:** its tile is Stone. A third project colour would be a new rule (TBC).
 * - **The first visit carries only this file and `names.ts`:** the page, its prefetch, the status
 *   line and the Ctrl+K entry each load late.
 */
import { HardHat } from 'lucide-react'
import { lazy } from 'react'
import { redirect } from 'react-router'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { JOBS, JOBS_PATH, OPS_DESCRIPTION, OPS_KEYWORDS, OPS_NAME, OPS_PURPOSE } from './names'

/** The list's first reads, started while the page's code downloads. A failed load is quiet. */
function prefetchJobs(args: PrefetchArgs): void {
  void import('./prefetch')
    .then((module) => {
      module.prefetchJobs(args)
    })
    .catch(() => undefined)
}

export const OPS: AppModule = {
  id: 'ops',
  app: 'ops',
  name: OPS_NAME,
  icon: HardHat,
  description: OPS_DESCRIPTION,
  summary: lateSummary(() => import('./summary')),
  pages: [
    {
      to: JOBS_PATH,
      label: OPS_NAME,
      icon: HardHat,
      features: ['ops.jobs'],
      keywords: OPS_KEYWORDS,
      purpose: OPS_PURPOSE,
    },
  ],
  commands: lazy(() => import('./commands')),
  routes: [
    {
      path: 'ops',
      handle: { crumb: OPS_NAME } satisfies RouteHandle,
      children: [
        // The tab's own address: the Jobs list, with whatever the address carried.
        {
          index: true,
          loader: ({ request }) => redirect(`${JOBS_PATH}${new URL(request.url).search}`),
        },
        {
          path: 'jobs',
          handle: { crumb: JOBS, prefetch: prefetchJobs } satisfies RouteHandle,
          ...page(() => import('./jobs/index')),
        },
      ],
    },
  ],
}
