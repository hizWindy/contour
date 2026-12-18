/**
 * The Strategy meeting as a module of the website (PLAN-V38 T1-1, choices 1 to 3): the weekly
 * meeting's key projects, the status updates before it, and its actions and minutes after it. The
 * router, the sidebar, the phone's Menu, Ctrl+K and Home read it from src/modules.ts, where it
 * comes right after the Assistant (choice 1, as the prototype's menu has it).
 *
 * - **Who sees it:** anyone with either tick (choice 2): "See key projects and update your own"
 *   (`strategy_meeting.join`) or "Run the meeting and send the minutes" (`strategy_meeting.run`),
 *   which opens the pages too. A Viewer with a tick reads only. Without one, the tab isn't in the
 *   menu, on Home or in Ctrl+K, and each page says "You don't have access to Strategy meeting.".
 * - **Four pages,** a group in the side menu and in the phone's Menu: Key projects
 *   (`/strategy-meeting`), Status updates (`/updates`), Actions (`/actions`) and Minutes
 *   (`/minutes`). Status updates' row counts the updates I have to check (choice 1), like Call
 *   logs'.
 * - **The meeting screen** (`/strategy-meeting/meeting`, choice 23) sits outside the app frame, in
 *   `router.tsx`, for the Run tick. A teammate with the Join tick alone is told only the person
 *   running the meeting opens it, with the way back to Key projects.
 * - **Each page is a folder** with its `index.tsx` and its first reads in `prefetch.ts`, so each
 *   part of the plan fills its own folder and never needs this file, the router or the list of
 *   projects again: `projects/` (Part 2), `updates/` (Part 3), `meeting/` and `minutes/` (Part 4)
 *   and `actions/` (Part 5).
 * - **No colour of its own:** its icon tiles are Stone, like Reporting's (choice 35).
 * - **Home, the phone and Ctrl+K** (Part 7, choice 41): Home's card (the next meeting, the ready
 *   count and this quarter's total), the phone Home's "Your updates" and its row's status line
 *   (`summary.tsx`, from the same read as the card), and Ctrl+K's "Open Key projects" and, for the
 *   Run tick, "Start meeting".
 * - **The first visit** gets this file and its names only (`test/first-visit.test.ts`). The pages,
 *   the kit, the menu's count, Home's card, the status line, Ctrl+K's entries and their reads all
 *   load late.
 * - **Its pages' first reads are free** (Contour HQ's own tables, choice 21), so while someone is on
 *   one page, the others are fetched quietly (`warm`).
 */
import { lazy, type ComponentType } from 'react'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule, CommandsProps } from '@/shell/nav'
import { page } from '@/shell/page-route'
import {
  ACTIONS,
  ACTIONS_KEYWORDS,
  ACTIONS_PATH,
  ACTIONS_QUESTION,
  KEY_PROJECTS,
  KEY_PROJECTS_KEYWORDS,
  KEY_PROJECTS_QUESTION,
  MEETING_PATH,
  MINUTES,
  MINUTES_KEYWORDS,
  MINUTES_PATH,
  MINUTES_QUESTION,
  STATUS_UPDATES,
  STATUS_UPDATES_KEYWORDS,
  STATUS_UPDATES_QUESTION,
  STRATEGY_MEETING,
  STRATEGY_MEETING_DESCRIPTION,
  STRATEGY_MEETING_PATH,
  STRATEGY_TICKS,
  TAB_ICONS,
  UPDATES_PATH,
  YOUR_UPDATES,
} from './names'

type Prefetch = (args: PrefetchArgs) => void

/**
 * A page's first reads, from `prefetch.ts` in its own folder, loaded late: the reads' code isn't
 * in the first visit. A file that can't be loaded asks nothing.
 */
export function latePrefetch(load: () => Promise<{ prefetch: Prefetch }>): Prefetch {
  return (args) => {
    void load()
      .then(({ prefetch }) => {
        prefetch(args)
      })
      .catch(() => undefined)
  }
}

/** What a part shows when its file can't be downloaded (an old file gone after a deploy). */
const nothing = (): null => null

/** A part that loads late, from a file of its own: downloaded only when it is drawn. */
function late<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  return lazy(async (): Promise<{ default: ComponentType<P> }> => {
    try {
      return { default: await load() }
    } catch {
      return { default: nothing }
    }
  })
}

