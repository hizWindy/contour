/**
 * Admin, People: the additions of 7 Dec 2026, against the generated contract and a fake server.
 * "Fill in from HubSpot" fills the name and email (and leaves typed ones alone), how long an
 * account lasts, a typed password, the name in Edit person, and Password in the list. Made-up
 * names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Person } from '@/api/hooks'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import AdminPeopleTab from './people'
import { daysOf, endsWords } from './people-rules'

const ID = 'cccccccc-2222-3333-4444-555555555555'
const OWNERS = [
  { id: '401', name: 'Kai Example' },
  { id: '402', name: 'Lee Example' },
]
const EMAILS: Record<string, string | null> = {
  '401': 'kai@example.test',
  '402': null,
}

const SAM: Person = {
  id: ID,
  name: 'Sam Sample',
  email: 'sam@example.test',
  username: null,
  position: null,
  role: 'staff',
  apps: ['companies'],
  features: ['companies.call_logs'],
  active: true,
  created_at: '2026-11-05T00:00:00Z',
  last_signed_in_at: null,
  hubspot_owner: null,
  hubspot: 'not_set',
  expires_at: null,
  password_shown: false,
}

interface Call {
  method: string
  path: string
  search: string
  body: unknown
}

function serve(person: Person = SAM): Call[] {
  const calls: Call[] = []
  let now = person
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const path = url.pathname.replace('/api/v1', '')
      const sent = request.method === 'GET' ? '' : await request.text()
      const body: unknown = sent === '' ? null : JSON.parse(sent)
      calls.push({ method: request.method, path, search: url.search, body })
      if (path === '/auth/me') {
        return Response.json({ auth_required: false, user: null, session: null })
      }
      if (path === '/hubspot/owners') return Response.json({ owners: OWNERS })
      if (path === '/people/hubspot-email') {
        const owner = url.searchParams.get('owner_id') ?? ''
        return Response.json({ email: EMAILS[owner] ?? null })
      }
      if (path === '/people' && request.method === 'GET') return Response.json([now])
      if (path === '/people' && request.method === 'POST') {
        const sentPerson = body as { name: string; email: string; password?: string }
        return Response.json(
          {
            ...SAM,
            id: 'dddddddd-2222-3333-4444-555555555555',
            name: sentPerson.name,
            email: sentPerson.email,
            password_shown: true,
            starting_password: sentPerson.password ?? 'made pass words 12',
          },
          { status: 201 },
        )
      }
      if (path === `/people/${ID}/password/show`) {
        return Response.json({ login: now.username ?? now.email, password: 'kept pass words 34' })
      }
      if (path === `/people/${ID}/hubspot-owner`) {
        const owner = OWNERS.find((item) => item.id === (body as { owner_id: string }).owner_id)
        now = {
          ...now,
          hubspot: 'linked',
          hubspot_owner: owner ? { ...owner, matched_by: 'person' } : null,
        }
        return Response.json(now)
      }
      if (path === `/people/${ID}` && request.method === 'PATCH') {
        const patch = body as { name?: string; days?: number | null }
        if ('days' in patch) {
          now = {
            ...now,
            expires_at:
              patch.days === null || patch.days === undefined
                ? null
                : new Date(Date.now() + patch.days * 86_400_000).toISOString(),
          }
        }
        if (patch.name) now = { ...now, name: patch.name }
        return Response.json(now)
      }
      return Response.json({ title: 'Not faked', status: 404 }, { status: 404 })
    }),
  )
  return calls
}

async function openAdd() {
  const tools = renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })
  await tools.user.click(await screen.findByRole('button', { name: 'Add a person' }))
  return { ...tools, sheet: await screen.findByRole('dialog', { name: 'Add a person' }) }
}

async function pickOwner(
  user: Awaited<ReturnType<typeof openAdd>>['user'],
  sheet: HTMLElement,
  name: string,
) {
  await user.click(within(sheet).getByRole('combobox', { name: 'HubSpot user' }))
  await user.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }))
}

beforeEach(() => {
  asLaptop()
  window.localStorage.clear()
})

afterEach(() => {
  toast.dismiss()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the rules', () => {
  it('reads the days of each choice, and refuses a wrong number', () => {
    expect(daysOf('none', '')).toBeNull()
    expect(daysOf('30', '')).toBe(30)
    expect(daysOf('other', ' 14 ')).toBe(14)
    expect(daysOf('other', '0')).toBeUndefined()
    expect(daysOf('other', '3651')).toBeUndefined()
    expect(daysOf('other', '2.5')).toBeUndefined()
  })

  it('says Ends or Ended', () => {
    const now = Date.parse('2026-12-07T00:00:00Z')
    expect(endsWords(null, now)).toBe('No end')
    expect(endsWords('2026-12-14T00:00:00Z', now)).toMatch(/^Ends 14 Dec/)
    expect(endsWords('2026-12-01T00:00:00Z', now)).toMatch(/^Ended 1 Dec/)
  })
})

describe('Fill in from HubSpot, in Add person', () => {
  it('fills the name and the email from their HubSpot user', async () => {
    const calls = serve()
    const { user, sheet } = await openAdd()
    expect(within(sheet).getByRole('switch', { name: /Fill in from HubSpot/ })).toBeChecked()
    await pickOwner(user, sheet, 'Kai Example')
    expect(within(sheet).getByLabelText('Name')).toHaveValue('Kai Example')
    await waitFor(() => {
      expect(within(sheet).getByLabelText('Email')).toHaveValue('kai@example.test')
    })
    expect(sheet).toHaveTextContent('From HubSpot. You can change it.')
    expect(calls).toContainEqual(
      expect.objectContaining({ path: '/people/hubspot-email', search: '?owner_id=401' }),
    )
  })

  it('leaves a typed name and email alone, until "Use HubSpot\'s name and email"', async () => {
    serve()
    const { user, sheet } = await openAdd()
    await user.type(within(sheet).getByLabelText('Name'), 'Kai E')
    await user.type(within(sheet).getByLabelText('Email'), 'kai.own@example.test')
    await pickOwner(user, sheet, 'Kai Example')
    expect(within(sheet).getByLabelText('Name')).toHaveValue('Kai E')
    expect(within(sheet).getByLabelText('Email')).toHaveValue('kai.own@example.test')

    await user.click(within(sheet).getByRole('button', { name: "Use HubSpot's name and email" }))
    expect(within(sheet).getByLabelText('Name')).toHaveValue('Kai Example')
    await waitFor(() => {
      expect(within(sheet).getByLabelText('Email')).toHaveValue('kai@example.test')
    })
  })

  it('says so when HubSpot has no email for them', async () => {
    serve()
    const { user, sheet } = await openAdd()
    await pickOwner(user, sheet, 'Lee Example')
    expect(within(sheet).getByLabelText('Name')).toHaveValue('Lee Example')
    expect(await within(sheet).findByText('HubSpot has no email for them. Type it.')).toBeVisible()
    expect(within(sheet).getByLabelText('Email')).toHaveValue('')
  })

  it('fills nothing with the switch off, and remembers it', async () => {
    const calls = serve()
    const { user, sheet } = await openAdd()
    await user.click(within(sheet).getByRole('switch', { name: /Fill in from HubSpot/ }))
    expect(window.localStorage.getItem('contour.people.fill-from-hubspot')).toBe('off')
    await pickOwner(user, sheet, 'Kai Example')
    expect(within(sheet).getByLabelText('Name')).toHaveValue('')
    expect(calls.some((call) => call.path === '/people/hubspot-email')).toBe(false)
    // A click still fills both.
    await user.click(within(sheet).getByRole('button', { name: "Use HubSpot's name and email" }))
    expect(within(sheet).getByLabelText('Name')).toHaveValue('Kai Example')
  })
})

describe('Add person: how long, and a typed password', () => {
  it('sends the days and the typed password, and shows it to copy', async () => {
    const calls = serve()
    const { user, sheet } = await openAdd()
    await pickOwner(user, sheet, 'Kai Example')
    await waitFor(() => {
      expect(within(sheet).getByLabelText('Email')).toHaveValue('kai@example.test')
    })
    await user.click(within(sheet).getByRole('combobox', { name: 'Account lasts' }))
    await user.click(await screen.findByRole('option', { name: '30 days' }))
    // PLAN-V37: an invite is picked to start. This test is the password way.
    await user.click(within(sheet).getByRole('radio', { name: 'Set a password now' }))
    const password = within(sheet).getByLabelText('Password (optional)')
    expect(password).toHaveAttribute('type', 'password')
    await user.type(password, 'river stone oak 77')
    await user.click(within(sheet).getByRole('button', { name: 'Show the password' }))
    expect(password).toHaveAttribute('type', 'text')

    await user.click(within(sheet).getByRole('button', { name: 'Add the person' }))
    expect(await within(sheet).findByText('river stone oak 77')).toBeVisible()
    const post = calls.find((call) => call.method === 'POST' && call.path === '/people')
    expect(post?.body).toMatchObject({
      name: 'Kai Example',
      email: 'kai@example.test',
      hubspot_owner_id: '401',
      days: 30,
      password: 'river stone oak 77',
    })
  })

  it('sends no days and no password when they are left alone', async () => {
    const calls = serve()
    const { user, sheet } = await openAdd()
    await pickOwner(user, sheet, 'Kai Example')
    await waitFor(() => {
      expect(within(sheet).getByLabelText('Email')).toHaveValue('kai@example.test')
    })
    // PLAN-V37: an invite is picked to start. This test is the password way.
    await user.click(within(sheet).getByRole('radio', { name: 'Set a password now' }))
    await user.click(within(sheet).getByRole('button', { name: 'Add the person' }))
    expect(await within(sheet).findByText('made pass words 12')).toBeVisible()
    const post = calls.find((call) => call.method === 'POST' && call.path === '/people')
    expect(post?.body).not.toHaveProperty('days')
    expect(post?.body).not.toHaveProperty('password')
  })

  it('stops at a wrong number of days', async () => {
    const calls = serve()
    const { user, sheet } = await openAdd()
    await pickOwner(user, sheet, 'Kai Example')
    await user.click(within(sheet).getByRole('combobox', { name: 'Account lasts' }))
    await user.click(await screen.findByRole('option', { name: 'Other number of days' }))
    await user.type(within(sheet).getByLabelText('Number of days'), '0')
    // PLAN-V37: an invite is picked to start. This test is the password way.
    await user.click(within(sheet).getByRole('radio', { name: 'Set a password now' }))
    await user.click(within(sheet).getByRole('button', { name: 'Add the person' }))
    expect(await within(sheet).findByText('Give a number of days from 1 to 3650.')).toBeVisible()
    expect(calls.some((call) => call.method === 'POST' && call.path === '/people')).toBe(false)
  })
})

describe('Edit person', () => {
  async function openSam(person: Person = SAM) {
    const calls = serve(person)
    const tools = renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })
    await tools.user.click(await screen.findByRole('button', { name: `Edit ${person.name}` }))
    return { ...tools, calls, sheet: await screen.findByRole('dialog') }
  }

  it('changes the name', async () => {
    const { user, sheet, calls } = await openSam()
    const field = within(sheet).getByLabelText('Name')
    await user.clear(field)
    await user.type(field, 'Samuel Sample{Enter}')
    await waitFor(() => {
      expect(calls).toContainEqual(
        expect.objectContaining({
          method: 'PATCH',
          path: `/people/${ID}`,
          body: { name: 'Samuel Sample' },
        }),
      )
    })
  })

  it("takes the HubSpot user's name when one is linked, with the switch on", async () => {
    const { user, sheet, calls } = await openSam()
    await user.click(within(sheet).getByRole('combobox', { name: 'HubSpot user' }))
    await user.click(await screen.findByRole('option', { name: /^Kai Example/ }))
    await waitFor(() => {
      expect(calls).toContainEqual(
        expect.objectContaining({
          method: 'PATCH',
          path: `/people/${ID}`,
          body: { name: 'Kai Example' },
        }),
      )
    })
    expect(await screen.findByText('Sam Sample is Kai Example now, from HubSpot.')).toBeVisible()
  })

  it('keeps the name when the switch is off', async () => {
    window.localStorage.setItem('contour.people.fill-from-hubspot', 'off')
    const { user, sheet, calls } = await openSam()
    await user.click(within(sheet).getByRole('combobox', { name: 'HubSpot user' }))
    await user.click(await screen.findByRole('option', { name: /^Kai Example/ }))
    await waitFor(() => {
      expect(calls.some((call) => call.path === `/people/${ID}/hubspot-owner`)).toBe(true)
    })
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('sets how long the account lasts, from today', async () => {
    const { user, sheet, calls } = await openSam()
    await user.click(within(sheet).getByRole('combobox', { name: 'Account lasts' }))
    await user.click(await screen.findByRole('option', { name: '30 days from today' }))
    await waitFor(() => {
      expect(calls).toContainEqual(
        expect.objectContaining({ method: 'PATCH', path: `/people/${ID}`, body: { days: 30 } }),
      )
    })
    // The list says when it ends.
    const table = screen.getByRole('table', { name: 'People', hidden: true })
    expect(await within(table).findByText(/^Ends /)).toBeInTheDocument()
  })

  it('types a new password, and keeps them signed in', async () => {
    const { user, sheet, calls } = await openSam()
    await user.type(within(sheet).getByLabelText('Password'), 'maple creek dawn 88')
    await user.click(within(sheet).getByRole('button', { name: 'Change password' }))
    await waitFor(() => {
      expect(calls).toContainEqual(
        expect.objectContaining({
          method: 'POST',
          path: `/people/${ID}/password`,
          body: { sign_out: false, password: 'maple creek dawn 88' },
        }),
      )
    })
  })
})

describe('Password in the list', () => {
  it('shows the kept password with Copy sign-in details', async () => {
    const calls = serve({ ...SAM, password_shown: true })
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: "Show Sam Sample's password" }))
    expect(await screen.findByText('kept pass words 34')).toBeVisible()
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    await user.click(screen.getByRole('button', { name: 'Copy sign-in details' }))
    expect(write).toHaveBeenCalledWith(
      `Contour HQ: ${window.location.origin}\nUsername: sam@example.test\nPassword: kept pass words 34`,
    )
    expect(calls).toContainEqual(
      expect.objectContaining({ method: 'POST', path: `/people/${ID}/password/show` }),
    )
  })

  it('says how to get one when there is no copy, and asks nothing', async () => {
    const calls = serve()
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: "Show Sam Sample's password" }))
    expect(await screen.findByText(/There is no copy of this password/)).toBeVisible()
    expect(calls.some((call) => call.path === `/people/${ID}/password/show`)).toBe(false)
  })
})
