import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Schemas } from '@/api/types'
import {
  ALL_FEATURES,
  DASHBOARD_FEATURES,
  DEFAULT_FEATURES_BY_ROLE,
  FEATURE_GROUPS,
  FEATURE_LABELS,
  OPT_IN_FEATURES,
  appOf,
  appsToFeatures,
  canOpenDashboard,
  canSeeModule,
  canUse,
  canWrite,
  contractFeatures,
  hasFeature,
  type Feature,
  type Role,
} from './can'

const OLD_EIGHT: Feature[] = [
  'lead_finder.start_run',
  'lead_finder.results',
  'lead_finder.rules',
  'lead_finder.send_to_hubspot',
  'companies.companies',
  'companies.call_logs',
  'companies.meetings',
  'companies.call_prep',
]
// PLAN-V30 T3-1: the three dashboards come after, opt-in the same way (core/auth/features.py).
const DASHBOARDS: Feature[] = ['dashboards.overview', 'dashboards.bd', 'dashboards.sales']
// PLAN-V35 T1-1 (choice 2): Finance's two, Ops' one and Calendar's one, then three more of
// Reporting's. All seven are opt-in.
const V35_PROJECTS: Feature[] = [
  'finance.approve',
  'finance.card_coding',
  'ops.jobs',
  'calendar.book',
]
const V35_DASHBOARDS: Feature[] = ['dashboards.claims', 'dashboards.card_coding', 'dashboards.ops']
const V35: Feature[] = [...V35_PROJECTS, ...V35_DASHBOARDS]
// PLAN-V38 T1-1 (choice 2): the Strategy meeting's two, then Reporting's "Strategy meeting". All
// three are opt-in.
const V38_PROJECT: Feature[] = ['strategy_meeting.join', 'strategy_meeting.run']
const V38: Feature[] = [...V38_PROJECT, 'dashboards.strategy']

function person(role: Role, features: Feature[], apps: string[] = []) {
  return { role, features, apps }
}

function signedIn(features: Feature[], role: Role = 'staff') {
  return {
    state: 'signed_in' as const,
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      name: 'Pat Sample',
      position: null,
      email: 'pat@example.test',
      username: 'pat',
      role,
      apps: [],
      features,
    },
  }
}

