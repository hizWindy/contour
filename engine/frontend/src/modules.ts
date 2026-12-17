/**
 * The projects on the website, in menu order. Each one is a module from its own folder under
 * src/apps/. The router, the sidebar, the command menu and Home all read this list, so adding a
 * project is its folder plus one line here.
 *
 * The list reads Home, Reporting, Companies, Research, Deals, the Assistant (Today, Meetings, Call
 * logs), the Strategy meeting, Calendar, then the Lead Finder, and Admin at the bottom (PLAN-V31
 * choice 24: Home is "my day" and comes first; Reporting, "how are we doing", is next; Calendar
 * came right after the Assistant in PLAN-V35 T6-9, choice 5, and the Strategy meeting sits between
 * them since PLAN-V38 T1-1, choice 1, as the prototype's menu has it). The shell draws Home
 * itself; a project could still go above it (`aboveHome`), but none does since PLAN-V31. The rest
 * is PLAN-V22 choice 1 and PLAN-V29's "Decided in chat", 5 (TBC with Levi). Reporting, Companies,
 * Research, Deals and Calendar have one page each, so each is a plain link. Ctrl+K lists them in
 * the same order. Home has an order of its own (`HOME_ORDER`).
 *
 * PLAN-V35 adds three projects. Each lane puts its own in its place in the three lists below, and
 * in the tests that pin the order (`shell/command-order.test.ts`, each `apps/<name>/module.test`,
 * `shell/menu-list.test.tsx`, `shell/home.test.tsx` and `shell/phone-home.test.tsx`). They are
 * Stone, like Reporting, so they set no `tone` (`shell/tone.ts`).
 */
import { Megaphone } from 'lucide-react'
import { ASSISTANT } from '@/apps/assistant/module'
import { CALENDAR_MODULE } from '@/apps/calendar/module'
import { COMPANIES } from '@/apps/companies/module'
import { REPORTING } from '@/apps/dashboards/module'
import { DEALS_MODULE } from '@/apps/deals/module'
import { FINANCE_MODULE } from '@/apps/finance/module'
import { LEAD_FINDER } from '@/apps/lead-finder/module'
import { OPS } from '@/apps/ops/module'
import { RESEARCH } from '@/apps/research/module'
import { STRATEGY_MEETING_MODULE } from '@/apps/strategy-meeting/module'
import type { AppModule, PlannedModule } from '@/shell/nav'

/*
  The menu's order once PLAN-V35 is built (choice 5, TBC at Al-khair's look, A1):

    Home, Reporting, Companies, Research, Deals, the Assistant, Calendar, the Lead Finder, Ops,
    Finance, then Admin.

  So Calendar is right after ASSISTANT (Part 6, T6-9: built, and out of PLANNED), Ops goes right
  after LEAD_FINDER (Part 4), and Finance last, after Ops (Part 2). Ctrl+K and the People tab's
  groups follow this list as it is. The side menu draws the projects with one page first, as plain
  links, then the ones with more pages (`menu-list.ts`), and the list's order holds inside each of
  the two. So Calendar, with its one page, sits with the plain links, after Deals and above the
  Assistant's group, and an Ops with one page would too: choice 5's order shows in the side menu
  only for a project with more than one page.

  PLAN-V38 T1-1 (choice 1) puts the Strategy meeting right after ASSISTANT in all three lists. It
  has four pages, so in the side menu and the phone's Menu its group comes right after the
  Assistant's, as the prototype's menu has it.
*/
export const MODULES: readonly AppModule[] = [
  REPORTING,
  COMPANIES,
  RESEARCH,
  DEALS_MODULE,
  ASSISTANT,
  STRATEGY_MEETING_MODULE,
  CALENDAR_MODULE,
  LEAD_FINDER,
  OPS,
  FINANCE_MODULE,
]

/**
 * The same projects in Home's order (PLAN-V31 choice 25): Home is "my day", so the work comes
 * first and "how are we doing" after it. Under what needs you today, the quick actions go in this
 * order (Start a run, then Find a company), and so do the cards: the Lead Finder's (two columns
 * wide), Companies', the slim Reporting card, then the rest as before. Runs and cost and the cards
 * that come late follow them (`home.tsx`).
 *
 * Home's order once PLAN-V35 is built (choice 5, TBC at Al-khair's look, A1): the Lead Finder,
 * Companies, Reporting, Research, Deals, the Assistant, Calendar, Ops, Finance. So Calendar is
 * right after ASSISTANT (Part 6, T6-9: its card is the last of the cards here), then Ops (Part 4),
 * then Finance last (Part 2). The quick actions follow the same order: New claim and Book a
 * meeting (T6-4) come after the ones here. The Strategy meeting is right after ASSISTANT (PLAN-V38
 * choice 1): its card comes late, as the Assistant's does, right after the Assistant's.
 */
export const HOME_ORDER: readonly AppModule[] = [
  LEAD_FINDER,
  COMPANIES,
  REPORTING,
  RESEARCH,
  DEALS_MODULE,
  ASSISTANT,
  STRATEGY_MEETING_MODULE,
  CALENDAR_MODULE,
  OPS,
  FINANCE_MODULE,
]

/**
 * The order of the phone Home's quick actions (PLAN-V33 choice 34): the Assistant's Speak, then
 * Companies' Find a company, then the Lead Finder's Start a run. An action that stands in for
 * another (`PhoneAction.inPlaceOf`) takes its place when that one is hidden: the Assistant's Log a
 * call, where Start a run is (A3). A project not listed here brings no quick action to the phone.
 *
 * PLAN-V35 gives the phone "New claim" (Part 2's T2-4). A project that brings a phone quick action
 * joins this list after the three here, in Home's order (choice 5: Calendar, Ops, then Finance), so
 * Speak stays first. Calendar brings none yet (T6-9): its row in "Your work" opens the tab. The phone Home has room for three squares in a row (PLAN-V33 choice 34): how
 * a fourth sits is TBC at Al-khair's look.
 *
 * The Strategy meeting is right after ASSISTANT (PLAN-V38 choice 1), for its "Your updates" (Part
 * 7, choice 41). With every project, five squares show, four in a row: how the fifth sits is TBC
 * at Al-khair's look.
 */
export const PHONE_ORDER: readonly AppModule[] = [
  ASSISTANT,
  STRATEGY_MEETING_MODULE,
  COMPANIES,
  LEAD_FINDER,
  FINANCE_MODULE,
]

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
 * its first module (T4-1). It is named Reporting, at `/reporting`, since PLAN-V31 T3-1. Calendar
 * left it on 7 Dec, at the address it had here, `/calendar`: the tab is built (PLAN-V35 T6-9). Only
 * the Company hub is left, with no `when`, so Home shows it in the one "Later" card.
 */
export const PLANNED: readonly PlannedModule[] = [
  {
    id: 'company-hub',
    name: 'Company hub',
    icon: Megaphone,
    to: '/company-hub',
    description: 'Company announcements, and an onboarding guide for new starters.',
    status: 'An idea from Levi (30 Oct). Not planned yet.',
  },
]
