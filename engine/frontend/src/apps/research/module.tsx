/**
 * Research as a module of the website (PLAN-V29 T3-3, choices 18 to 21): one report per company,
 * with a source for every fact. The router, the sidebar, the command menu and Home read it from
 * src/modules.ts, where it comes right after Companies (the menu of "Decided in chat", 5: Home,
 * Companies, Research, Deals, Assistant, Lead Finder; TBC with Levi).
 *
 * - **Its page** is `/research`: the box, "Research a company", then Reports. A report has its own
 *   address, `/research/{report_id}`, which shows its findings as they arrive while it runs. My
 *   accounts joins the page as a second view in Part 4 (T4-2).
 * - **Who sees it:** the Research tick (`companies.research`), which no role starts with (PLAN-V29
 *   choice 2). Its backend is the Companies project's (`apps/companies/research/`), so its `app` is
 *   `companies`, and the page's tick keeps it from everyone with other Companies ticks only. A
 *   Viewer with the tick reads, and has no start button.
 * - **Its colour** is Companies' Heath, as the Assistant's is: a colour of its own would be a new
 *   rule (TBC at Al-khair's look).
 * - **One page,** so the menu shows it as a plain link, right under Companies.
 * - **Warm:** its first read, a page of reports, is cheap, so Home fetches its page's code quietly.
 */
import { Telescope } from 'lucide-react'
import type { RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { ResearchHomeCard } from './home-card'
import { RESEARCH_PATH } from './params'
import { prefetchReport, prefetchResearch, prefetchResearchHome } from './prefetch'
import {
  REPORT_CRUMB,
  RESEARCH_DESCRIPTION,
  RESEARCH_KEYWORDS,
  RESEARCH_NAME,
  RESEARCH_PURPOSE,
} from './names'

export const RESEARCH: AppModule = {
  id: 'research',
  app: 'companies',
  name: RESEARCH_NAME,
  icon: Telescope,
  tone: 'companies',
  homeCards: [{ id: 'research', component: ResearchHomeCard }],
  prefetchSummary: prefetchResearchHome,
  // Its status line on the phone Home's "Your work" (PLAN-V33 T5-1, choice 33), loaded late.
  summary: lateSummary(() => import('./summary')),
  warm: true,
  description: RESEARCH_DESCRIPTION,
  pages: [
    {
      to: RESEARCH_PATH,
      label: RESEARCH_NAME,
      icon: Telescope,
      features: ['companies.research'],
      keywords: RESEARCH_KEYWORDS,
      purpose: RESEARCH_PURPOSE,
    },
  ],
  routes: [
    {
      path: RESEARCH_PATH.slice(1),
      handle: { crumb: RESEARCH_NAME } satisfies RouteHandle,
      children: [
        {
          index: true,
          handle: { crumb: RESEARCH_NAME, prefetch: prefetchResearch } satisfies RouteHandle,
          ...page(() => import('./index')),
        },
        {
          path: ':reportId',
          handle: { crumb: REPORT_CRUMB, prefetch: prefetchReport } satisfies RouteHandle,
          ...page(() => import('./report')),
        },
      ],
    },
  ],
}
