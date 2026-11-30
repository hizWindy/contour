/**
 * The projects on the website, in menu order. Each one is a module from its own folder under
 * src/apps/. The router, the sidebar, the command menu and Home all read this list, so adding a
 * project is its folder plus one line here.
 *
 * The menu reads Home, Companies, Research, Deals, the Assistant (Today, Meetings, Call logs), then
 * the Lead Finder (PLAN-V22 choice 1, and PLAN-V29's "Decided in chat", 5, TBC with Levi).
 * Companies, Research and Deals have one page each, so each is a plain link right under Home.
 * Ctrl+K lists them in the same order. Home places its wide card first, whatever this order
 * (`home.tsx`).
 */
import { CalendarDays, LayoutDashboard, Megaphone } from 'lucide-react'
import { ASSISTANT } from '@/apps/assistant/module'
import { COMPANIES } from '@/apps/companies/module'
import { DEALS_MODULE } from '@/apps/deals/module'
import { LEAD_FINDER } from '@/apps/lead-finder/module'
import { RESEARCH } from '@/apps/research/module'
import type { AppModule, PlannedModule } from '@/shell/nav'

export const MODULES: readonly AppModule[] = [
  COMPANIES,
  RESEARCH,
  DEALS_MODULE,
  ASSISTANT,
  LEAD_FINDER,
]

/**
 * The projects still to be developed, in Levi's order: the 30 Oct meeting put calendar scheduling
 * and call notes right after the Lead Finder. Sources: PROJECTS.md and the meeting notes in
 * "minutes of meeting/". Dashboards was added at the end on 5 Nov and is not from those notes.
 * When one is built, it moves to MODULES. On Home, a project with `when` gets its own card and the
 * rest share one "Later" card. Meeting prep left the list on 9 Nov: the Companies page
 * and its call prep replace it (PLAN-V10 B1). Call notes left it on 15 Nov: Log call and the
 * Activity page, under Companies, replace it (PLAN-V17 T3-7). Deal review's daily task list went
 * on 19 Nov: the Assistant's Today lists the deals that need a nudge (PLAN-V22 T2-1). Research left
 * it on 30 Nov: it is built (PLAN-V29 T3-3), at the address it had here, `/research`. Deal review
 * left it the same day: the Deals tab is built (PLAN-V29 T5-5).
 */
export const PLANNED: readonly PlannedModule[] = [
  {
    id: 'calendar',
    name: 'Calendar',
    icon: CalendarDays,
    to: '/calendar',
    description:
      'Set up meetings and calendar invites in Outlook from the app, like "a meeting with James on Tuesday at 10".',
    status: 'Next after the Lead Finder (Levi, 30 Oct). Needs Outlook admin access (TBC).',
    when: 'Next',
    short: 'Set up meetings and invites in Outlook, like "a meeting with James on Tuesday at 10".',
    needs: 'Needs Outlook admin access (TBC)',
  },
  {
    id: 'company-hub',
    name: 'Company hub',
    icon: Megaphone,
    to: '/company-hub',
    description: 'Company announcements, and an onboarding guide for new starters.',
    status: 'An idea from Levi (30 Oct). Not planned yet.',
  },
  {
    id: 'dashboards',
    name: 'Dashboards',
    icon: LayoutDashboard,
    to: '/dashboards',
    description:
      'Different dashboards in one place: dashboards for the company, and dashboards for sales.',
    status: 'Not planned yet. Which dashboards, and which numbers they show, are TBC.',
  },
]
