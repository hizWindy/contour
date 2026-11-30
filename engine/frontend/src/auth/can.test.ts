import { describe, expect, it } from 'vitest'
import {
  ALL_FEATURES,
  DEFAULT_FEATURES_BY_ROLE,
  FEATURE_LABELS,
  OPT_IN_FEATURES,
  appsToFeatures,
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

function person(role: Role, features: Feature[], apps: string[] = []) {
  return { role, features, apps }
}

describe('the ticks (PLAN-V29 choice 2, as core/auth/features.py)', () => {
  it('are the eight old ones, then Research and Deals', () => {
    expect(ALL_FEATURES).toEqual([...OLD_EIGHT, 'companies.research', 'companies.deals'])
    expect(OPT_IN_FEATURES).toEqual(['companies.research', 'companies.deals'])
    expect(FEATURE_LABELS['companies.research']).toBe('Research')
    expect(FEATURE_LABELS['companies.deals']).toBe('Deals')
  })

  it('never start Staff or a Viewer with Research or Deals, and an Admin has both', () => {
    expect(DEFAULT_FEATURES_BY_ROLE.staff).toEqual(
      OLD_EIGHT.filter((feature) => feature !== 'lead_finder.rules'),
    )
    expect(DEFAULT_FEATURES_BY_ROLE.viewer).not.toContain('companies.research')
    expect(DEFAULT_FEATURES_BY_ROLE.admin).toContain('companies.deals')
    expect(hasFeature(person('admin', []), 'companies.research')).toBe(true)
  })

  it('come from a Platform admin’s tick only: an old apps list never brings them', () => {
    expect(appsToFeatures(['lead_finder', 'companies'])).toEqual(OLD_EIGHT)
    const legacy = person('staff', [], ['companies'])
    expect(hasFeature(legacy, 'companies.call_prep')).toBe(true)
    expect(hasFeature(legacy, 'companies.research')).toBe(false)
    const ticked = person('staff', ['companies.companies', 'companies.research'])
    expect(hasFeature(ticked, 'companies.research')).toBe(true)
    expect(hasFeature(ticked, 'companies.deals')).toBe(false)
  })
})
