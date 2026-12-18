/**
 * The website's addresses. Every page loads on demand (a `lazy` route, see shell/page-route.tsx),
 * has its own error page (one broken page keeps the menu working) and names itself in the
 * breadcrumbs (`handle.crumb`).
 *
 * Home and Admin are shared. Each project brings its own addresses in its module (src/modules.ts),
 * so this table doesn't change when a project is added. A project still to be developed gets one
 * page that says so.
 */
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router'
import { runSummaryQueryOptions } from '@/api/hooks'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { latePrefetch } from '@/apps/strategy-meeting/module'
import { MEETING_PATH, STRATEGY_MEETING } from '@/apps/strategy-meeting/names'
import { isPlatformAdmin } from '@/auth/can'
import { MODULES, PLANNED } from '@/modules'
import { AppFrame } from '@/shell/app-frame'
import { NOT_FOUND, type RouteHandle } from '@/shell/crumbs'
import { DemoBand } from '@/shell/demo-band'
import { PageOrNotHere } from '@/shell/hidden-page'
import { openTodayFor } from '@/shell/home-data'
import { costSince } from '@/shell/home-words'
import { adminTabLabel } from '@/shell/nav'
import { page, type PageModule } from '@/shell/page-route'
import { RequireSignIn } from '@/shell/require-sign-in'
import { NotFound, RouteError } from '@/shell/route-error'
import { ShellSkeleton } from '@/shell/shell-skeleton'
import { visibleModules } from '@/shell/visible-modules'

function adminTab(segment: string, load: () => Promise<PageModule>): RouteObject {
  const handle: RouteHandle = { crumb: adminTabLabel(segment) ?? segment }
  return { path: segment, handle, ...page(load) }
}

/**
 * Pages that only the dev server has: mockups with fake data, shown while their backend is being
 * built (PLAN-V6). They sit outside the app frame, like the sign-in page will.
 */
const DEV_ONLY: RouteObject[] = import.meta.env.DEV
  ? [{ path: '/preview/login', ...page(() => import('@/auth/login-preview')) }]
  : []

export const routes: RouteObject[] = [
  ...DEV_ONLY,
  // The sign-in page sits outside the app frame: no menu, no top bar (PLAN-V6 C2).
  {
    path: '/login',
    handle: { crumb: 'Sign in' } satisfies RouteHandle,
    ...page(() => import('@/auth/login-page')),
  },
  // The Welcome page, where an invited person sets their own password (PLAN-V37 T1-3), sits
  // beside the sign-in page: outside the app frame, open without sign-in.
  {
    path: '/welcome',
    handle: { crumb: 'Welcome' } satisfies RouteHandle,
    ...page(() => import('@/auth/welcome-page')),
  },
  // A lead's one-page profile (PLAN-V16 T3-7) prints on one A4 page, so it sits outside the app
  // frame too. It still needs a person who may see leads. On the demo site it has the Demo band
  // (PLAN-V39), which a printer leaves out; so has the meeting screen below.
  {
    path: '/leads/:leadId/profile',
    element: (
      <RequireSignIn>
        <DemoBand />
        <PageOrNotHere />
      </RequireSignIn>
    ),
    errorElement: <RouteError />,
    children: [
      {
        index: true,
        handle: { crumb: 'Profile' } satisfies RouteHandle,
        ...page(() => import('@/apps/lead-finder/lead/profile')),
      },
    ],
  },
  // The Strategy meeting's screen (PLAN-V38 choice 23) fills a shared screen, so it sits outside
  // the app frame too: no menu, no top bar. It needs the Run tick (its page says so otherwise).
  // Its folder holds its page and its first reads (`apps/strategy-meeting/meeting/`).
  {
    path: MEETING_PATH,
    element: (
      <RequireSignIn>
        <DemoBand />
        <PageOrNotHere />
      </RequireSignIn>
    ),
    errorElement: <RouteError />,
    children: [
      {
        index: true,
        handle: {
          crumb: STRATEGY_MEETING,
          prefetch: latePrefetch(() => import('@/apps/strategy-meeting/meeting/prefetch')),
        } satisfies RouteHandle,
        ...page(() => import('@/apps/strategy-meeting/meeting/index')),
      },
    ],
  },
  {
    path: '/',
    element: <AppFrame />,
    errorElement: <RouteError />,
    // The shape of the app, while the first page of a visit loads (PLAN-V7 B3).
    hydrateFallbackElement: <ShellSkeleton />,
    children: [
      {
        index: true,
        handle: {
          crumb: 'Home',
          // The cards on Home ask for their own data: each project's, then the shared Runs and cost.
          // The projects are the ones Home shows (`visibleModules`). It asked by the module's id,
          // where the backend's project is meant (`lead-finder`, not `lead_finder`), so a
          // signed-in person's Home started nothing ahead for the Lead Finder; Companies worked
          // only because its id and project are the same word (fixed in PLAN-V29 T3-3).
          prefetch: ({ client }) => {
            const me = client.getQueryData<SignIn>(queryKeys.auth.me())
            for (const app of visibleModules(me)) {
              app.prefetchSummary?.(client)
            }
            // "Needs you today" for someone who can't open Today (PLAN-V35 T1-4): their items.
            for (const app of openTodayFor(me)) {
              app.prefetchTodayOpen?.(client)
            }
            if (isPlatformAdmin(me)) {
              void client.prefetchQuery(runSummaryQueryOptions(costSince()))
            }
          },
        } satisfies RouteHandle,
        ...page(() => import('@/shell/home')),
      },
      ...MODULES.flatMap((app) => app.routes),
      // A project still to be developed has one page, at the address it will use.
      ...PLANNED.map((project): RouteObject => ({
        path: project.to.slice(1),
        handle: { crumb: project.name } satisfies RouteHandle,
        ...page(() => import('@/shell/planned')),
      })),
      {
        path: 'admin',
        handle: { crumb: 'Admin' } satisfies RouteHandle,
        ...page(() => import('@/apps/lead-finder/admin')),
        children: [
          { index: true, element: <Navigate to="health" replace /> },
          adminTab('health', () => import('@/apps/lead-finder/admin/health')),
          adminTab('runs', () => import('@/apps/lead-finder/admin/runs')),
          adminTab('schedules', () => import('@/apps/lead-finder/admin/schedules')),
          adminTab('searches', () => import('@/apps/lead-finder/admin/searches')),
          adminTab('memory', () => import('@/apps/lead-finder/admin/memory')),
          adminTab('hubspot', () => import('@/apps/lead-finder/admin/hubspot')),
          adminTab('sources', () => import('@/apps/lead-finder/admin/sources')),
          adminTab('newsletters', () => import('@/apps/lead-finder/admin/newsletters')),
          adminTab('people', () => import('@/apps/lead-finder/admin/people')),
          {
            // One person's Activity, opened from the People table (PLAN-V26 T3-3).
            path: 'people/:personId',
            handle: { crumb: 'Activity' } satisfies RouteHandle,
            ...page(() => import('@/apps/lead-finder/admin/activity')),
          },
          adminTab('data', () => import('@/apps/lead-finder/admin/data')),
          adminTab('settings', () => import('@/apps/lead-finder/admin/settings')),
        ],
      },
      { path: '*', element: <NotFound />, handle: { crumb: NOT_FOUND } satisfies RouteHandle },
    ],
  },
]

/** The router the app uses: real browser addresses and history. */
export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  return createBrowserRouter(routes)
}
