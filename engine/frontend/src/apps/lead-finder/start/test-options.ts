/**
 * A small `RunOptions` for the Start page tests: "All of Australia" and a city in each of the four
 * groups (PLAN-V16), three triggers, Find new leads alone (PLAN-V27), the three sources with
 * Property Daily switched off, and how many companies (PLAN-V21).
 */
import type { IndustryOption, RunOptions } from '@/api/types'

/**
 * Levi's top industries as the run options list them (PLAN-V29 T2-2), in the rules' order, none
 * ticked at first. `OPTIONS` leaves them out, as an older backend did; a test adds them.
 */
export const INDUSTRIES: IndustryOption[] = [
  {
    id: 'energy_transition',
    label: 'Energy transition',
    roles: ['electrical engineers', 'grid engineers', 'renewables project managers'],
    default: false,
  },
  {
    id: 'defence',
    label: 'Defence',
    roles: ['systems engineers', 'software engineers', 'test engineers'],
    default: false,
  },
  {
    id: 'critical_minerals',
    label: 'Critical minerals',
    roles: ['geologists', 'metallurgists', 'mining engineers'],
    default: false,
  },
  {
    id: 'engineering_services',
    label: 'Engineering and technical services',
    roles: ['civil engineers', 'structural engineers', 'design engineers'],
    default: false,
  },
  {
    id: 'technology',
    label: 'Technology and telecommunications',
    roles: ['software engineers', 'data engineers', 'network engineers'],
    default: false,
  },
]

const AREAS = (city: string, inner: string) => [
  { id: 'cbd' as const, label: 'CBD', suburbs: [`${city} CBD`] },
  { id: 'inner' as const, label: 'Inner suburbs', suburbs: [inner] },
  { id: 'all' as const, label: 'Whole city', suburbs: [] },
]

/** The backend's sentence for a tool that isn't ready. */
export const PROPERTY_DAILY_OFF = 'Property Daily is switched off. An Admin can switch it on.'

export const OPTIONS: RunOptions = {
  cities: [
    {
      name: 'Australia',
      kind: 'pass',
      group: 'national',
      lat: -25.27,
      lng: 133.78,
      areas: [],
    },
    {
      name: 'Melbourne',
      kind: 'pass',
      group: 'priority',
      lat: -37.81,
      lng: 144.96,
      areas: [
        { id: 'cbd', label: 'CBD', suburbs: ['Melbourne CBD', 'Docklands'] },
        { id: 'inner', label: 'Inner suburbs', suburbs: ['Richmond'] },
        { id: 'all', label: 'Whole city', suburbs: [] },
      ],
    },
    {
      name: 'Sydney',
      kind: 'director_review',
      group: 'secondary',
      lat: -33.87,
      lng: 151.21,
      areas: [
        { id: 'cbd', label: 'CBD', suburbs: ['Sydney CBD'] },
        { id: 'inner', label: 'Inner suburbs', suburbs: ['Pyrmont'] },
        { id: 'all', label: 'Whole city', suburbs: [] },
      ],
    },
    {
      name: 'Darwin',
      kind: 'pass',
      group: 'capital',
      lat: -12.46,
      lng: 130.84,
      areas: AREAS('Darwin', 'Parap'),
    },
    {
      name: 'Geelong',
      kind: 'pass',
      group: 'regional',
      lat: -38.15,
      lng: 144.36,
      areas: AREAS('Geelong', 'Newtown'),
    },
  ],
  triggers: [
    { id: 'lease_ending', label: 'Lease ending in 1 to 3 years', group: 'main', default: true },
    { id: 'fast_growth', label: 'Fast growth', group: 'main', default: false },
    { id: 'new_ceo', label: 'New CEO or culture change', group: 'weak', default: false },
  ],
  since_days: { choices: [7, 30, 90, 180], default: 90 },
  modes: [{ mode: 'discovery', title: 'Find new leads', needs_approval: false, approved: true }],
  watchlist_cities: ['Melbourne', 'Adelaide', 'Perth'],
  companies_limit: { min: 1, max: 25 },
  caps: {
    run_cap_usd: '20.00',
    max_companies: 70,
    company_cap_usd: '2.50',
    daily_left_usd: '50.00',
  },
  // PLAN-V21: the presets come cut to the run's company limit (70).
  target_companies: { default: 50, min: 5, max: 70, presets: [25, 50, 70] },
  sources: {
    web: { on: true, ready: true, message: null },
    property_daily: { on: false, ready: false, message: PROPERTY_DAILY_OFF },
    arealytics: { on: true, ready: true, message: null },
  },
  defaults: {
    cities: ['Melbourne'],
    area: {},
    triggers: ['lease_ending'],
    since_days: 90,
    sources: null,
    goal_leads: null,
    caps: { run_cap_usd: null, max_companies: null },
    watchlist: {
      include_unlikely: true,
      include_director: false,
      limit: null,
      focus: 'growth',
      city: null,
      industries: [],
    },
    companies: [],
    recheck: false,
    target_companies: null,
    top_up: false,
    from_assistant: false,
  },
}
