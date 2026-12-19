/**
 * What the signed-in person is allowed to see and do on the website (PLAN-V19 Part 2 & 3).
 *
 * The backend always enforces every tick and role: this only keeps the website from offering
 * buttons, tabs and pages that would answer 403.
 */
import { useMe, type SignIn, type SignedInUser } from '@/api/hooks/auth'
import type { Schemas } from '@/api/types'

export type Role = SignedInUser['role']

/**
 * Every tick, as the server names them (`FEATURES` in `core/auth/features.py`): 23 since PLAN-V38
 * T1-1. PLAN-V35 T1-1 added Finance's two, Ops' one, Calendar's one and three more of Reporting's,
 * in the order its choice 2 lists them; PLAN-V38 T1-1 added the Strategy meeting's two and
 * Reporting's "Strategy meeting", in the order its choice 2 lists them. All ten are opt-in
 * (`OPT_IN_FEATURES`). The server lists them in another order; nothing here reads the order but
 * the People tab, which sends the ticks in it.
 */
export const ALL_FEATURES = [
  'lead_finder.start_run',
  'lead_finder.results',
  'lead_finder.rules',
  'lead_finder.send_to_hubspot',
  'companies.companies',
  'companies.call_logs',
  'companies.meetings',
  'companies.call_prep',
  'companies.research',
  'companies.deals',
  'dashboards.overview',
  'dashboards.bd',
  'dashboards.sales',
  'finance.approve',
  'finance.card_coding',
  'ops.jobs',
  'calendar.book',
  'dashboards.claims',
  'dashboards.card_coding',
  'dashboards.ops',
  'strategy_meeting.join',
  'strategy_meeting.run',
  'dashboards.strategy',
] as const

export type Feature = (typeof ALL_FEATURES)[number]

/** A tick as the API's contract lists it, in a request's body (the People tab's add and edit). */
export type ContractFeature = NonNullable<Schemas['PersonIn']['features']>[number]

const FEATURE_KEYS: ReadonlySet<string> = new Set(ALL_FEATURES)

function isContractFeature(feature: string): feature is ContractFeature {
  return FEATURE_KEYS.has(feature)
}

/**
 * `features` for a request's body, typed as the contract lists them. The website's ticks and the
 * contract's are one list (`can.test.ts` checks type against type), so this drops nothing. It is
 * here because the generated types can trail the website: PLAN-V35 T1-1 added seven ticks on both
 * sides at once, and the contract's types come with the backend's half. With no cast, it reads the
 * same before and after they arrive.
 */
export function contractFeatures(features: readonly Feature[]): ContractFeature[] {
  return features.filter(isContractFeature)
}

/**
 * The dashboards' ticks (PLAN-V30 choice 2): one for each module, in the server's order. Any of
 * them shows the Reporting tab; each opens its own module. Claims, Card coding and Ops have their
 * ticks since PLAN-V35 T1-1 (choice 2), before their modules: PLAN-V35 Parts 2, 3 and 4 build
 * those (`BUILT_MODULES` in `apps/dashboards/params.ts`), and until then such a tick opens no
 * report. The Strategy meeting's report has its tick since PLAN-V38 T1-1 (choice 2), and its
 * module comes with PLAN-V38 Part 7. The keys stay `dashboards.*` (PLAN-V31 choice 23): people
 * never see them.
 */
export const DASHBOARD_FEATURES = [
  'dashboards.overview',
  'dashboards.bd',
  'dashboards.sales',
  'dashboards.claims',
  'dashboards.card_coding',
  'dashboards.ops',
  'dashboards.strategy',
] as const satisfies readonly Feature[]

/**
 * True when this person may open a Reporting module, like "bd": they have its tick (Home's
 * Reporting card, PLAN-V31 T3-2). A module with no tick of its own here yet opens to no one.
 */
export function canOpenDashboard(signIn: SignIn | undefined, key: string): boolean {
  const tick = DASHBOARD_FEATURES.find((feature) => feature === `dashboards.${key}`)
  return tick !== undefined && canUse(signIn, tick)
}

/**
 * Research (with My accounts), Deals (PLAN-V29 choice 2), the dashboards (PLAN-V30 choice 2),
 * PLAN-V35's seven (choice 2: Finance's two, Ops' and Calendar's, and Reporting's Claims, Card
 * coding and Ops) and PLAN-V38's three (choice 2: the Strategy meeting's two and its report's): a
 * Platform admin ticks them one person at a time. No role starts with them and an old `apps` list
 * never brings them, as on the server (`OPT_IN_FEATURES` in `core/auth/features.py`, in its
 * order). An Admin has them, as every tick. Who gets which dashboard is TBC with Levi (L3).
 */
