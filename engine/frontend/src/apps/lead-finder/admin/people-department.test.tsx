/**
 * Department on the People tab (1 Jan 2027, Al-khair's ask): the list right under Role in Add a
 * person and Edit person, at a laptop's width (1440 px) and a phone's (390 px). Picking one sets
 * the ticks, a tick changed by hand after it stays, Undo brings back what was there, and the People
 * list shows it. What the server does with it is in `tests/core/test_departments.py`. Made-up names
 * only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { Person } from '@/api/hooks'
import { ALL_FEATURES, DEFAULT_FEATURES_BY_ROLE } from '@/auth/can'
import { departmentFeatures } from '@/auth/departments'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminPeopleTab from './people'

const ID = 'aaaaaaaa-2222-3333-4444-555555555555'
const HINT = 'Picking one sets their ticks. You can change them after.'

const JO: Person = {
  id: ID,
  name: 'Jo Sample',
  email: 'jo@example.test',
  username: null,
  position: null,
  department: null,
  role: 'staff',
  apps: [],
  features: ['companies.call_logs'],
  active: true,
  created_at: '2026-12-01T00:00:00Z',
  last_signed_in_at: null,
  hubspot_owner: null,
  hubspot: 'none',
}

/** Finance's ticks, in the order the website sends them. */
const FINANCE = [
  'finance.approve',
  'finance.card_coding',
  'dashboards.claims',
  'dashboards.card_coding',
]

/** A fake server that keeps what it is sent, and gives a picked department's ticks, as the real one. */
function serve(person: Person = JO): Call[] {
  let now = person
  return mockApi({
    '/api/v1/auth/me': { auth_required: false, user: null, session: null },
    '/api/v1/hubspot/owners': { owners: [] },
    '/api/v1/people/email-domains': { domains: ['example.test'] },
    '/api/v1/people': (call: Call) =>
      call.method === 'POST'
        ? Response.json(
            { ...JO, ...(call.body as Partial<Person>), starting_password: 'x', invite_sent: null },
            { status: 201 },
          )
        : Response.json([now]),
    [`/api/v1/people/${ID}`]: (call: Call) => {
      const patch = call.body as Partial<Person>
      const ticks = patch.features ?? departmentFeatures(patch.department)
      now = { ...now, ...patch, ...(ticks ? { features: [...ticks] } : {}) }
      return Response.json(now)
    },
  })
}

function sent(calls: readonly Call[], method: 'PATCH' | 'POST'): unknown[] {
  return calls.filter((call) => call.method === method).map((call) => call.body)
}

async function openAdd() {
  const view = renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })
  await screen.findByRole('table', { name: 'People' })
  await view.user.click(screen.getByRole('button', { name: 'Add a person' }))
  const sheet = within(await screen.findByRole('dialog', { name: 'Add a person' }))
  const pick = async (list: string, option: string | RegExp): Promise<void> => {
    await view.user.click(sheet.getByRole('combobox', { name: list }))
    await view.user.click(await screen.findByRole('option', { name: option }))
  }
  return { ...view, sheet, pick }
}

async function openEdit() {
  const view = renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })
  await view.user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
  const sheet = within(await screen.findByRole('dialog', { name: 'Jo Sample' }))
  const pick = async (list: string, option: string): Promise<void> => {
    await view.user.click(sheet.getByRole('combobox', { name: list }))
    await view.user.click(await screen.findByRole('option', { name: option }))
  }
  return { ...view, sheet, pick }
}

/** The names of the ticks that are on, as the form shows them. */
function ticksOn(sheet: { getAllByRole: typeof screen.getAllByRole }): string[] {
  return sheet
    .getAllByRole('checkbox', { checked: true })
    .map((box) => box.closest('label')?.textContent ?? '')
}

