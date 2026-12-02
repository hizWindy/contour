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
  canSeeModule,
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

function person(role: Role, features: Feature[], apps: string[] = []) {
  return { role, features, apps }
}

describe('the ticks (PLAN-V29 choice 2, PLAN-V30 choice 2, as core/auth/features.py)', () => {
  it('are the eight old ones, then Research and Deals, then the three dashboards', () => {
    expect(ALL_FEATURES).toEqual([
      ...OLD_EIGHT,
      'companies.research',
      'companies.deals',
      ...DASHBOARDS,
    ])
    expect(OPT_IN_FEATURES).toEqual(['companies.research', 'companies.deals', ...DASHBOARDS])
    expect(DASHBOARD_FEATURES).toEqual(DASHBOARDS)
    expect(FEATURE_LABELS['companies.research']).toBe('Research')
    expect(FEATURE_LABELS['companies.deals']).toBe('Deals')
    // The server's words for the three (FEATURE_LABELS in features.py).
    expect(DASHBOARDS.map((feature) => FEATURE_LABELS[feature])).toEqual([
      'Overview',
      'BD pipeline',
      'Sales pipeline',
    ])
  })

  it('are the same list as the server sends (the API contract)', () => {
    // The ticks a person can be given, as the contract lists them (the People tab's add and edit):
    // a tick the server adds or drops fails the type check.
    type ServerFeature = NonNullable<Schemas['PersonIn']['features']>[number]
    expectTypeOf<NonNullable<Schemas['PersonPatch']['features']>[number]>().toEqualTypeOf<Feature>()
    expectTypeOf<Feature>().toEqualTypeOf<ServerFeature>()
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

  it('give the Dashboards project to anyone with one of its three ticks, and to no one else', () => {
    expect(DASHBOARDS.map(appOf)).toEqual(['dashboards', 'dashboards', 'dashboards'])
    const signedIn = (features: Feature[]) => ({
      state: 'signed_in' as const,
      user: {
        id: '11111111-2222-3333-4444-555555555555',
        name: 'Pat Sample',
        position: null,
        email: 'pat@example.test',
        username: 'pat',
        role: 'staff' as const,
        apps: [],
        features,
      },
    })
    expect(canSeeModule(signedIn(['companies.companies']), 'dashboards')).toBe(false)
    expect(canSeeModule(signedIn(['dashboards.sales']), 'dashboards')).toBe(true)
    expect(canSeeModule({ state: 'off' }, 'dashboards')).toBe(true)
  })

  it('group the dashboards first on the People tab, as the menu shows them', () => {
    expect(FEATURE_GROUPS.map((group) => group.label)).toEqual([
      'Dashboards',
      'Companies',
      'Research',
      'Deals',
      'Assistant',
      'Lead Finder',
    ])
    const dashboards = FEATURE_GROUPS[0]
    expect(dashboards?.app).toBe('dashboards')
    expect(dashboards?.features.map((item) => item.key)).toEqual(DASHBOARDS)
    // Every tick is in exactly one group.
    expect(
      FEATURE_GROUPS.flatMap((group) => group.features.map((item) => item.key)).sort(),
    ).toEqual([...ALL_FEATURES].sort())
  })
})