export const OPT_IN_FEATURES: readonly Feature[] = [
  'companies.research',
  'companies.deals',
  'strategy_meeting.join',
  'strategy_meeting.run',
  ...DASHBOARD_FEATURES,
  'finance.approve',
  'finance.card_coding',
  'ops.jobs',
  'calendar.book',
]

function isOptIn(feature: Feature): boolean {
  return OPT_IN_FEATURES.includes(feature)
}

export interface FeatureItem {
  key: Feature
  label: string
}

/** The backend's projects that have ticks. */
export type FeatureApp =
  'lead_finder' | 'companies' | 'strategy_meeting' | 'dashboards' | 'finance' | 'ops' | 'calendar'

export interface FeatureGroup {
  /** A short name for code and tests, like "assistant". */
  id:
    | 'dashboards'
    | 'companies'
    | 'research'
    | 'deals'
    | 'assistant'
    | 'strategy_meeting'
    | 'calendar'
    | 'lead_finder'
    | 'ops'
    | 'finance'
  /** The backend's project the ticks belong to: the Assistant's are still Companies'. */
  app: FeatureApp
  label: string
  /**
   * One quiet line under the group's name on the People tab, for what the project gives with no
   * tick at all, like Finance's "Everyone can send their own claims." Optional.
   */
  note?: string
  features: readonly FeatureItem[]
}

/**
 * The ticks on the People tab, grouped as the menu shows the projects (PLAN-V35 choice 5, TBC at
 * Al-khair's look, A1): Reporting (right after Home, PLAN-V31 choice 24; its ticks keep their
 * `dashboards.*` keys, choice 23), Companies, Research, Deals, the Assistant, the Strategy meeting
 * (right after the Assistant, PLAN-V38 choice 1), Calendar, the Lead Finder, Ops, then Finance.
 * Call logs and Meetings are the Assistant's pages, so their ticks sit under "Assistant", though
 * they keep their names (`companies.*`) and need no change on the server (PLAN-V22 choice 4).
 * Research and Deals are Companies' ticks on the server too. The labels are the server's words
 * (`FEATURE_LABELS` in `core/auth/features.py`). Reporting's "Strategy meeting" is the report
 * (PLAN-V38 Part 7): the People list names it "Strategy meeting in Reporting" (`people-rules.ts`),
 * so it is never taken for the tab.
 */
export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  {
    id: 'dashboards',
    app: 'dashboards',
    label: 'Reporting',
    // One for each module (PLAN-V30 choice 2), in the server's words.
    features: [
      { key: 'dashboards.overview', label: 'Overview' },
      { key: 'dashboards.bd', label: 'BD pipeline' },
      { key: 'dashboards.sales', label: 'Sales pipeline' },
      { key: 'dashboards.claims', label: 'Claims' },
      { key: 'dashboards.card_coding', label: 'Card coding' },
      { key: 'dashboards.ops', label: 'Ops' },
      { key: 'dashboards.strategy', label: 'Strategy meeting' },
    ],
  },
  {
    id: 'companies',
    app: 'companies',
    label: 'Companies',
    features: [
      { key: 'companies.companies', label: 'Companies' },
      { key: 'companies.call_prep', label: 'Call prep' },
    ],
  },
  {
    id: 'research',
    app: 'companies',
    label: 'Research',
    // Research and My accounts (PLAN-V29 Part 4) share this tick.
    features: [{ key: 'companies.research', label: 'Research' }],
  },
  {
    id: 'deals',
    app: 'companies',
    label: 'Deals',
    features: [{ key: 'companies.deals', label: 'Deals' }],
  },
  {
    id: 'assistant',
    app: 'companies',
    label: 'Assistant',
    features: [
      { key: 'companies.call_logs', label: 'Call logs' },
      { key: 'companies.meetings', label: 'Meetings' },
    ],
  },
  {
    // PLAN-V38 choice 2: either tick opens the four pages. Join changes only your own updates and
    // actions; Run also starts the meeting, sends the minutes, keeps the list and changes anyone's.
    id: 'strategy_meeting',
    app: 'strategy_meeting',
    label: 'Strategy meeting',
    features: [
      { key: 'strategy_meeting.join', label: 'See key projects and update your own' },
      { key: 'strategy_meeting.run', label: 'Run the meeting and send the minutes' },
    ],
  },
  {
    id: 'calendar',
    app: 'calendar',
    label: 'Calendar',
    features: [{ key: 'calendar.book', label: 'Book meetings in Outlook' }],
  },
  {
    id: 'lead_finder',
    app: 'lead_finder',
    label: 'Lead Finder',
    features: [
      { key: 'lead_finder.start_run', label: 'Start a run' },
      { key: 'lead_finder.results', label: 'See results' },
      { key: 'lead_finder.rules', label: 'Rules' },
      { key: 'lead_finder.send_to_hubspot', label: 'Send to HubSpot' },
    ],
  },
  {
    id: 'ops',
    app: 'ops',
    label: 'Ops',
    features: [{ key: 'ops.jobs', label: 'See and update jobs' }],
  },
  {
    id: 'finance',
    app: 'finance',
    label: 'Finance',
    // My claims needs no tick (PLAN-V35 choices 4 and 12), so the group says so.
    note: 'Everyone can send their own claims.',
    features: [
      { key: 'finance.approve', label: 'Approve claims and mark them paid' },
      { key: 'finance.card_coding', label: 'Code the card statement' },
    ],
  },
]

