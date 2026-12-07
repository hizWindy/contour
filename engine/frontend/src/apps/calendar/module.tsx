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
 * "Book a meeting" isn't here yet: the tab's button, Home's quick action (`homeActions`) and
 * Ctrl+K's entry (`commands`) come with the booking card (T6-4).
 */
import { CalendarDays } from 'lucide-react'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule } from '@/shell/nav'
import { page } from '@/shell/page-route'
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
