/**
 * The one rule for what the demo site hides (PLAN-V39 choices 10 and 11): a project named in
 * sign-in's `hidden_projects` is gone for every role, the Platform admin too, and with sign-in
 * off. With nothing hidden, as on live, every answer is as it always was.
 */
import { describe, expect, it } from 'vitest'
import type { SignIn, SignedInUser } from '@/api/hooks/auth'
import { MODULES } from '@/modules'
import {
  ALL_FEATURES,
  canSeeModule,
  canUse,
  canWrite,
  DEMO_PROJECTS,
  FEATURE_GROUPS,
  hiddenProjects,
  isHiddenFeature,
  isHiddenPath,
  isHiddenProject,
  type DemoProject,
  type Feature,
} from './can'

const BASE = { id: 'u-1', email: 'sample@example.test', username: 'sample', name: 'Sample Person' }

function person(
  role: SignedInUser['role'],
  hidden: readonly string[] = [],
  features: readonly Feature[] = ALL_FEATURES,
): SignIn {
  return {
    state: 'signed_in',
    user: { ...BASE, position: null, role, apps: [], features: [...features] },
    ...(hidden.length > 0 ? { hiddenProjects: hidden } : {}),
  }
}

const ROLES = ['platform_admin', 'admin', 'staff'] as const
const IDS = DEMO_PROJECTS.map((project) => project.id)

/** Each project's own ticks, as the People tab groups them. */
const TICKS: Record<DemoProject, readonly Feature[]> = {
  dashboards: ['dashboards.overview', 'dashboards.bd', 'dashboards.sales'],
  companies: [
    'companies.companies',
    'companies.call_prep',
    'companies.research',
    'companies.deals',
  ],
  assistant: ['companies.call_logs', 'companies.meetings'],
  strategy_meeting: ['strategy_meeting.join', 'strategy_meeting.run'],
  calendar: ['calendar.book'],
  lead_finder: [
    'lead_finder.start_run',
    'lead_finder.results',
    'lead_finder.rules',
    'lead_finder.send_to_hubspot',
  ],
  ops: ['ops.jobs'],
  finance: ['finance.approve', 'finance.card_coding'],
}

describe('the projects the demo site can hide', () => {
  it('are the menu’s projects, in the menu’s order, as the server names them', () => {
    expect(IDS).toEqual([
      'dashboards',
      'companies',
      'assistant',
      'strategy_meeting',
      'calendar',
      'lead_finder',
      'ops',
      'finance',
    ])
  })

  it('hold every page the menu lists, each under its own project', () => {
    const projectOf: Record<string, DemoProject> = {
      dashboards: 'dashboards',
      companies: 'companies',
      research: 'companies',
      deals: 'companies',
      assistant: 'assistant',
      'strategy-meeting': 'strategy_meeting',
      calendar: 'calendar',
      'lead-finder': 'lead_finder',
      ops: 'ops',
      finance: 'finance',
    }
    expect(MODULES.map((app) => app.id).sort()).toEqual(Object.keys(projectOf).sort())
    for (const app of MODULES) {
      const project = projectOf[app.id]
      if (project === undefined) throw new Error(`no project for ${app.id}`)
      const me = person('platform_admin', [project])
      const others = person(
        'platform_admin',
        IDS.filter((id) => id !== project),
      )
      for (const page of app.pages) {
        expect(isHiddenPath(me, page.to), `${page.to} goes with ${project}`).toBe(true)
        expect(isHiddenPath(others, page.to), `${page.to} goes with ${project} alone`).toBe(false)
      }
    }
  })

  it('place every tick in a project', () => {
    const placed = Object.values(TICKS).flat()
    const reports: Feature[] = [
      'dashboards.claims',
      'dashboards.card_coding',
      'dashboards.ops',
      'dashboards.strategy',
    ]
    expect([...placed, ...reports].sort()).toEqual([...ALL_FEATURES].sort())
    expect(FEATURE_GROUPS.flatMap((group) => group.features)).toHaveLength(ALL_FEATURES.length)
  })
})

describe('with nothing hidden, as on live', () => {
  it('names no project, for anyone', () => {
    const everyone: (SignIn | undefined)[] = [
      undefined,
      { state: 'off' },
      { state: 'signed_out', reason: null, detail: null },
      person('platform_admin'),
      person('staff'),
    ]
    for (const signIn of everyone) {
      expect(hiddenProjects(signIn)).toEqual([])
      for (const id of IDS) expect(isHiddenProject(signIn, id)).toBe(false)
      for (const feature of ALL_FEATURES) expect(isHiddenFeature(signIn, feature)).toBe(false)
      expect(isHiddenPath(signIn, '/ops/jobs')).toBe(false)
    }
  })

  it('answers every tick and every project as before', () => {
    const admin = person('platform_admin')
    const viewer = person('viewer', [], ['companies.companies'])
    for (const feature of ALL_FEATURES) {
      expect(canUse(admin, feature)).toBe(true)
      expect(canUse({ state: 'off' }, feature)).toBe(true)
      expect(canUse(viewer, feature)).toBe(feature === 'companies.companies')
    }
    for (const app of ['lead_finder', 'companies', 'dashboards', 'finance', 'ops', 'calendar']) {
      expect(canSeeModule(admin, app)).toBe(true)
      expect(canSeeModule({ state: 'off' }, app)).toBe(true)
    }
    expect(canSeeModule(viewer, 'companies')).toBe(true)
    expect(canSeeModule(viewer, 'ops')).toBe(false)
  })

  it('ignores a list from someone signed out', () => {
    expect(hiddenProjects({ state: 'signed_out', reason: null, detail: null })).toEqual([])
  })
})