export const FEATURE_LABELS: Readonly<Record<Feature, string>> = Object.fromEntries(
  FEATURE_GROUPS.flatMap((group) => group.features.map((item) => [item.key, item.label])),
) as Record<Feature, string>

/**
 * The project of the menu each tick belongs to, as the People tab groups them: Call logs and
 * Meetings are the Assistant's, and Research and Deals go with Companies (PLAN-V39 choice 10).
 */
const PROJECT_OF: Readonly<Record<Feature, DemoProject>> = Object.fromEntries(
  FEATURE_GROUPS.flatMap((group) =>
    group.features.map((item) => [
      item.key,
      group.id === 'research' || group.id === 'deals' ? 'companies' : group.id,
    ]),
  ),
) as Record<Feature, DemoProject>

export const DEFAULT_FEATURES_BY_ROLE: Readonly<Record<Role, readonly Feature[]>> = {
  platform_admin: ALL_FEATURES,
  admin: ALL_FEATURES,
  staff: ALL_FEATURES.filter((feature) => feature !== 'lead_finder.rules' && !isOptIn(feature)),
  viewer: [
    'lead_finder.results',
    'companies.companies',
    'companies.call_logs',
    'companies.meetings',
  ],
}

export function appsToFeatures(apps: readonly string[]): Feature[] {
  return ALL_FEATURES.filter((feature) => !isOptIn(feature) && apps.includes(appOf(feature)))
}

const ROLE_RANK: Readonly<Record<Role, number>> = {
  viewer: 0,
  staff: 1,
  admin: 2,
  platform_admin: 3,
}

export function roleRank(role: string | null | undefined): number {
  return role && role in ROLE_RANK ? ROLE_RANK[role as Role] : -1
}

export function isPlatformAdmin(signIn: SignIn | undefined): boolean {
  if (!signIn || signIn.state === 'signed_out') return false
  if (signIn.state === 'off') return true
  return signIn.user.role === 'platform_admin'
}

export function isAdmin(signIn: SignIn | undefined): boolean {
  if (!signIn || signIn.state === 'signed_out') return false
  if (signIn.state === 'off') return true
  return roleRank(signIn.user.role) >= ROLE_RANK.admin
}

export function isViewer(signIn: SignIn | undefined): boolean {
  return signIn?.state === 'signed_in' && signIn.user.role === 'viewer'
}

export function hasFeature(
  user: Pick<SignedInUser, 'role' | 'features' | 'apps'>,
  feature: Feature,
): boolean {
  if (roleRank(user.role) >= ROLE_RANK.admin) return true
  const features = user.features ?? []
  const apps = user.apps ?? []
  if (features.includes(feature)) return true
  // Fallback only for stripped legacy test fixtures that set `apps` without `features`. An old
  // `apps` list never brings Research or Deals.
  if (features.length === 0 && apps.length > 0 && !isOptIn(feature)) {
    const app = feature.split('.')[0]
    return app !== undefined && apps.includes(app)
  }
  return false
}

/**
 * The projects of the menu the demo site can hide (PLAN-V39 choice 10), by the server's ids and in
 * the menu's order, as the server lists them (`PROJECTS` in `core/demo.py`): the backend project
 * each one's ticks belong to, and the start of each of its pages on the website. Research and
 * Deals go with Companies. The Assistant is a project of its own here, though its ticks are
 * Companies' on the server.
 */
