/**
 * The pages of the website. The sidebar, the command menu, Home and the tests read these lists, so
 * a page has one name and one icon everywhere (DESIGN.md: "Same thing, same look").
 *
 * Each project is a module (`AppModule`, listed in src/modules.ts) that brings its own pages. Home
 * and the Admin tabs are shared: they belong to no one project.
 */
import {
  Activity,
  Building2,
  CalendarClock,
  Database,
  FileSearch,
  House,
  ListChecks,
  Newspaper,
  Settings2,
  SlidersHorizontal,
  Table2,
  Upload,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { QueryClient } from '@tanstack/react-query'
import type { ComponentType, ReactNode, RefObject } from 'react'
import type { RouteObject } from 'react-router'
import type { Feature } from '@/auth/can'
import type { ProjectTone } from './tone'

export interface NavItem {
  /** The address, like "/results". */
  to: string
  /** The name in the sidebar, the breadcrumbs and the command menu. */
  label: string
  icon: LucideIcon
  /** Extra words the command menu also matches, like "csv" for Results. */
  keywords?: string[]
  /** What the page is for, in a sentence a person outside the team would understand. */
  purpose?: string
  /** Other addresses that count as this page in the menu: a lead card ("/leads") is in Results. */
  alsoActiveOn?: readonly string[]
  /**
   * Addresses inside this one that are another page of the menu, so this page isn't marked there:
   * Meetings ("/assistant/meetings") is not Today ("/assistant").
   */
  notActiveOn?: readonly string[]
  /**
   * Any of these feature ticks unlocks the page in menus and Home. A project's page says who may
   * open it in one of three ways: its ticks here, `platformAdminOnly`, or `open`
   * (`shell/open-pages.test.tsx` checks every project's pages).
   */
  features?: readonly Feature[]
  /** True when only the Platform admin can open the page (Admin settings and Test set). */
  platformAdminOnly?: boolean
  /**
   * True when anyone signed in may open the page, with no tick, like Finance's "My claims"
   * (PLAN-V35 choice 4). Its project then shows to everyone signed in: in the menu, on Home and in
   * Ctrl+K, with this page and whichever of its other pages the person has a tick for. The page
   * itself wears no `FeatureGuard`, so its address opens too; a ticked page of the same project
   * keeps its guard and is still refused without its tick. The server decides either way.
   */
  open?: boolean
  /**
   * A count at the end of the page's row in the menu, like Call logs' calls to confirm (PLAN-V17
   * T3-7). It asks for its own data, gives the link its words for a screen reader ("Call logs, 7
   * calls to confirm"), and draws nothing when there is nothing to count. It may be a `lazy`
   * component: the menu draws it inside a `Suspense`. Folded to icons, the menu hides it.
   */
  count?: ComponentType
}

/** What a project's own Ctrl+K entries get from the menu (`AppModule.commands`). */
export interface CommandsProps {
  /** Closes the menu and opens `to`. A page that takes the focus as it opens keeps it. */
  go: (to: string) => void
  /** Closes the menu, then does `action`, like opening the mic check (PLAN-V18 T3-4). */
  run: (action: () => void) => void
}

/**
 * A project on the website, like the Lead Finder. It brings its menu pages and its addresses, and
 * the sidebar, the command menu and Home build themselves from it. Adding a project is its folder
 * under src/apps/ plus one line in src/modules.ts.
 */
export interface AppModule {
  /** A short name for code and tests, like "lead-finder". */
  id: string
  /**
   * The backend's name for the project, like "lead_finder". A person with none of its ticks (and
   * who isn't an Admin) doesn't see the project in the menu, on Home or in Ctrl+K (PLAN-V9 E1),
   * unless one of its pages is open to anyone signed in (`NavItem.open`, PLAN-V35 choice 4). Such a
   * project's other parts (its Home cards, quick actions, Ctrl+K entries and frame parts) are then
   * drawn for everyone signed in, so each checks its own tick.
   */
  app?: string
  /** The name in the sidebar and on Home. */
  name: string
  icon: LucideIcon
  /** Its quiet colour (DESIGN.md "Project colour"), for its icon tiles, menu icon and Home card. */
  tone?: ProjectTone
  /**
   * Drawn above Home, in the menu and in Ctrl+K while nothing is typed. Only for a project with one
   * page, which the menu draws as a plain link. Optional, off by default. Dashboards used it
   * (PLAN-V30 choice 18) until it became Reporting, under Home (PLAN-V31 choice 24): none does now.
   */
  aboveHome?: boolean
  /** What the project does, in one sentence, for its card on Home. */
  description: string
  /**
   * The project's own cards on Home, in place of the plain card (its name, `summary` and pages).
   * Each card asks for its own data. Optional.
   */
  homeCards?: readonly HomeCard[]
  /** One sentence under the greeting on Home, like what the last run found. Optional. */
  homeLine?: ComponentType
  /**
   * What needs the person today, first on Home, right under the greeting (PLAN-V31 choice 25: the
   * Assistant's top 3 of Today). It asks for its own data and keeps its room while that comes, so
   * nothing under it jumps. Optional.
   */
  homeToday?: ComponentType
  /**
   * Its quick actions on Home, beside what needs you today, like the Lead Finder's "Start a run"
   * (PLAN-V31 choice 25). Each shows only to someone it is open to. Optional.
   */
  homeActions?: readonly HomeAction[]
  /**
   * What needs the person today on the phone Home (PLAN-V33 choices 31 and 32): the Assistant's
   * big number of things, a line that names them, and a sheet with the top 3. It asks for its own
   * data and keeps its room while that comes. Optional.
   */
  phoneToday?: ComponentType
  /**
   * What needs the person today, for someone who can't see this project (PLAN-V35 T1-4, choice 7):
   * the Assistant's card of what their other projects add to Today, like Finance's claims to
   * approve. Home draws it only for them, late, after its other cards: it draws nothing until it
   * has something to show, and takes no place till then, so with nothing Home is as it was and
   * its coming moves no other card. `phoneTodayOpen` is the same on the phone Home, after "Your
   * work". Optional.
   */
  homeTodayOpen?: ComponentType
  phoneTodayOpen?: ComponentType
  /**
   * Starts what `homeTodayOpen` and `phoneTodayOpen` ask for, while Home's code downloads, only
   * for someone who can't see this project. Optional.
   */
  prefetchTodayOpen?: (client: QueryClient) => void
  /**
   * Its quick actions on the phone Home (PLAN-V33 choice 34), like the Assistant's "Speak": a
   * square each, with its name under it. Home draws them in its own order (`PHONE_ORDER` in
   * src/modules.ts), each only for someone it is open to. Optional.
   */
  phoneActions?: readonly PhoneAction[]
  /**
   * The page its row in the phone Home's "Your work" opens, when it isn't its first page, like the
   * Lead Finder's Results, where its status line's leads are (PLAN-V33 T5-2). Someone who can't
   * open it gets the first of its pages they can. Optional.
   */
  mainPage?: string
  /**
   * Where the project stands, as its status line (PLAN-V33 T5-1, choice 33): the first of its facts
   * with a number above 0 ("**2 deals** need a next step"), else "Nothing new", from our own data
   * with no AI (`status-line.tsx`). It shows on the phone Home's "Your work" rows, and in its plain
   * Home card. It draws nothing when its read fails. A project loads it late from a file of its
   * own with `lateSummary`, which keeps its room while the file comes. Optional.
   */
  summary?: ComponentType
  /**
   * Starts what its Home cards, its Home line or its `summary` ask for, while Home's code
   * downloads (PLAN-V7 C1). Optional.
   */
  prefetchSummary?: (client: QueryClient) => void
  /** Its pages, in menu order. On Home each shows with its `purpose`. */
  pages: readonly NavItem[]
  /**
   * Opts in to warming (Improvements 1, #10, `warm-module.ts`): while someone is on one of its
   * pages, the code and the first reads of its other pages are fetched quietly, so a switch between
   * them finds both. Only for a project whose pages' first reads are cheap: a page's first reads
   * run on the server whether or not the person ever opens it. Optional, off by default.
   */
  warm?: boolean
  /**
   * Its own actions in Ctrl+K, after its pages, like "Log a call" (PLAN-V17 T3-7). The component
   * draws `CommandItem`s, or nothing, and asks for its own data. It is drawn only while Ctrl+K is
   * open, inside a `Suspense`, so it may be a `lazy` component. Optional.
   */
  commands?: ComponentType<CommandsProps>
  /**
   * Its own rows in the account menu, before "Sign out", like "Check my mic" (PLAN-V18 T3-4). The
   * component draws `DropdownMenuItem`s, or nothing. It is drawn inside a `Suspense`, so it may be
   * a `lazy` component. Optional.
   */
  accountItems?: ComponentType
  /**
   * A part drawn once in the app frame, on every page, for something that may open from anywhere,
   * like the mic check that Ctrl+K and the account menu open (PLAN-V18 T3-4). It draws nothing
   * until it is asked. It is drawn inside a `Suspense`, so it may be a `lazy` component. Optional.
   */
  frame?: ComponentType
  /**
   * Its own button in the top bar, before Ctrl+K, like the Assistant's "Speak (V)" (PLAN-V22
   * T3-1). It is drawn inside a `Suspense`, so it may be a `lazy` component. Optional.
   */
  topBar?: ComponentType
  /** Its addresses, inside the app frame. */
  routes: RouteObject[]
}

/** A card on Home that a project brings (`AppModule.homeCards`). */
export interface HomeCard {
  /** A short name for code and tests, like "lead-finder". */
  id: string
  /** The card. It asks for its own data, and is a region named by its title. */
  component: ComponentType
  /** The project's main card: two columns wide on a laptop, beside the narrow cards. */
  wide?: boolean
  /**
   * A card that may draw nothing, or come after Home has drawn, because it waits for a switch
   * (Companies' "Upcoming meetings", PLAN-V17 T3-11). It goes after every other card, Runs and
   * cost too, so its coming moves none of them; it takes no place while it draws nothing; and it
   * brings its own fade (`Reveal`) for when it comes. Home draws it inside a `Suspense` with no
   * fallback, so it may be a `lazy` component.
   */
  late?: boolean
}

/**
 * A quick action on Home that a project brings (`AppModule.homeActions`), like "Start a run": a
 * link drawn as a button, or a small form, like "Find a company". Home draws the ones this person
 * may use under one title, in Home's order of the projects.
 */
export interface HomeAction {
  /** A short name for code and tests, like "start-run". */
  id: string
  /** Any of these ticks shows it. Omit for anyone who sees the project. */
  features?: readonly Feature[]
  /** It changes something, so a Viewer, who can look but not change, never sees it. */
  write?: boolean
  /** The action itself. It is in the first visit, so it stays small. */
  component: ComponentType
}

/** A phone quick action's sheet (`PhoneAction.sheet`), like Companies' "Find a company". */
export interface PhoneSheet {
  /** Its title, at the top. A screen reader says it as the sheet's name. */
  title: string
  /**
   * What it holds. `focusRef` goes on what should have the focus as the sheet opens, like a search
   * field. Inside the sheet, a part that leaves the page in code uses `useLeaveSheet()`.
   */
  component: ComponentType<{ focusRef?: RefObject<HTMLInputElement | null> }>
}

/** What a phone quick action's `onlyWhile` draws: the action, or its place kept while it waits. */
export interface OnlyWhileProps {
  /** The action, drawn while it is on. */
  children: ReactNode
  /** Its place, kept unseen while the switch it waits for is on its way. */
  waiting: ReactNode
}

interface PhoneActionBase {
  /** A short name for code and tests, like "speak". */
  id: string
  /** Its name, under its square: what a screen reader says. */
  label: string
  /** Its icon, in the square. It may be a `lazy` component: the square is there without it. */
  icon: ComponentType<{ className?: string }>
  /** Any of these ticks shows it. Omit for anyone who sees the project. */
  features?: readonly Feature[]
  /** It changes something, so a Viewer, who can look but not change, never sees it. */
  write?: boolean
  /** The screen's one Navy button (choice 34: Speak). The others are Stone. */
  primary?: boolean
  /**
   * Shown only while the action with this id is hidden, in its place, like Log a call for Start a
   * run (A3). It has no place of its own.
   */
  inPlaceOf?: string
  /**
   * Shown only while a switch is on, like Log a call while call notes are on (PLAN-V33 T5-5): it
   * draws the action (`children`) when on, `waiting` while that isn't known yet, and nothing when
   * off or when the switch can't be read. It may be a `lazy` component: while it downloads, the
   * action's place is kept too, so nothing moves when it comes.
   */
  onlyWhile?: ComponentType<OnlyWhileProps>
}

/**
 * A quick action on the phone Home (`AppModule.phoneActions`, PLAN-V33 choice 34): a 64px square
 * with Contour's 10px corners, and its name under it. It opens a page (`to`), does something here
 * (`run`, like opening the voice bar), or opens a sheet from the bottom (`sheet`). Plain data in
 * the first visit, so it stays small.
 */
export type PhoneAction = PhoneActionBase &
  ({ to: string } | { run: () => void } | { sheet: PhoneSheet })

/**
 * A project still to be developed. It has a row in the menu, a card on Home and one page that says
 * what it will do and where it stands. Once it is built, it becomes an `AppModule`.
 */
export interface PlannedModule {
  /** A short name for code and tests, like "meeting-prep". */
  id: string
  name: string
  icon: LucideIcon
  /** Its page for now, at the address the project will use, like "/meeting-prep". */
  to: string
  /** What it will do, in a sentence or two. */
  description: string
  /** Where it stands and who said so, like "On hold (Levi, 23 Oct)". */
  status: string
  /**
   * Its place in the queue, in one word for Home, like "Next" or "Third". Without it, the project
   * is listed under "Later" on Home.
   */
  when?: string
  /** On Home, under its card: what it waits for, like "Needs HubSpot write access (TBC)". */
  needs?: string
  /** On Home, a shorter version of `description` that fits a small card. */
  short?: string
}

/**
 * The first page: one card per project. No extra words: the command menu matches loosely, and
 * "projects" would catch "csv" before Results does.
 */
export const HOME: NavItem = { to: '/', label: 'Home', icon: House }

/** The shared Admin page, at the bottom of the menu. The command menu lists its tabs instead. */
export const ADMIN: NavItem = {
  to: '/admin',
  label: 'Admin',
  icon: Settings2,
  platformAdminOnly: true,
}

/**
 * The sections of the Admin page, in order, group by group (`ADMIN_GROUPS`). Each has its own
 * address under /admin, and its purpose is one short line above it (PLAN-V13 T1-6). Admin opens
 * on Health.
 */
export const ADMIN_TABS: readonly NavItem[] = [
  {
    to: '/admin/health',
    label: 'Health',
    icon: Activity,
    keywords: ['status', 'working', 'errors', 'api', 'check'],
    purpose: 'Is everything working?',
  },
  {
    to: '/admin/runs',
    label: 'Runs and cost',
    icon: ListChecks,
    keywords: ['spend', 'chart'],
    purpose: 'What each run found, and what it cost.',
  },
  {
    to: '/admin/schedules',
    label: 'Schedules',
    icon: CalendarClock,
    keywords: ['automatic', 'every', 'fortnight', 'daily', 'round', 'budget'],
    purpose: 'What starts on its own, and when.',
  },
  {
    to: '/admin/searches',
    label: 'Search log',
    icon: FileSearch,
    keywords: ['claude', 'sources'],
    purpose: 'Every request to Claude, and where the money went.',
  },
  {
    to: '/admin/memory',
    label: 'Memory',
    icon: Database,
    keywords: ['notes', 'search'],
    purpose: 'What the engine remembers from past research.',
  },
  {
    to: '/admin/hubspot',
    label: 'HubSpot',
    icon: Upload,
    keywords: ['import', 'watchlist'],
    purpose: 'The connection, the syncs and the writes.',
  },
  {
    to: '/admin/sources',
    label: 'Sources',
    icon: Building2,
    keywords: ['property daily', 'arealytics', 'leases', 'tools', 'browser'],
    purpose: 'The property tools: on or off, signed in, pages read.',
  },
  {
    // PLAN-V34 T3-4: the newsletters, read only. One goes on in the outlets file (choice 21).
    to: '/admin/newsletters',
    label: 'Newsletters',
    icon: Newspaper,
    keywords: ['rss', 'news', 'outlets', 'headlines'],
    purpose: 'The newsletters: on or off, last read, and what each found.',
  },
  {
    // PLAN-V26 T4-1 and T4-3: a look at each table, a few edits, for the Platform admin.
    to: '/admin/data',
    label: 'Data',
    icon: Table2,
    keywords: ['database', 'tables', 'records'],
    purpose: 'Every table, to look at. Emails and phones are hidden.',
  },
  {
    to: '/admin/people',
    label: 'People',
    icon: Users,
    keywords: ['accounts', 'access', 'users', 'staff'],
    purpose: 'Who can sign in, and which projects each may use.',
  },
  {
    to: '/admin/settings',
    label: 'Settings',
    icon: SlidersHorizontal,
    keywords: ['caps', 'models'],
    purpose: 'Spending limits, models, and how much runs at once.',
  },
]

/**
 * Admin's sections in three groups, each under a short heading (Al-khair's ask of 10 Dec 2026: 11
 * tabs in a row wrapped onto a second line). The side list on a laptop and the "Admin section"
 * list show them so, in `ADMIN_TABS`' order.
 */
export const ADMIN_GROUPS: readonly { label: string; tabs: readonly string[] }[] = [
  {
    label: 'Health and runs',
    tabs: ['/admin/health', '/admin/runs', '/admin/schedules', '/admin/searches'],
  },
  {
    label: 'Data and connections',
    tabs: [
      '/admin/memory',
      '/admin/hubspot',
      '/admin/sources',
      '/admin/newsletters',
      '/admin/data',
    ],
  },
  { label: 'People and settings', tabs: ['/admin/people', '/admin/settings'] },
]

/** The name of an Admin tab from the last part of its address ("searches" gives "Search log"). */
export function adminTabLabel(segment: string): string | undefined {
  return ADMIN_TABS.find((tab) => tab.to === `/admin/${segment}`)?.label
}

/** The Admin tab that is open at `pathname` ("/admin/searches"), if any. */
export function adminTabAt(pathname: string): NavItem | undefined {
  return ADMIN_TABS.find((tab) => isWithin(pathname, tab.to))
}

/** True when `pathname` is the page `to`, or a page inside it ("/runs/123" is in "/runs"). */
export function isWithin(pathname: string, to: string): boolean {
  return pathname === to || pathname.startsWith(`${to}/`)
}

/** True when the menu should mark `item` as the page you are on. */
export function isHere(pathname: string, item: NavItem): boolean {
  if ((item.notActiveOn ?? []).some((to) => isWithin(pathname, to))) {
    return false
  }
  return [item.to, ...(item.alsoActiveOn ?? [])].some((to) => isWithin(pathname, to))
}