describe.each(IDS)('with %s hidden', (id) => {
  it.each(ROLES)('its ticks open nothing for a %s with every tick', (role) => {
    const me = person(role, [id])
    for (const tick of TICKS[id]) {
      expect(isHiddenFeature(me, tick)).toBe(true)
      expect(canUse(me, tick), tick).toBe(false)
      expect(canWrite(me, tick), tick).toBe(false)
    }
    expect(canUse(me, ...TICKS[id])).toBe(false)
    expect(isHiddenProject(me, id)).toBe(true)
  })

  it('its ticks open nothing with sign-in off either', () => {
    const me: SignIn = { state: 'off', hiddenProjects: [id] }
    for (const tick of TICKS[id]) expect(canUse(me, tick)).toBe(false)
  })

  it('every other project’s ticks stay as they were', () => {
    const me = person('platform_admin', [id])
    for (const other of IDS.filter((one) => one !== id)) {
      for (const tick of TICKS[other]) expect(canUse(me, tick), tick).toBe(true)
    }
    // A tick of another project among a hidden one's still opens the action.
    const elsewhere = IDS.find((one) => one !== id) ?? id
    expect(canUse(me, ...TICKS[id], ...TICKS[elsewhere])).toBe(true)
    // Something that needs no tick is not the project's to hide.
    expect(canUse(me)).toBe(true)
  })

  it('its pages are hidden by their address, with a search or a page inside', () => {
    const me = person('platform_admin', [id])
    const pages = DEMO_PROJECTS.find((project) => project.id === id)?.pages ?? []
    expect(pages.length).toBeGreaterThan(0)
    for (const start of pages) {
      expect(isHiddenPath(me, start)).toBe(true)
      expect(isHiddenPath(me, `${start}/sample-1`)).toBe(true)
      expect(isHiddenPath(me, `${start}?tab=one#top`)).toBe(true)
      expect(isHiddenPath(me, `${start}-other`)).toBe(false) // another page that starts alike
    }
    expect(isHiddenPath(me, '/')).toBe(false)
    expect(isHiddenPath(me, '/admin/settings')).toBe(false)
    expect(isHiddenPath(me, null)).toBe(false)
  })
})

describe('what goes with what', () => {
  it('hides Research and Deals with Companies, and leaves the Assistant', () => {
    const me = person('platform_admin', ['companies'])
    expect(canUse(me, 'companies.research')).toBe(false)
    expect(canUse(me, 'companies.deals')).toBe(false)
    expect(canUse(me, 'companies.call_logs')).toBe(true)
    expect(canUse(me, 'companies.meetings')).toBe(true)
    expect(isHiddenPath(me, '/research')).toBe(true)
    expect(isHiddenPath(me, '/deals/12')).toBe(true)
    expect(isHiddenPath(me, '/assistant/call-logs')).toBe(false)
    // Companies and the Assistant share one backend project: it still shows while one of them does.
    expect(canSeeModule(me, 'companies')).toBe(true)
  })

  it('hides Call logs and Meetings with the Assistant, and leaves Companies', () => {
    const me = person('platform_admin', ['assistant'])
    expect(canUse(me, 'companies.call_logs')).toBe(false)
    expect(canUse(me, 'companies.meetings')).toBe(false)
    expect(canUse(me, 'companies.companies')).toBe(true)
    expect(canUse(me, 'companies.call_prep')).toBe(true)
    expect(canSeeModule(me, 'companies')).toBe(true)
  })

  it('hides the shared backend project only when both are hidden', () => {
    expect(canSeeModule(person('platform_admin', ['companies', 'assistant']), 'companies')).toBe(
      false,
    )
    expect(canSeeModule({ state: 'off', hiddenProjects: ['ops'] }, 'ops')).toBe(false)
    expect(canSeeModule({ state: 'off', hiddenProjects: ['ops'] }, 'finance')).toBe(true)
    // A backend project with no switch, like the core, is never hidden.
    expect(canSeeModule(person('platform_admin', IDS), undefined)).toBe(true)
  })

  it('takes a report out of Reporting with its own project, as the server does', () => {
    const noFinance = person('platform_admin', ['finance'])
    expect(canUse(noFinance, 'dashboards.claims')).toBe(false)
    expect(canUse(noFinance, 'dashboards.card_coding')).toBe(false)
    expect(canUse(noFinance, 'dashboards.overview')).toBe(true)
    expect(canUse(noFinance, 'dashboards.ops')).toBe(true)
    expect(canUse(person('platform_admin', ['ops']), 'dashboards.ops')).toBe(false)
    expect(canUse(person('platform_admin', ['strategy_meeting']), 'dashboards.strategy')).toBe(
      false,
    )
    // And every report goes with Reporting itself.
    const noReporting = person('platform_admin', ['dashboards'])
    for (const tick of ['dashboards.claims', 'dashboards.ops', 'dashboards.strategy'] as const) {
      expect(canUse(noReporting, tick)).toBe(false)
    }
    expect(canUse(noReporting, 'finance.approve')).toBe(true)
  })

  it('leaves someone with one tick of a hidden project with nothing of it', () => {
    const me = person('staff', ['assistant'], ['companies.call_logs'])
    expect(canUse(me, 'companies.call_logs')).toBe(false)
    expect(canSeeModule(me, 'companies')).toBe(false)
  })
})
