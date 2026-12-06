/**
 * The projects on the website, in menu order. Each one is a module from its own folder under
 * src/apps/. The router, the sidebar, the command menu and Home all read this list, so adding a
 * project is its folder plus one line here.
 *
 * The menu reads Home, Reporting, Companies, Research, Deals, the Assistant (Today, Meetings, Call
 * logs), then the Lead Finder, and Admin at the bottom (PLAN-V31 choice 24: Home is "my day" and
 * comes first; Reporting, "how are we doing", is next). The shell draws Home itself; a project
 * could still go above it (`aboveHome`), but none does since PLAN-V31. The rest is PLAN-V22 choice
 * 1 and PLAN-V29's "Decided in chat", 5 (TBC with Levi). Reporting, Companies, Research and Deals
 * have one page each, so each is a plain link. Ctrl+K lists them in the same order. Home has an
 * order of its own (`HOME_ORDER`).
 */
import { CalendarDays, Megaphone } from 'lucide-react'
import { ASSISTANT } from '@/apps/assistant/module'
import { COMPANIES } from '@/apps/companies/module'
import { REPORTING } from '@/apps/dashboards/module'
import { DEALS_MODULE } from '@/apps/deals/module'
import { LEAD_FINDER } from '@/apps/lead-finder/module'
import { RESEARCH } from '@/apps/research/module'
import type { AppModule, PlannedModule } from '@/shell/nav'

export const MODULES: readonly AppModule[] = [
  REPORTING,
  COMPANIES,
  RESEARCH,
  DEALS_MODULE,
  ASSISTANT,
  LEAD_FINDER,
]

/**
 * The same projects in Home's order (PLAN-V31 choice 25): Home is "my day", so the work comes
 * first and "how are we doing" after it. Under what needs you today, the quick actions go in this
 * order (Start a run, then Find a company), and so do the cards: the Lead Finder's (two columns
 * wide), Companies', the slim Reporting card, then the rest as before. Runs and cost and the cards
 * that come late follow them (`home.tsx`).
 */
export const HOME_ORDER: readonly AppModule[] = [
  LEAD_FINDER,
  COMPANIES,
  REPORTING,
  RESEARCH,
  DEALS_MODULE,
  ASSISTANT,
]

/**
 * The order of the phone Home's quick actions (PLAN-V33 choice 34): the Assistant's Speak, then
 * Companies' Find a company, then the Lead Finder's Start a run. An action that stands in for
 * another (`PhoneAction.inPlaceOf`) takes its place when that one is hidden: the Assistant's Log a
 * call, where Start a run is (A3). A project not listed here brings no quick action to the phone.
 */
export const PHONE_ORDER: readonly AppModule[] = [ASSISTANT, COMPANIES, LEAD_FINDER]

/**
 * The projects still to be developed, in Levi's order: the 30 Oct meeting put calendar scheduling
 * and call notes right after the Lead Finder. Sources: PROJECTS.md and the meeting notes in
 * "minutes of meeting/". When one is built, it moves to MODULES. On Home, a project with `when`
 * gets its own card and the rest share one "Later" card. Meeting prep left the list on 9 Nov: the
 * Companies page and its call prep replace it (PLAN-V10 B1). Call notes left it on 15 Nov: Log call
 * and the Activity page, under Companies, replace it (PLAN-V17 T3-7). Deal review's daily task list
 * went on 19 Nov: the Assistant's Today lists the deals that need a nudge (PLAN-V22 T2-1). Research
 * left it on 30 Nov: it is built (PLAN-V29 T3-3), at the address it had here, `/research`. Deal
 * review left it the same day: the Deals tab is built (PLAN-V29 T5-5). Dashboards left it on 2 Dec,
 * at the address it had here, `/dashboards`: the tab is built (PLAN-V30 T3-1), with BD pipeline as
 * its first module (T4-1). It is named Reporting, at `/reporting`, since PLAN-V31 T3-1.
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
]