export const DEMO_PROJECTS = [
  { id: 'dashboards', app: 'dashboards', pages: ['/reporting', '/dashboards'] },
  { id: 'companies', app: 'companies', pages: ['/companies', '/research', '/deals'] },
  { id: 'assistant', app: 'companies', pages: ['/assistant'] },
  // A project's own report in Reporting goes with it, by its address too (`REPORT_OF` below).
  {
    id: 'strategy_meeting',
    app: 'strategy_meeting',
    pages: ['/strategy-meeting', '/reporting/strategy', '/dashboards/strategy'],
  },
  { id: 'calendar', app: 'calendar', pages: ['/calendar'] },
  {
    id: 'lead_finder',
    app: 'lead_finder',
    pages: ['/start', '/runs', '/results', '/leads', '/rules', '/test-set'],
  },
  { id: 'ops', app: 'ops', pages: ['/ops', '/reporting/ops', '/dashboards/ops'] },
  {
    id: 'finance',
    app: 'finance',
    pages: [
      '/finance',
      '/reporting/claims',
      '/reporting/card_coding',
      '/dashboards/claims',
      '/dashboards/card_coding',
    ],
  },
] as const

export type DemoProject = (typeof DEMO_PROJECTS)[number]['id']

const NOTHING_HIDDEN: readonly string[] = []

/**
 * The projects the demo site hides now, by id (PLAN-V39 choice 10): what sign-in's
 * `hidden_projects` names. None on live, and none while nobody knows who this is.
 *
 * **A hidden project is gone for every role, the Platform admin too.** This and the three rules
 * under it are the one place the website decides that: `canUse` and `canSeeModule` (below),
 * `canSeePage` and `canOpen` (the menus, Home, Ctrl+K and every link drawn through them), and the
 * frame, which shows the "not here" page for a hidden project's address (`shell/hidden-page.tsx`).
 */
export function hiddenProjects(signIn: SignIn | undefined): readonly string[] {
  if (!signIn || signIn.state === 'signed_out') return NOTHING_HIDDEN
  return signIn.hiddenProjects ?? NOTHING_HIDDEN
}

/** True when the demo site hides this project now, like "assistant". */
export function isHiddenProject(signIn: SignIn | undefined, project: DemoProject): boolean {
  return hiddenProjects(signIn).includes(project)
}

/**
 * A report of Reporting that goes with its own project too, as the server leaves it out of the
 * list (`REPORT_OF` in `apps/dashboards/modules.py`): with Finance hidden, no Claims report.
 */
const REPORT_OF: Partial<Record<Feature, DemoProject>> = {
  'dashboards.claims': 'finance',
  'dashboards.card_coding': 'finance',
  'dashboards.ops': 'ops',
  'dashboards.strategy': 'strategy_meeting',
}

/** True when the demo site hides what this tick opens: its project, or its report's own project. */
export function isHiddenFeature(signIn: SignIn | undefined, feature: Feature): boolean {
  const hidden = hiddenProjects(signIn)
  if (hidden.length === 0) return false
  const report = REPORT_OF[feature]
  return hidden.includes(PROJECT_OF[feature]) || (report !== undefined && hidden.includes(report))
}

