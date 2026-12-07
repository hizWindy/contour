/**
 * Calendar as a module of the website (PLAN-V35 T6-9, choices 4, 5 and 47): a person's own week in
 * Outlook, with the client meetings booked here marked. It leaves the projects still to be
 * developed (`src/modules.ts`), at the address it had there, `/calendar`.
 *
 * - **Who sees it:** anyone with the "Book meetings in Outlook" tick (`calendar.book`), which each
 *   role starts with (choice 4). A Viewer may look, but can't connect. Someone without the tick
 *   sees no Calendar in the menu, on Home or in Ctrl+K, and the page says it isn't open to them.
 * - **One page in the menu,** so a plain link. In the list it comes right after the Assistant
 *   (choice 5). Ctrl+K finds it by "open calendar" and "outlook" too.
 * - **No colour of its own:** its tile is Stone, like Reporting's (`shell/tone.ts`).
 * - **On Home:** a card with the next few events (`home-card.tsx`), and on the phone Home a status
 *   line (`summary.tsx`).
 * - **In the profile menu:** "Connect Outlook calendar", or who is connected and Disconnect
 *   (`account-items.tsx`), with the part the frame draws for them (`frame.tsx`).
 * - **Everything but its frame loads late:** the first visit gets this file, its words and Home's
 *   card frame. The hooks, the week view and the time zone code come with what uses them
 *   (`parts.ts`).
 *
 * - **"Book a meeting"** (T6-4): one of Home's quick actions (`book-action.tsx`, a link) and an
 *   entry in Ctrl+K (`commands.tsx`, loaded late), each for someone who may book, never a Viewer.
 *   Both open the tab with the booking card open (`?book=1`). The tab has the button itself.
 */
import { CalendarDays } from 'lucide-react'
import { lazy } from 'react'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { BookMeetingAction } from './book-action'
import { CalendarHomeCard } from './home-card'
import { CalendarAccountItems, CalendarFrame } from './parts'
import {
  CALENDAR,
  CALENDAR_DESCRIPTION,
  CALENDAR_KEYWORDS,
  CALENDAR_PATH,
  CALENDAR_PURPOSE,
} from './words'

/** The week the tab asks for first, started while its code downloads. A failed load is quiet. */
function prefetchWeek(args: PrefetchArgs): void {
  void import('./prefetch')
    .then(({ prefetchCalendar }) => {
      prefetchCalendar(args)
    })
    .catch(() => undefined)
}

export const CALENDAR_MODULE: AppModule = {
  id: 'calendar',
  app: 'calendar',
  name: CALENDAR,
  icon: CalendarDays,
  description: CALENDAR_DESCRIPTION,
  homeCards: [{ id: 'calendar', component: CalendarHomeCard }],
  // "Book a meeting" among Home's quick actions, after the ones before it in Home's order.
  homeActions: [
    { id: 'book-meeting', features: ['calendar.book'], write: true, component: BookMeetingAction },
  ],
  commands: lazy(() => import('./commands')),
  prefetchSummary: (client) => {
    void import('./prefetch')
      .then(({ prefetchCalendarHome }) => {
        prefetchCalendarHome(client)
      })
      .catch(() => undefined)
  },
  summary: lateSummary(() => import('./summary')),
  pages: [
    {
      to: CALENDAR_PATH,
      label: CALENDAR,
      icon: CalendarDays,
      features: ['calendar.book'],
      keywords: CALENDAR_KEYWORDS,
      purpose: CALENDAR_PURPOSE,
    },
  ],
  accountItems: CalendarAccountItems,
  frame: CalendarFrame,
  routes: [
    {
      path: CALENDAR_PATH.slice(1),
      handle: { crumb: CALENDAR, prefetch: prefetchWeek } satisfies RouteHandle,
      ...page(() => import('./index')),
    },
  ],
}
