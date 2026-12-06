/**
 * Deals as a module of the website (PLAN-V29 T5-5, choices 1 and 36): every active deal in
 * HubSpot rated by its free checks (Off track, Needs a look or On track since PLAN-V32 T1-1), and
 * each deal's page with its review. It takes Deal review's place in the projects still to be
 * developed (`src/modules.ts`).
 *
 * - **Ctrl+K finds it by the old words too** (choice 9): "red", "amber" and "green" stay in its
 *   keywords, beside the plain ones, for whoever still says them.
 * - **Its backend is the Companies project's** (choice 1: `apps/companies/deals/`), so its tick is
 *   too: `companies.deals`. A Viewer may look. Its colour is the Companies one, like the
 *   Assistant's: a colour of its own would be a new rule (TBC).
 * - **One page in the menu,** so it is a plain link, right after Companies. The menu's order is
 *   Home, Companies, Research, Deals, Assistant, Lead Finder (TBC with Levi, L11): this branch
 *   has no Research tab yet, and the join puts it before Deals.
 * - **Its prefetches load late,** from their own small file, so the Deals hooks stay out of the
 *   first visit.
 */
import { Briefcase } from 'lucide-react'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { DEALS, DEALS_PURPOSE } from './words'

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

const prefetchDeals = late(async () => (await import('./prefetch')).prefetchDeals)
const prefetchDeal = late(async () => (await import('./prefetch')).prefetchDeal)

export const DEALS_MODULE: AppModule = {
  id: 'deals',
  app: 'companies',
  name: DEALS,
  icon: Briefcase,
  tone: 'companies',
  description:
    'Says which active deals in HubSpot are off track or need a look, with their flags, what is missing and a next step.',
  // Its status line (PLAN-V33 T5-1, choice 33): on the phone Home's "Your work", and on a
  // laptop in its plain card. Loaded late, with the Deals hooks.
  summary: lateSummary(() => import('./summary')),
  pages: [
    {
      to: '/deals',
      label: DEALS,
      icon: Briefcase,
      features: ['companies.deals'],
      keywords: [
        'deal review',
        'pipeline',
        'rating',
        'off track',
        'needs a look',
        'on track',
        'red',
        'amber',
        'green',
        'next step',
        'hubspot',
      ],
      purpose: DEALS_PURPOSE,
    },
  ],
  routes: [
    {
      path: 'deals',
      handle: { crumb: DEALS } satisfies RouteHandle,
      children: [
        {
          index: true,
          handle: { crumb: DEALS, prefetch: prefetchDeals } satisfies RouteHandle,
          ...page(() => import('./index')),
        },
        {
          path: ':dealId',
          handle: { crumb: 'Deal', prefetch: prefetchDeal } satisfies RouteHandle,
          ...page(() => import('./deal-page')),
        },
      ],
    },
  ],
}
