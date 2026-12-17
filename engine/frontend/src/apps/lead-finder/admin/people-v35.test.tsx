/**
 * Admin, People with PLAN-V35's ticks (T1-2), against the generated contract and a fake server, at
 * a laptop's width (1440 px) and a phone's (390 px): the new groups (Calendar, Ops and Finance) in
 * the menu's order in Add a person and Edit person, Finance's line, the Access column, and what a
 * Viewer and an Admin show. Made-up names only.
 *
 * "A Viewer's read-only view": the People tab is the Platform admin's alone, so a Viewer never
 * sees it. What is checked here is a Viewer's account in it (its new ticks can be given, and the
 * list names them), and the read-only groups an Admin's account shows. That a Viewer with a new
 * tick can look but never change is in `auth/can.test.ts`.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { Person } from '@/api/hooks'
import { ALL_FEATURES, DEFAULT_FEATURES_BY_ROLE, type Feature } from '@/auth/can'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminPeopleTab from './people'
import { accessOf } from './people-rules'

/**
 * The groups on the People tab, in the menu's order (PLAN-V35 choice 5), with the Strategy
 * meeting's right after the Assistant (PLAN-V38 choice 1; `people-v38.test.tsx`).
 */
const GROUPS = [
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
]

/** Each new tick's words on screen (PLAN-V35 choice 2). */
const NEW_TICKS: readonly [group: string, tick: string, key: Feature][] = [
  ['Reporting', 'Claims', 'dashboards.claims'],
  ['Reporting', 'Card coding', 'dashboards.card_coding'],
  ['Reporting', 'Ops', 'dashboards.ops'],
  ['Calendar', 'Book meetings in Outlook', 'calendar.book'],
  ['Ops', 'See and update jobs', 'ops.jobs'],
  ['Finance', 'Approve claims and mark them paid', 'finance.approve'],
  ['Finance', 'Code the card statement', 'finance.card_coding'],
]

const FINANCE_NOTE = 'Everyone can send their own claims.'

function person(changes: Partial<Person> & Pick<Person, 'id' | 'name'>): Person {
  return {
    email: `${changes.name.split(' ')[0]?.toLowerCase() ?? 'person'}@example.test`,
    username: null,
    position: null,
    role: 'staff',
    apps: [],
    features: [],
    active: true,
    created_at: '2026-12-01T00:00:00Z',
    last_signed_in_at: null,
    hubspot_owner: null,
    hubspot: 'none',
    live_voice: false,
    ...changes,
  }
}

const JO = person({
  id: 'aaaaaaaa-2222-3333-4444-555555555555',
  name: 'Jo Sample',
  features: ['companies.call_logs'],
})
const VAL = person({
  id: 'bbbbbbbb-2222-3333-4444-555555555555',
  name: 'Val Sample',
  role: 'viewer',
  features: [...DEFAULT_FEATURES_BY_ROLE.viewer],
})
const ARIA = person({
  id: 'cccccccc-2222-3333-4444-555555555555',
  name: 'Aria Sample',
  role: 'admin',
  features: [...ALL_FEATURES],
})

/** A fake server that keeps the people, saves a PATCH and makes a new person from a POST. */
function servePeople(start: readonly Person[]): Call[] {
  let people = [...start]
  const answers: Record<string, unknown> = {
    '/api/v1/auth/me': { auth_required: false, user: null, session: null },
    '/api/v1/hubspot/owners': { owners: [] },
    '/api/v1/people': (call: Call) => {
      if (call.method === 'GET') return Response.json(people)
      if (call.method !== 'POST') return undefined
      const made = person({
        id: 'dddddddd-2222-3333-4444-555555555555',
        ...(call.body as Pick<Person, 'name' | 'email' | 'role' | 'features'>),
      })
      people = [...people, made]
      return Response.json({ ...made, starting_password: 'amber cedar pine 42' }, { status: 201 })
    },
  }
  for (const each of start) {
    answers[`/api/v1/people/${each.id}`] = (call: Call) => {
      if (call.method !== 'PATCH') return undefined
      const saved = { ...each, ...people.find((item) => item.id === each.id) }
      const next = { ...saved, ...(call.body as Partial<Person>) }
      people = people.map((item) => (item.id === each.id ? next : item))
      return Response.json(next)
    }
  }
  return mockApi(answers)
}