export const STRATEGY_MEETING_MODULE: AppModule = {
  id: 'strategy-meeting',
  app: 'strategy_meeting',
  name: STRATEGY_MEETING,
  icon: TAB_ICONS.tab,
  description: STRATEGY_MEETING_DESCRIPTION,
  warm: true,
  // The next meeting and the Now line (T1-5, choice 41). It comes late, after the other cards, so
  // its coming moves none of them, and its code loads late too.
  homeCards: [
    {
      id: 'strategy-meeting',
      component: late(async () => (await import('./home-card')).StrategyHomeCard),
      late: true,
    },
  ],
  // "Your updates" on the phone Home, after the Assistant's Speak (choice 41): Status updates, on
  // its first tab. A Viewer reads it too.
  phoneActions: [
    {
      id: 'your-updates',
      label: YOUR_UPDATES,
      icon: TAB_ICONS.statusUpdates,
      features: STRATEGY_TICKS,
      to: UPDATES_PATH,
    },
  ],
  // "Open Key projects" and "Start meeting" in Ctrl+K (choice 41), drawn only while it is open.
  commands: late<CommandsProps>(async () => (await import('./commands')).default),
  // Where the meeting's week is, on the phone Home's "Your work" row: Home's card's sentence, from
  // the same read (`summary.tsx`).
  summary: lateSummary(() => import('./summary')),
  // Home's card and the phone's row ask where the meeting's week is: it starts while Home's code
  // downloads.
  prefetchSummary: (client) => {
    void import('./now-prefetch')
      .then(({ prefetchNow }) => {
        prefetchNow(client)
      })
      .catch(() => undefined)
  },
  pages: [
    {
      to: STRATEGY_MEETING_PATH,
      label: KEY_PROJECTS,
      icon: TAB_ICONS.keyProjects,
      features: STRATEGY_TICKS,
      keywords: KEY_PROJECTS_KEYWORDS,
      purpose: KEY_PROJECTS_QUESTION,
      // Its address holds the other pages' and the meeting screen's: on them, Key projects isn't
      // the page you are on. So the meeting screen, on a shared screen with no menu, warms none of
      // the tab's pages (`warm`): nobody goes on to them from there.
      notActiveOn: [UPDATES_PATH, ACTIONS_PATH, MINUTES_PATH, MEETING_PATH],
    },
    {
      to: UPDATES_PATH,
      label: STATUS_UPDATES,
      icon: TAB_ICONS.statusUpdates,
      features: STRATEGY_TICKS,
      keywords: STATUS_UPDATES_KEYWORDS,
      purpose: STATUS_UPDATES_QUESTION,
      // How many of my updates wait for my check (choice 1). Nothing with none.
      count: late(async () => (await import('./menu-count')).UpdatesToCheck),
    },
    {
      to: ACTIONS_PATH,
      label: ACTIONS,
      icon: TAB_ICONS.actions,
      features: STRATEGY_TICKS,
      keywords: ACTIONS_KEYWORDS,
      purpose: ACTIONS_QUESTION,
    },
    {
      to: MINUTES_PATH,
      label: MINUTES,
      icon: TAB_ICONS.minutes,
      features: STRATEGY_TICKS,
      keywords: MINUTES_KEYWORDS,
      purpose: MINUTES_QUESTION,
    },
  ],
  routes: [
    {
      path: STRATEGY_MEETING_PATH.slice(1),
      // The tab's name, so Status updates reads "Strategy meeting > Status updates".
      handle: { crumb: STRATEGY_MEETING } satisfies RouteHandle,
      children: [
        {
          index: true,
          handle: {
            crumb: KEY_PROJECTS,
            prefetch: latePrefetch(() => import('./projects/prefetch')),
          } satisfies RouteHandle,
          ...page(() => import('./projects/index')),
        },
        {
          path: 'updates',
          handle: {
            crumb: STATUS_UPDATES,
            prefetch: latePrefetch(() => import('./updates/prefetch')),
          } satisfies RouteHandle,
          ...page(() => import('./updates/index')),
        },
        {
          path: 'actions',
          handle: {
            crumb: ACTIONS,
            prefetch: latePrefetch(() => import('./actions/prefetch')),
          } satisfies RouteHandle,
          ...page(() => import('./actions/index')),
        },
        {
          path: 'minutes',
          handle: {
            crumb: MINUTES,
            prefetch: latePrefetch(() => import('./minutes/prefetch')),
          } satisfies RouteHandle,
          ...page(() => import('./minutes/index')),
        },
      ],
    },
  ],
}
