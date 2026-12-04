/**
 * What the signed-in person is allowed to see and do on the website (PLAN-V19 Part 2 & 3).
 *
 * The backend always enforces every tick and role: this only keeps the website from offering
 * buttons, tabs and pages that would answer 403.
 */
import { useMe, type SignIn, type SignedInUser } from '@/api/hooks/auth'

export type Role = SignedInUser['role']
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
] as const

export type Feature = (typeof ALL_FEATURES)[number]

/**
 * The dashboards' ticks (PLAN-V30 choice 2): one for each module, in the server's order. Any of
 * them shows the Reporting tab; each opens its own module. Claims, Card coding and Ops get theirs
 * with their modules. The keys stay `dashboards.*` (PLAN-V31 choice 23): people never see them.
 */
export const DASHBOARD_FEATURES = [
  'dashboards.overview',
  'dashboards.bd',
  'dashboards.sales',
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
 * Research (with My accounts), Deals (PLAN-V29 choice 2) and the three dashboards (PLAN-V30
 * choice 2): a Platform admin ticks them one person at a time. No role starts with them and an old
 * `apps` list never brings them, as on the server (`OPT_IN_FEATURES` in `core/auth/features.py`).
 * An Admin has them, as every tick. Who gets which dashboard is TBC with Levi (L3).
 */
export const OPT_IN_FEATURES: readonly Feature[] = [
  'companies.research',
  'companies.deals',
  ...DASHBOARD_FEATURES,
]

function isOptIn(feature: Feature): boolean {
  return OPT_IN_FEATURES.includes(feature)
}

export interface FeatureItem {
  key: Feature
  label: string
}

/** The backend's projects that have ticks. */
export type FeatureApp = 'lead_finder' | 'companies' | 'dashboards'

export interface FeatureGroup {
  /** A short name for code and tests, like "assistant". */
  id: 'dashboards' | 'companies' | 'research' | 'deals' | 'assistant' | 'lead_finder'
  /** The backend's project the ticks belong to: the Assistant's are still Companies'. */
  app: FeatureApp
  label: string
  features: readonly FeatureItem[]
}

/**
 * The ticks on the People tab, grouped as the menu shows the projects: Reporting (right after Home,
 * PLAN-V31 choice 24; its ticks keep their `dashboards.*` keys, choice 23), Companies, Research,
 * Deals, the Assistant, then the Lead Finder (PLAN-V29's menu, TBC with Levi). Call logs and
 * Meetings are the Assistant's pages, so their ticks sit under "Assistant", though they keep their
 * names (`companies.*`) and need no change on the server (PLAN-V22 choice 4). Research and Deals
 * are Companies' ticks on the server too.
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
]

export const FEATURE_LABELS: Readonly<Record<Feature, string>> = Object.fromEntries(
  FEATURE_GROUPS.flatMap((group) => group.features.map((item) => [item.key, item.label])),
) as Record<Feature, string>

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

export function canUse(signIn: SignIn | undefined, ...features: Feature[]): boolean {
  if (!signIn || signIn.state === 'signed_out') return false
  if (signIn.state === 'off') return true
  if (features.length === 0) return true
  return features.some((feature) => hasFeature(signIn.user, feature))
}

export function canWrite(signIn: SignIn | undefined, ...features: Feature[]): boolean {
  if (isViewer(signIn)) return false
  return canUse(signIn, ...features)
}

export function appOf(feature: Feature): FeatureApp {
  if (feature.startsWith('lead_finder.')) return 'lead_finder'
  return feature.startsWith('dashboards.') ? 'dashboards' : 'companies'
}

export function canSeeModule(signIn: SignIn | undefined, app: string | undefined): boolean {
  if (!signIn || signIn.state === 'signed_out') return false
  if (signIn.state === 'off' || app === undefined) return true
  if (isAdmin(signIn)) return true
  return ALL_FEATURES.some(
    (feature) => feature.startsWith(`${app}.`) && hasFeature(signIn.user, feature),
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