function legendsOf(sheet: HTMLElement): (string | null)[] {
  return [...sheet.querySelectorAll('fieldset > legend')].map((legend) => legend.textContent)
}

function tick(sheet: HTMLElement, group: string, name: string): HTMLElement {
  return within(within(sheet).getByRole('group', { name: group })).getByRole('checkbox', { name })
}

function patches(calls: readonly Call[]): unknown[] {
  return calls.filter((call) => call.method === 'PATCH').map((call) => call.body)
}

afterEach(() => {
  toast.dismiss()
})

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('at %s', (_, width) => {
  describe('Add a person', () => {
    it('shows the new groups in the menu’s order, off to start, with Finance’s line', async () => {
      width()
      servePeople([JO])
      const { user } = renderWithProviders(<AdminPeopleTab />)
      await user.click(await screen.findByRole('button', { name: 'Add a person' }))
      const sheet = await screen.findByRole('dialog', { name: 'Add a person' })

      expect(legendsOf(sheet)).toEqual(GROUPS)
      // Staff start with their seven, and none of the new ones.
      for (const [group, name] of NEW_TICKS) {
        expect(tick(sheet, group, name), `${group}: ${name}`).not.toBeChecked()
        expect(tick(sheet, group, name), `${group}: ${name}`).toBeEnabled()
      }
      expect(
        within(sheet)
          .getAllByRole('checkbox')
          .filter((box) => box.getAttribute('aria-checked') === 'true'),
      ).toHaveLength(7)

      // Finance says what needs no tick, once, and a screen reader hears it with the group.
      const finance = within(sheet).getByRole('group', { name: 'Finance' })
      expect(within(sheet).getAllByText(FINANCE_NOTE)).toHaveLength(1)
      expect(finance).toHaveAccessibleDescription(FINANCE_NOTE)
      expect(within(finance).getByText(FINANCE_NOTE)).toBeInTheDocument()
      for (const other of GROUPS.filter((group) => group !== 'Finance')) {
        expect(within(sheet).getByRole('group', { name: other })).not.toHaveAccessibleDescription()
      }
    })

    it('starts a Viewer with none of the new ticks, and an Admin with all 23, read-only', async () => {
      width()
      servePeople([JO])
      const { user } = renderWithProviders(<AdminPeopleTab />)
      await user.click(await screen.findByRole('button', { name: 'Add a person' }))
      const sheet = await screen.findByRole('dialog', { name: 'Add a person' })

      await user.click(within(sheet).getByRole('combobox', { name: 'Role' }))
      await user.click(await screen.findByRole('option', { name: 'Viewer' }))
      for (const [group, name] of NEW_TICKS) {
        expect(tick(sheet, group, name), `${group}: ${name}`).not.toBeChecked()
        expect(tick(sheet, group, name), `${group}: ${name}`).toBeEnabled()
      }

      await user.click(within(sheet).getByRole('combobox', { name: 'Role' }))
      await user.click(await screen.findByRole('option', { name: 'Admin' }))
      const boxes = within(sheet).getAllByRole('checkbox')
      expect(boxes).toHaveLength(23)
      for (const box of boxes) {
        expect(box).toBeChecked()
        expect(box).toBeDisabled()
      }
      expect(within(sheet).getByText('(an Admin has everything)')).toBeInTheDocument()
    })

    it('adds a person with Calendar only', async () => {
      width()
      const calls = servePeople([JO])
      const { user } = renderWithProviders(<AdminPeopleTab />, {
        userEventOptions: { delay: null },
      })
      await user.click(await screen.findByRole('button', { name: 'Add a person' }))
      const sheet = await screen.findByRole('dialog', { name: 'Add a person' })

      await user.type(within(sheet).getByLabelText('Name'), 'Pat Sample')
      await user.type(within(sheet).getByLabelText('Email'), 'pat@example.test')
      // "No HubSpot user" starts on the Call logs tick only (PLAN-V23 choice 13).
      await user.click(within(sheet).getByRole('combobox', { name: 'HubSpot user' }))
      await user.click(await screen.findByRole('option', { name: /^No HubSpot user/ }))
      await user.click(tick(sheet, 'Assistant', 'Call logs'))
      await user.click(tick(sheet, 'Calendar', 'Book meetings in Outlook'))
      // PLAN-V37: an invite is picked to start. This test is the password way.
      await user.click(within(sheet).getByRole('radio', { name: 'Set a password now' }))
      await user.click(within(sheet).getByRole('button', { name: 'Add the person' }))

      await waitFor(() => {
        expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({
          name: 'Pat Sample',
          role: 'staff',
          features: ['calendar.book'],
        })
      })
      await user.click(await within(sheet).findByRole('button', { name: 'Done' }))
      // The list names the project: Calendar's one tick is all of Calendar.
      const row = (await screen.findByText('Pat Sample')).closest('tr')
      expect(row).not.toBeNull()
      if (row) expect(within(row).getByText('Calendar')).toBeInTheDocument()
    })
  })

  describe('Edit person', () => {
    it('shows the same groups, and a new tick saves at once with the ticks they had', async () => {
      width()
      const calls = servePeople([JO])
      const { user } = renderWithProviders(<AdminPeopleTab />)
      await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
      const sheet = await screen.findByRole('dialog')

      expect(legendsOf(sheet)).toEqual(GROUPS)
      expect(within(sheet).getByRole('group', { name: 'Finance' })).toHaveAccessibleDescription(
        FINANCE_NOTE,
      )
      for (const [group, name] of NEW_TICKS) {
        expect(tick(sheet, group, name), `${group}: ${name}`).not.toBeChecked()
      }

      await user.click(tick(sheet, 'Finance', 'Approve claims and mark them paid'))
      await waitFor(() => {
        // In the list's own order: the old ticks first.
        expect(patches(calls)).toEqual([{ features: ['companies.call_logs', 'finance.approve'] }])
      })
      expect(await screen.findByText('Jo Sample can use this now.')).toBeInTheDocument()
      await waitFor(() => {
        expect(tick(sheet, 'Finance', 'Approve claims and mark them paid')).toBeChecked()
      })
      // The other Finance tick stays off: one tick never brings another.
      expect(tick(sheet, 'Finance', 'Code the card statement')).not.toBeChecked()

      // Off again, and the tick they had stays.
      await user.click(tick(sheet, 'Finance', 'Approve claims and mark them paid'))
      await waitFor(() => {
        expect(patches(calls)[1]).toEqual({ features: ['companies.call_logs'] })
      })
      expect(await screen.findByText('Turned off for Jo Sample.')).toBeInTheDocument()
    })

    it('saves each of the seven new ticks under its own key', async () => {
      width()
      const calls = servePeople([JO])
      const { user } = renderWithProviders(<AdminPeopleTab />)
      await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
      const sheet = await screen.findByRole('dialog')

      const sent: Feature[] = []
      for (const [group, name, key] of NEW_TICKS) {
        // The last change is in: while one saves, every box waits (`people-saving.test.tsx`).
        await waitFor(() => {
          expect(tick(sheet, group, name)).not.toHaveAttribute('aria-disabled')
        })
        await user.click(tick(sheet, group, name))
        sent.push(key)
        const expected = ALL_FEATURES.filter(
          (feature) => feature === 'companies.call_logs' || sent.includes(feature),
        )
        await waitFor(() => {
          expect(patches(calls).at(-1)).toEqual({ features: expected })
        })
        await waitFor(() => {
          expect(tick(sheet, group, name)).toBeChecked()
        })
      }
      expect(patches(calls)).toHaveLength(7)
    })

    it('lets the Platform admin give a Viewer a new tick, and the list names its project', async () => {
      width()
      const calls = servePeople([VAL])
      const { user } = renderWithProviders(<AdminPeopleTab />)
      await user.click(await screen.findByRole('button', { name: 'Edit Val Sample' }))
      const sheet = await screen.findByRole('dialog')

      for (const [group, name] of NEW_TICKS) {
        expect(tick(sheet, group, name), `${group}: ${name}`).not.toBeChecked()
        expect(tick(sheet, group, name), `${group}: ${name}`).toBeEnabled()
      }
      await user.click(tick(sheet, 'Ops', 'See and update jobs'))
      await waitFor(() => {
        expect(patches(calls)).toEqual([
          { features: [...DEFAULT_FEATURES_BY_ROLE.viewer, 'ops.jobs'] },
        ])
      })
      await waitFor(() => {
        expect(tick(sheet, 'Ops', 'See and update jobs')).toBeChecked()
      })
      // The role stays Viewer: a tick lets them look, and their role still stops a change.
      expect(within(sheet).getByRole('combobox', { name: 'Role' })).toHaveTextContent('Viewer')
    })

    it('shows an Admin every group ticked and read-only, the new ones too', async () => {
      width()
      const calls = servePeople([ARIA])
      const { user } = renderWithProviders(<AdminPeopleTab />)
      await user.click(await screen.findByRole('button', { name: 'Edit Aria Sample' }))
      const sheet = await screen.findByRole('dialog')

      expect(legendsOf(sheet)).toEqual(GROUPS)
      const boxes = within(sheet).getAllByRole('checkbox')
      expect(boxes).toHaveLength(23)
      for (const box of boxes) {
        expect(box).toBeChecked()
        expect(box).toBeDisabled()
      }
      expect(within(sheet).getByText('(an Admin has everything)')).toBeInTheDocument()
      expect(within(sheet).getByText(FINANCE_NOTE)).toBeInTheDocument()
      // A press on a read-only tick sends nothing.
      await user.click(tick(sheet, 'Finance', 'Code the card statement'))
      expect(patches(calls)).toEqual([])
    })

    it('has the weekly report line (T5-2) and the Outlook line (T6-2)', async () => {
      width()
      servePeople([JO])
      const { user } = renderWithProviders(<AdminPeopleTab />)
      await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
      const sheet = await screen.findByRole('dialog')

      // T5-2's line is built (`people-weekly-report.test.tsx`).
      expect(within(sheet).getByRole('switch', { name: /Gets a weekly report/ })).toBeChecked()
      // The Outlook line is built (PLAN-V35 T6-2): `people-outlook.test.tsx`.
      expect(within(sheet).getByRole('group', { name: 'Outlook calendar' })).toBeInTheDocument()
    })
  })
})