/** The path of an address inside the site, without its search or its hash. */
function pathOf(href: string): string {
  return href.split(/[?#]/, 1)[0] ?? ''
}

/**
 * True when an address of the website, like "/deals/12?tab=notes", is a page of a project the demo
 * site hides now. For a page opened by its address, and for a link one page draws into another
 * project (the server does the same for the links it sends: `link_hidden` in `core/demo.py`).
 */
export function isHiddenPath(signIn: SignIn | undefined, href: string | null | undefined): boolean {
  const hidden = hiddenProjects(signIn)
  if (hidden.length === 0 || !href) return false
  const path = pathOf(href)
  return DEMO_PROJECTS.some(
    (project) =>
      hidden.includes(project.id) &&
      project.pages.some((start) => path === start || path.startsWith(`${start}/`)),
  )
}

/**
 * True when the demo site hides the whole backend project `app`, like "companies": every project
 * of the menu it holds is hidden (Companies and the Assistant share one). A backend project with
 * no switch, like the core, is never hidden.
 */
function isHiddenApp(signIn: SignIn | undefined, app: string): boolean {
  const hidden = hiddenProjects(signIn)
  if (hidden.length === 0) return false
  const held = DEMO_PROJECTS.filter((project) => project.app === app)
  return held.length > 0 && held.every((project) => hidden.includes(project.id))
}

export function canUse(signIn: SignIn | undefined, ...features: Feature[]): boolean {
  if (!signIn || signIn.state === 'signed_out') return false
  // What the demo site hides is gone for every role, and with sign-in off too (PLAN-V39).
  const shown = features.filter((feature) => !isHiddenFeature(signIn, feature))
  if (features.length > 0 && shown.length === 0) return false
  if (signIn.state === 'off') return true
  if (features.length === 0) return true
  return shown.some((feature) => hasFeature(signIn.user, feature))
}

export function canWrite(signIn: SignIn | undefined, ...features: Feature[]): boolean {
  if (isViewer(signIn)) return false
  return canUse(signIn, ...features)
}

/** The backend's projects, to read a tick's project from its key (`appOf`). */
const FEATURE_APPS: readonly FeatureApp[] = [
  'lead_finder',
  'companies',
  'strategy_meeting',
  'dashboards',
  'finance',
  'ops',
  'calendar',
]

/**
 * The backend's project a tick belongs to: the part of its key before the dot. Every tick's key
 * starts with one of the projects, so the last word is never reached.
 */
export function appOf(feature: Feature): FeatureApp {
  return FEATURE_APPS.find((app) => feature.startsWith(`${app}.`)) ?? 'companies'
}

/**
 * True when the backend says the project `app` has a page that needs no tick (PLAN-V35 choice 4):
 * sign-in's `open_apps` names it. The list is of the projects this backend runs, so a project that
 * isn't loaded there is never open, whatever the website's own list says. Only for someone signed
 * in: with sign-in off every page shows anyway.
 */
export function isOpenApp(signIn: SignIn | undefined, app: string | undefined): boolean {
  if (signIn?.state !== 'signed_in' || app === undefined) return false
  return signIn.openApps?.includes(app) === true
}

/**
 * True when this person sees the project `app` (the backend's name, like "finance"): they have one
 * of its ticks, or the project has a page that needs no tick (`hasOpenPage`: a page marked
 * `NavItem.open`, like Finance's "My claims", PLAN-V35 choice 4) and the backend names the project
 * as open (`isOpenApp`). Signed out, or while nobody knows who this is, no project shows. Which of
 * its pages show is `canSeePage`'s rule (`shell/visible-pages.ts`). On the demo site a hidden
 * project shows to no one (`hiddenProjects`).
 */
export function canSeeModule(
  signIn: SignIn | undefined,
  app: string | undefined,
  hasOpenPage = false,
): boolean {
  if (!signIn || signIn.state === 'signed_out') return false
  // A project the demo site hides shows to no one, the Platform admin too (PLAN-V39 choice 10).
  if (app !== undefined && isHiddenApp(signIn, app)) return false
  if (signIn.state === 'off' || app === undefined) return true
  if (isAdmin(signIn)) return true
  if (hasOpenPage && isOpenApp(signIn, app)) return true
  return ALL_FEATURES.some(
    (feature) =>
      feature.startsWith(`${app}.`) &&
      !isHiddenFeature(signIn, feature) &&
      hasFeature(signIn.user, feature),
  )
}

export function useIsPlatformAdmin(): boolean {
  return isPlatformAdmin(useMe().data)
}

export function useIsAdmin(): boolean {
  return isAdmin(useMe().data)
}

export function useIsViewer(): boolean {
  return isViewer(useMe().data)
}

export const can = canUse

export function useCan(...features: Feature[]): boolean {
  return canUse(useMe().data, ...features)
}

export function useCanWrite(...features: Feature[]): boolean {
  return canWrite(useMe().data, ...features)
}

/** True when the demo site hides this project (PLAN-V39 choice 10). Always false on live. */
export function useIsHidden(project: DemoProject): boolean {
  return isHiddenProject(useMe().data, project)
}

/**
 * Gives an address back unless it is a page of a project the demo site hides, then null: the link
 * isn't drawn, or its name stays as plain words (PLAN-V39 choice 10). For a link from one project
 * into another. It asks no tick, so on live every address comes back as it is.
 */
export function useShownLink(): (href: string) => string | null {
  const signIn = useMe().data
  return (href) => (isHiddenPath(signIn, href) ? null : href)
}

export function usePlatformAdminName(): string | null {
  const me = useMe().data
  if (!me || me.state !== 'signed_in') return null
  return me.platformAdminName ?? null
}

export function platformAdminAsker(platformAdminName: string | null | undefined): string {
  const trimmed = platformAdminName?.trim()
  return trimmed || 'the Platform admin'
}

export function noAccessWords(page: string, platformAdminName?: string | null): string {
  return `You don't have access to ${page}. Ask ${platformAdminAsker(platformAdminName)} to turn it on.`
}

export function viewerReadOnlyWords(platformAdminName?: string | null): string {
  return `Viewers can look but not change things. Ask ${platformAdminAsker(platformAdminName)} if you need more.`
}