afterEach(() => {
  toast.dismiss()
})

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('at %s', (_, width) => {
  it('Add a person: picking one sets the ticks, and both are sent', async () => {
    width()
    const calls = serve()
    const { user, sheet, pick } = await openAdd()
    const department = sheet.getByRole('combobox', { name: 'Department' })
    expect(department).toHaveTextContent('Pick a department')
    expect(department).toHaveAccessibleDescription(HINT)
    // Right under Role.
    const lists = sheet.getAllByRole('combobox').map((list) => list.id)
    expect(lists.indexOf(department.id)).toBe(
      lists.indexOf(sheet.getByRole('combobox', { name: 'Role' }).id) + 1,
    )

    await pick('Department', 'Finance')
    expect(ticksOn(sheet)).toEqual([
      'Claims',
      'Card coding',
      'Approve claims and mark them paid',
      'Code the card statement',
    ])

    await user.type(sheet.getByLabelText('Name'), 'Mia Sample')
    await user.type(sheet.getByLabelText('Email'), 'mia@example.test')
    await pick('HubSpot user', /^No HubSpot user/)
    await user.click(sheet.getByRole('button', { name: 'Add and send the invite' }))
    await waitFor(() => {
      expect(sent(calls, 'POST')).toHaveLength(1)
    })
    expect(sent(calls, 'POST')[0]).toMatchObject({
      role: 'staff',
      department: 'finance',
      features: FINANCE,
      no_hubspot_user: true,
    })
  })

  it('Edit person: a pick is saved at once, and Undo brings back the ticks they had', async () => {
    width()
    const calls = serve()
    const { user, sheet, pick } = await openEdit()
    await pick('Department', 'Finance')
    expect(await screen.findByText('Jo Sample is in Finance now.')).toBeInTheDocument()
    // The server gives the ticks, so only the department is sent.
    expect(sent(calls, 'PATCH')).toEqual([{ department: 'finance' }])
    await waitFor(() => {
      expect(ticksOn(sheet)).toContain('Approve claims and mark them paid')
    })
    expect(ticksOn(sheet)).not.toContain('Call logs')

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(sent(calls, 'PATCH')[1]).toEqual({
        department: null,
        features: ['companies.call_logs'],
      })
    })
    // The panel stays open under the toast, back as it was, ready for the right one.
    await waitFor(() => {
      expect(ticksOn(sheet)).toEqual(['Call logs'])
    })
    expect(screen.getByRole('dialog', { name: 'Jo Sample' })).toBeInTheDocument()
    expect(sheet.getByRole('combobox', { name: 'Department' })).toHaveTextContent(
      'Pick a department',
    )
  })

  it('the People list shows it beside the role', async () => {
    width()
    serve({ ...JO, department: 'pre_construction' })
    renderWithProviders(<AdminPeopleTab />)
    const row = (await screen.findByText('jo@example.test')).closest('tr')
    if (!row) throw new Error('Jo has no row')
    expect(within(row).getByText('Staff')).toBeInTheDocument()
    expect(within(row).getByText('Pre-construction')).toBeInTheDocument()
  })
})

describe('Add a person', () => {
  it('with none picked, sends no department and starts on the role’s ticks, as before', async () => {
    const calls = serve()
    const { user, sheet, pick } = await openAdd()
    await user.type(sheet.getByLabelText('Name'), 'Mia Sample')
    await user.type(sheet.getByLabelText('Email'), 'mia@example.test')
    await pick('HubSpot user', /^No HubSpot user/)
    await user.click(sheet.getByRole('button', { name: 'Add and send the invite' }))
    await waitFor(() => {
      expect(sent(calls, 'POST')).toHaveLength(1)
    })
    expect(sent(calls, 'POST')[0]).not.toHaveProperty('department')
    expect(sent(calls, 'POST')[0]).toMatchObject({ features: ['companies.call_logs'] })
  })

  it('keeps the department’s ticks through a role change, and every tick for an Admin', async () => {
    serve()
    const { sheet, pick } = await openAdd()
    await pick('Department', 'Ops')
    expect(ticksOn(sheet)).toEqual(['Ops', 'See and update jobs'])
    await pick('Role', 'Admin')
    expect(ticksOn(sheet)).toHaveLength(ALL_FEATURES.length)
    expect(sheet.getByRole('combobox', { name: 'Department' })).toHaveAccessibleDescription(
      'An Admin has every tick, so this is only a label.',
    )
    await pick('Role', 'Viewer')
    expect(ticksOn(sheet)).toEqual(['Ops', 'See and update jobs'])
    // Taking it away starts the role's ticks again.
    await pick('Department', 'No department')
    expect(ticksOn(sheet)).toHaveLength(DEFAULT_FEATURES_BY_ROLE.viewer.length)
  })

  it('keeps a tick changed by hand when their HubSpot user is picked after', async () => {
    serve()
    const { user, sheet, pick } = await openAdd()
    await pick('Department', 'Ops')
    await user.click(sheet.getByRole('checkbox', { name: 'Book meetings in Outlook' }))
    await pick('HubSpot user', /^No HubSpot user/)
    expect(ticksOn(sheet)).toEqual(['Ops', 'Book meetings in Outlook', 'See and update jobs'])
  })
})

describe('Edit person', () => {
  it('offers "No department" only once there is one, and clearing it leaves the ticks', async () => {
    const calls = serve({ ...JO, department: 'ops', features: ['ops.jobs', 'calendar.book'] })
    const { user, sheet, pick } = await openEdit()
    await pick('Department', 'No department')
    expect(
      await screen.findByText('Jo Sample has no department now. Their ticks stay.'),
    ).toBeInTheDocument()
    expect(sent(calls, 'PATCH')).toEqual([{ department: null }])
    await waitFor(() => {
      expect(sheet.getByRole('combobox', { name: 'Department' })).toHaveTextContent(
        'Pick a department',
      )
    })
    expect(ticksOn(sheet)).toEqual(['Book meetings in Outlook', 'See and update jobs'])
    await user.click(sheet.getByRole('combobox', { name: 'Department' }))
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'Management',
      'BD and Sales',
      'Finance',
      'Ops',
      'Design',
      'Pre-construction',
      'Other',
    ])
  })

  it('gives a new role the department’s ticks, not the role’s own', async () => {
    const calls = serve({ ...JO, department: 'finance', features: ['finance.approve'] })
    const { pick } = await openEdit()
    await pick('Role', 'Viewer')
    await waitFor(() => {
      expect(sent(calls, 'PATCH')).toHaveLength(1)
    })
    const patch = sent(calls, 'PATCH')[0] as { role: string; features: string[] }
    expect(patch.role).toBe('viewer')
    expect([...patch.features].sort()).toEqual([...FINANCE].sort())
  })
})