describe('the Access column', () => {
  const access = (features: Feature[], role: Person['role'] = 'staff'): string =>
    accessOf({ role, features, apps: [] })

  it('names a fully ticked project by its name: Finance, Ops and Calendar', () => {
    expect(access(['finance.approve', 'finance.card_coding'])).toBe('Finance')
    expect(access(['ops.jobs'])).toBe('Ops')
    expect(access(['calendar.book'])).toBe('Calendar')
    expect(access(['finance.approve', 'finance.card_coding', 'ops.jobs', 'calendar.book'])).toBe(
      'Calendar, Ops, Finance',
    )
  })

  it('names the ticks of a project that is only partly ticked', () => {
    expect(access(['finance.approve'])).toBe('Approve claims and mark them paid')
    expect(access(['finance.card_coding'])).toBe('Code the card statement')
    expect(access(['dashboards.claims', 'dashboards.card_coding'])).toBe('Claims, Card coding')
    // Reporting has seven reports now (the Strategy meeting's since PLAN-V38 T1-1), so the first
    // three no longer make all of it, nor the first six.
    expect(access(['dashboards.overview', 'dashboards.bd', 'dashboards.sales'])).toBe(
      'Overview, BD pipeline, Sales pipeline',
    )
    expect(
      access([
        'dashboards.overview',
        'dashboards.bd',
        'dashboards.sales',
        'dashboards.claims',
        'dashboards.card_coding',
        'dashboards.ops',
      ]),
    ).toBe('Overview, BD pipeline, Sales pipeline, Claims, Card coding, Ops in Reporting')
    expect(
      access([
        'dashboards.overview',
        'dashboards.bd',
        'dashboards.sales',
        'dashboards.claims',
        'dashboards.card_coding',
        'dashboards.ops',
        'dashboards.strategy',
      ]),
    ).toBe('Reporting')
  })

  it("never lets Reporting's Ops report read as the Ops project", () => {
    expect(access(['dashboards.ops'])).toBe('Ops in Reporting')
    expect(access(['ops.jobs'])).toBe('Ops')
    expect(access(['dashboards.ops', 'ops.jobs'])).toBe('Ops in Reporting, Ops')
    // The old names are as they were: only a name another project has gets its own after it.
    expect(access(['companies.companies'])).toBe('Companies')
    expect(access(['companies.research', 'companies.deals'])).toBe('Research, Deals')
  })

  it('follows the menu’s order, whatever order the ticks come in', () => {
    expect(
      access([
        'finance.approve',
        'finance.card_coding',
        'ops.jobs',
        'lead_finder.results',
        'calendar.book',
        'companies.call_logs',
        'companies.companies',
        'dashboards.bd',
      ]),
    ).toBe('BD pipeline, Companies, Call logs, Calendar, See results, Ops, Finance')
  })

  it('says Everything for an Admin or all 23 ticks, and None yet for none', () => {
    expect(access([], 'admin')).toBe('Everything')
    expect(access([], 'platform_admin')).toBe('Everything')
    expect(access([...ALL_FEATURES])).toBe('Everything')
    expect(access([])).toBe('None yet')
    // All but one of the 23 is no longer everything.
    expect(access(ALL_FEATURES.filter((feature) => feature !== 'calendar.book'))).toBe(
      'Reporting, Companies, Research, Deals, Assistant, Strategy meeting, Lead Finder, Ops, Finance',
    )
    // A Viewer's starting ticks read as before.
    expect(access([...DEFAULT_FEATURES_BY_ROLE.viewer], 'viewer')).toBe(
      'Companies, Assistant, See results',
    )
  })

  it('shows in the list for each person, a Viewer with new ticks too', async () => {
    asLaptop()
    servePeople([
      { ...JO, features: ['companies.call_logs', 'finance.approve', 'finance.card_coding'] },
      { ...VAL, features: ['companies.companies', 'ops.jobs', 'dashboards.ops'] },
      ARIA,
    ])
    renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    const rowOf = (name: string): HTMLElement => {
      const row = within(table).getByText(name).closest('tr')
      if (!row) throw new Error(`no row for ${name}`)
      return row
    }
    expect(within(table).getByRole('columnheader', { name: 'Access' })).toBeInTheDocument()
    expect(within(rowOf('Jo Sample')).getByText('Call logs, Finance')).toBeInTheDocument()
    expect(
      within(rowOf('Val Sample')).getByText('Ops in Reporting, Companies, Ops'),
    ).toBeInTheDocument()
    expect(within(rowOf('Aria Sample')).getByText('Everything')).toBeInTheDocument()
  })
})