describe('the ticks (PLAN-V29, PLAN-V30, PLAN-V35 and PLAN-V38 choice 2, as core/auth/features.py)', () => {
  it('are the eight old ones, then Research and Deals, the three dashboards, the seven of PLAN-V35 and the three of PLAN-V38', () => {
    expect(ALL_FEATURES).toEqual([
      ...OLD_EIGHT,
      'companies.research',
      'companies.deals',
      ...DASHBOARDS,
      ...V35,
      ...V38,
    ])
    expect(ALL_FEATURES).toHaveLength(23)
    expect(new Set(ALL_FEATURES).size).toBe(23)
    // In the server's order (`OPT_IN_FEATURES` in features.py).
    expect(OPT_IN_FEATURES).toEqual([
      'companies.research',
      'companies.deals',
      ...V38_PROJECT,
      ...DASHBOARDS,
      ...V35_DASHBOARDS,
      'dashboards.strategy',
      ...V35_PROJECTS,
    ])
    expect(DASHBOARD_FEATURES).toEqual([...DASHBOARDS, ...V35_DASHBOARDS, 'dashboards.strategy'])
    expect(FEATURE_LABELS['companies.research']).toBe('Research')
    expect(FEATURE_LABELS['companies.deals']).toBe('Deals')
    // The server's words for the three (FEATURE_LABELS in features.py).
    expect(DASHBOARDS.map((feature) => FEATURE_LABELS[feature])).toEqual([
      'Overview',
      'BD pipeline',
      'Sales pipeline',
    ])
  })

  it("name PLAN-V35's seven in the plan's words (choice 2)", () => {
    expect(V35.map((feature) => FEATURE_LABELS[feature])).toEqual([
      'Approve claims and mark them paid',
      'Code the card statement',
      'See and update jobs',
      'Book meetings in Outlook',
      // Reporting's three are named as their reports, like Overview and BD pipeline.
      'Claims',
      'Card coding',
      'Ops',
    ])
  })

  it("name PLAN-V38's three in the plan's words (choice 2)", () => {
    expect(V38.map((feature) => FEATURE_LABELS[feature])).toEqual([
      'See key projects and update your own',
      'Run the meeting and send the minutes',
      // Reporting's is named as its report, like Claims and Ops.
      'Strategy meeting',
    ])
  })

  it('are the same list as the server sends (the API contract)', () => {
    // The ticks a person can be given, as the contract lists them (the People tab's add and edit):
    // a tick the server adds or drops fails the type check. The contract lists all 23 since
    // PLAN-V38's backend half, so the check is exact.
    type ServerFeature = NonNullable<Schemas['PersonIn']['features']>[number]
    type PatchFeature = NonNullable<Schemas['PersonPatch']['features']>[number]
    expectTypeOf<Feature>().toEqualTypeOf<PatchFeature>()
    expectTypeOf<Feature>().toEqualTypeOf<ServerFeature>()
    // What the People tab sends is every tick it was given, in the same order.
    expect(contractFeatures(ALL_FEATURES)).toEqual([...ALL_FEATURES])
    expect(contractFeatures(['finance.approve', 'calendar.book'])).toEqual([
      'finance.approve',
      'calendar.book',
    ])
    expect(contractFeatures([])).toEqual([])
  })

  it('never start Staff or a Viewer with Research, Deals or a dashboard, and an Admin has them all', () => {
    expect(DEFAULT_FEATURES_BY_ROLE.staff).toEqual(
      OLD_EIGHT.filter((feature) => feature !== 'lead_finder.rules'),
    )
    expect(DEFAULT_FEATURES_BY_ROLE.viewer).not.toContain('companies.research')
    for (const feature of DASHBOARDS) {
      expect(DEFAULT_FEATURES_BY_ROLE.viewer).not.toContain(feature)
      expect(DEFAULT_FEATURES_BY_ROLE.admin).toContain(feature)
      expect(hasFeature(person('admin', []), feature)).toBe(true)
    }
    expect(DEFAULT_FEATURES_BY_ROLE.admin).toContain('companies.deals')
    expect(hasFeature(person('admin', []), 'companies.research')).toBe(true)
  })

  it("give an Admin all 23, and start Staff and a Viewer with none of PLAN-V35's seven or PLAN-V38's three", () => {
    for (const role of ['admin', 'platform_admin'] as const) {
      expect(DEFAULT_FEATURES_BY_ROLE[role]).toEqual([...ALL_FEATURES])
      expect(ALL_FEATURES.filter((feature) => hasFeature(person(role, []), feature))).toHaveLength(
        23,
      )
    }
    for (const feature of [...V35, ...V38]) {
      expect(OPT_IN_FEATURES, feature).toContain(feature)
      expect(DEFAULT_FEATURES_BY_ROLE.staff, feature).not.toContain(feature)
      expect(DEFAULT_FEATURES_BY_ROLE.viewer, feature).not.toContain(feature)
      // A Staff person with the role's starting ticks has none of them.
      expect(hasFeature(person('staff', [...DEFAULT_FEATURES_BY_ROLE.staff]), feature)).toBe(false)
    }
    // The starting ticks are what they were (choice 2: no data migration).
    expect(DEFAULT_FEATURES_BY_ROLE.staff).toHaveLength(7)
    expect(DEFAULT_FEATURES_BY_ROLE.viewer).toEqual([
      'lead_finder.results',
      'companies.companies',
      'companies.call_logs',
      'companies.meetings',
    ])
  })

  it("keep each of PLAN-V35's seven and PLAN-V38's three to the person it was ticked for, one at a time", () => {
    const opted = [...V35, ...V38]
    for (const feature of opted) {
      const ticked = person('staff', [feature])
      expect(hasFeature(ticked, feature), feature).toBe(true)
      for (const other of opted.filter((item) => item !== feature)) {
        expect(hasFeature(ticked, other), `${feature} gives ${other}`).toBe(false)
      }
    }
  })

  it('never come from an old apps list, for the new projects either', () => {
    expect(
      appsToFeatures(['finance', 'ops', 'calendar', 'dashboards', 'strategy_meeting']),
    ).toEqual([])
    const legacy = person(
      'staff',
      [],
      ['finance', 'ops', 'calendar', 'dashboards', 'strategy_meeting'],
    )
    for (const feature of [...V35, ...V38]) {
      expect(hasFeature(legacy, feature), feature).toBe(false)
    }
  })

  it('let a Viewer with a new tick look, and never change', () => {
    for (const feature of [...V35, ...V38]) {
      const viewer = signedIn([feature], 'viewer')
      expect(canUse(viewer, feature), feature).toBe(true)
      expect(canWrite(viewer, feature), feature).toBe(false)
      expect(canWrite(signedIn([feature], 'staff'), feature), feature).toBe(true)
      // Without the tick, neither.
      expect(canUse(signedIn([], 'viewer'), feature), feature).toBe(false)
    }
  })

  it("read each tick's project from its key", () => {
    expect(ALL_FEATURES.map((feature) => [feature, appOf(feature)])).toEqual([
      ['lead_finder.start_run', 'lead_finder'],
      ['lead_finder.results', 'lead_finder'],
      ['lead_finder.rules', 'lead_finder'],
      ['lead_finder.send_to_hubspot', 'lead_finder'],
      ['companies.companies', 'companies'],
      ['companies.call_logs', 'companies'],
      ['companies.meetings', 'companies'],
      ['companies.call_prep', 'companies'],
      ['companies.research', 'companies'],
      ['companies.deals', 'companies'],
      ['dashboards.overview', 'dashboards'],
      ['dashboards.bd', 'dashboards'],
      ['dashboards.sales', 'dashboards'],
      ['finance.approve', 'finance'],
      ['finance.card_coding', 'finance'],
      ['ops.jobs', 'ops'],
      ['calendar.book', 'calendar'],
      ['dashboards.claims', 'dashboards'],
      ['dashboards.card_coding', 'dashboards'],
      ['dashboards.ops', 'dashboards'],
      ['strategy_meeting.join', 'strategy_meeting'],
      ['strategy_meeting.run', 'strategy_meeting'],
      ['dashboards.strategy', 'dashboards'],
    ])
  })

  it('show the Strategy meeting to someone with either of its ticks, and to no one else (PLAN-V38 T1-1)', () => {
    for (const feature of V38_PROJECT) {
      expect(canSeeModule(signedIn([feature]), 'strategy_meeting'), feature).toBe(true)
      // A Viewer with the tick may look (choice 2).
      expect(canSeeModule(signedIn([feature], 'viewer'), 'strategy_meeting'), feature).toBe(true)
    }
    // The report's tick is Reporting's, not the tab's, and the tab's opens no report.
    expect(canSeeModule(signedIn(['dashboards.strategy']), 'strategy_meeting')).toBe(false)
    expect(canSeeModule(signedIn(['dashboards.strategy']), 'dashboards')).toBe(true)
    expect(canOpenDashboard(signedIn(['dashboards.strategy']), 'strategy')).toBe(true)
    expect(canOpenDashboard(signedIn(['strategy_meeting.run']), 'strategy')).toBe(false)
    // Staff with the starting ticks, an old apps list and a person with other ticks see none of it.
    expect(canSeeModule(signedIn([...DEFAULT_FEATURES_BY_ROLE.staff]), 'strategy_meeting')).toBe(
      false,
    )
    expect(canSeeModule(signedIn([], 'admin'), 'strategy_meeting')).toBe(true)
    expect(canSeeModule({ state: 'off' }, 'strategy_meeting')).toBe(true)
    // Run alone opens the pages, as Join does (choice 2): either tick is enough.
    expect(canUse(signedIn(['strategy_meeting.run']), ...V38_PROJECT)).toBe(true)
    expect(canWrite(signedIn(['strategy_meeting.run'], 'viewer'), ...V38_PROJECT)).toBe(false)
  })

  it('show Finance, Ops and Calendar to someone with one of their ticks, and to no one else', () => {
    const none = signedIn(['companies.companies', 'dashboards.claims'])
    for (const app of ['finance', 'ops', 'calendar']) {
      expect(canSeeModule(none, app), app).toBe(false)
      expect(canSeeModule(signedIn([], 'admin'), app), app).toBe(true)
      expect(canSeeModule({ state: 'off' }, app), app).toBe(true)
      expect(canSeeModule({ state: 'signed_out', reason: null, detail: null }, app), app).toBe(
        false,
      )
      expect(canSeeModule(undefined, app), app).toBe(false)
    }
    expect(canSeeModule(signedIn(['finance.card_coding']), 'finance')).toBe(true)
    expect(canSeeModule(signedIn(['finance.card_coding']), 'ops')).toBe(false)
    expect(canSeeModule(signedIn(['ops.jobs']), 'ops')).toBe(true)
    expect(canSeeModule(signedIn(['calendar.book'], 'viewer'), 'calendar')).toBe(true)
    // Reporting's Ops tick is Reporting's, not the Ops project's.
    expect(canSeeModule(signedIn(['dashboards.ops']), 'ops')).toBe(false)
    expect(canSeeModule(signedIn(['dashboards.ops']), 'dashboards')).toBe(true)
  })

  it('open a report only with its own tick: one rule for the old and the new', () => {
    const claims = signedIn(['dashboards.claims'])
    expect(canOpenDashboard(claims, 'claims')).toBe(true)
    expect(canOpenDashboard(claims, 'card_coding')).toBe(false)
    expect(canOpenDashboard(claims, 'ops')).toBe(false)
    expect(canOpenDashboard(claims, 'overview')).toBe(false)
    expect(canOpenDashboard(signedIn(['dashboards.card_coding']), 'card_coding')).toBe(true)
    expect(canOpenDashboard(signedIn(['dashboards.ops']), 'ops')).toBe(true)
    // The Ops project's tick isn't Reporting's.
    expect(canOpenDashboard(signedIn(['ops.jobs']), 'ops')).toBe(false)
    // A key with no tick opens to no one.
    expect(canOpenDashboard(signedIn([], 'admin'), 'finance')).toBe(false)
    expect(canOpenDashboard(signedIn([], 'admin'), 'ops')).toBe(true)
  })

  it('come from a Platform admin’s tick only: an old apps list never brings them', () => {
    expect(appsToFeatures(['lead_finder', 'companies', 'dashboards'])).toEqual(OLD_EIGHT)
    const legacy = person('staff', [], ['companies', 'dashboards'])
    expect(hasFeature(legacy, 'companies.call_prep')).toBe(true)
    expect(hasFeature(legacy, 'companies.research')).toBe(false)
    expect(hasFeature(legacy, 'dashboards.bd')).toBe(false)
    const ticked = person('staff', ['companies.companies', 'companies.research'])
    expect(hasFeature(ticked, 'companies.research')).toBe(true)
    expect(hasFeature(ticked, 'companies.deals')).toBe(false)
  })

  it('give Reporting to anyone with one of its three ticks, and to no one else', () => {
    expect(DASHBOARDS.map(appOf)).toEqual(['dashboards', 'dashboards', 'dashboards'])
    expect(canSeeModule(signedIn(['companies.companies']), 'dashboards')).toBe(false)
    expect(canSeeModule(signedIn(['dashboards.sales']), 'dashboards')).toBe(true)
    expect(canSeeModule({ state: 'off' }, 'dashboards')).toBe(true)
  })

  it("group Reporting's ticks first on the People tab, as the menu shows them", () => {
    // The menu's order (PLAN-V35 choice 5): the Strategy meeting (PLAN-V38 choice 1), then
    // Calendar, after the Assistant, and Ops and Finance after the Lead Finder.
    expect(FEATURE_GROUPS.map((group) => group.label)).toEqual([
      'Reporting',
      'Companies',
      'Research',
      'Deals',
      'Assistant',
      'Strategy meeting',
      'Calendar',
      'Lead Finder',
      'Ops',
      'Finance',
    ])
    expect(FEATURE_GROUPS.map((group) => [group.id, group.app])).toEqual([
      ['dashboards', 'dashboards'],
      ['companies', 'companies'],
      ['research', 'companies'],
      ['deals', 'companies'],
      ['assistant', 'companies'],
      ['strategy_meeting', 'strategy_meeting'],
      ['calendar', 'calendar'],
      ['lead_finder', 'lead_finder'],
      ['ops', 'ops'],
      ['finance', 'finance'],
    ])
    const dashboards = FEATURE_GROUPS[0]
    expect(dashboards?.app).toBe('dashboards')
    expect(dashboards?.features.map((item) => item.key)).toEqual([
      ...DASHBOARDS,
      ...V35_DASHBOARDS,
      'dashboards.strategy',
    ])
    const ticksOf = (id: string) =>
      FEATURE_GROUPS.find((group) => group.id === id)?.features.map((item) => item.key)
    expect(ticksOf('finance')).toEqual(['finance.approve', 'finance.card_coding'])
    expect(ticksOf('ops')).toEqual(['ops.jobs'])
    expect(ticksOf('calendar')).toEqual(['calendar.book'])
    expect(ticksOf('strategy_meeting')).toEqual(V38_PROJECT)
    // Every tick sits in a group of its own project (the Assistant's, Research's and Deals' are
    // Companies' on the server).
    for (const group of FEATURE_GROUPS) {
      expect(
        group.features.map((item) => appOf(item.key)),
        group.label,
      ).toEqual(group.features.map(() => group.app))
    }
    // Only Finance has a line of its own: My claims needs no tick (choices 4 and 12).
    expect(
      FEATURE_GROUPS.filter((group) => group.note).map((group) => [group.id, group.note]),
    ).toEqual([['finance', 'Everyone can send their own claims.']])
    // Every tick is in exactly one group.
    expect(
      FEATURE_GROUPS.flatMap((group) => group.features.map((item) => item.key)).sort(),
    ).toEqual([...ALL_FEATURES].sort())
  })
})
