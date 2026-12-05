/**
 * The Lead Finder as a module of the website: its menu pages and its addresses. The router, the
 * sidebar, the command menu and Home read it from src/modules.ts.
 *
 * Its own admin lives here too (Rules and the Test set). Admin in the menu holds only what every
 * project shares.
 */
import { FlaskConical, ListChecks, MapPinned, ScrollText, Table2, Target } from 'lucide-react'
import { Navigate } from 'react-router'
import { shortId } from '@/lib/format'
import type { RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { LeadFinderHomeCard, LeadFinderHomeLine, StartRunAction } from './home-card'
import { START_A_RUN } from './home-words'
import {
  prefetchLead,
  prefetchLeadFinderSummary,
  prefetchResults,
  prefetchRules,
  prefetchRun,
  prefetchRuns,
  prefetchStart,
} from './prefetch'

export const LEAD_FINDER: AppModule = {
  id: 'lead-finder',
  app: 'lead_finder',
  name: 'Lead Finder',
  icon: Target,
  tone: 'lead',
  homeCards: [{ id: 'lead-finder', component: LeadFinderHomeCard, wide: true }],
  homeLine: LeadFinderHomeLine,
  // The first of Home's quick actions (PLAN-V31 T3-2, choice 25), for someone who may start one.
  homeActions: [
    {
      id: 'start-run',
      features: ['lead_finder.start_run'],
      write: true,
      component: StartRunAction,
    },
  ],
  // On the phone Home, a square that opens Start (PLAN-V33 choice 34). Hidden, the Assistant's Log
  // a call takes its place (A3).
  phoneActions: [
    {
      id: 'start-run',
      label: START_A_RUN,
      icon: MapPinned,
      features: ['lead_finder.start_run'],
      write: true,
      to: '/start',
    },
  ],
  prefetchSummary: prefetchLeadFinderSummary,
  // Its status line on the phone Home's "Your work" (PLAN-V33 T5-1, choice 33), loaded late.
  summary: lateSummary(() => import('./summary')),
  // Its row in the phone Home's "Your work" opens Results, where its status line's leads are
  // (PLAN-V33 T5-2, TBC at the look), for someone who may see them.
  mainPage: '/results',
  description:
    'Finds companies that fit Contour and show signs of an office change, and ranks them for sales.',
  pages: [
    {
      to: '/start',
      label: START_A_RUN,
      icon: MapPinned,
      features: ['lead_finder.start_run'],
      keywords: ['new', 'discovery', 'map'],
      purpose: 'Pick cities and signs, see the cost, then start.',
    },
    {
      to: '/runs',
      label: 'Runs',
      icon: ListChecks,
      features: ['lead_finder.start_run', 'lead_finder.results'],
      keywords: ['progress', 'live', 'history'],
      purpose: 'Every run, newest first, with its progress and cost.',
    },
    {
      to: '/results',
      label: 'Results',
      icon: Table2,
      features: ['lead_finder.results'],
      keywords: ['leads', 'table', 'csv', 'export'],
      alsoActiveOn: ['/leads'],
      purpose: 'Every lead, best first. Open one to see why it fits.',
    },
    {
      to: '/rules',
      label: 'Rules',
      icon: ScrollText,
      features: ['lead_finder.rules'],
      keywords: ['criteria', 'tbc'],
      purpose: 'What decides each result: cities, size and signs. Read only.',
    },
    {
      to: '/test-set',
      label: 'Test set',
      icon: FlaskConical,
      platformAdminOnly: true,
      keywords: ['tests', 'scores'],
      purpose: '10 public companies, to check the scores still hold.',
    },
  ],
  routes: [
    {
      path: 'start',
      handle: { crumb: 'Start a run', prefetch: prefetchStart } satisfies RouteHandle,
      ...page(() => import('./start')),
    },
    {
      path: 'runs',
      handle: { crumb: 'Runs' } satisfies RouteHandle,
      children: [
        {
          index: true,
          handle: { prefetch: prefetchRuns } satisfies RouteHandle,
          ...page(() => import('./run/list')),
        },
        {
          path: ':runId',
          handle: {
            crumb: (params) => `Run ${shortId(params.runId ?? '')}`,
            prefetch: prefetchRun,
          } satisfies RouteHandle,
          ...page(() => import('./run')),
        },
      ],
    },
    {
      path: 'results',
      handle: { crumb: 'Results', prefetch: prefetchResults } satisfies RouteHandle,
      ...page(() => import('./results')),
    },
    {
      // A lead card has its own address, so it can be shared. Results also opens it in a panel.
      path: 'leads/:leadId',
      handle: { crumb: 'Lead', prefetch: prefetchLead } satisfies RouteHandle,
      ...page(() => import('./lead')),
    },
    {
      path: 'rules',
      handle: { crumb: 'Rules', prefetch: prefetchRules } satisfies RouteHandle,
      ...page(() => import('./rules')),
    },
    {
      path: 'test-set',
      handle: { crumb: 'Test set' } satisfies RouteHandle,
      ...page(() => import('./test-set')),
    },
    // Rules and the Test set were Admin tabs. Their old addresses still work.
    { path: 'admin/rules', element: <Navigate to="/rules" replace /> },
    { path: 'admin/tests', element: <Navigate to="/test-set" replace /> },
  ],
}
