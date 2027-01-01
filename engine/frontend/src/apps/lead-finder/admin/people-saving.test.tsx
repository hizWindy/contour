/**
 * Edit person while a change saves (PLAN-V38's review of PLAN-V35's ticks), at a laptop's width
 * (1440 px) and a phone's (390 px). The tick, switch, role list or Save that was pressed keeps the
 * keyboard's focus (a disabled one dropped it to the top of the page), waits dimmed and marked as
 * off, and a second press meanwhile sends nothing. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { Person } from '@/api/hooks'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminPeopleTab from './people'

const ID = 'aaaaaaaa-2222-3333-4444-555555555555'

const JO: Person = {
  id: ID,
  name: 'Jo Sample',
  email: 'jo@example.test',
  username: null,
  position: null,
  role: 'staff',
  apps: [],
  features: ['companies.call_logs'],
  active: true,
  created_at: '2026-12-01T00:00:00Z',
  last_signed_in_at: null,
  hubspot_owner: null,
  hubspot: 'none',
  live_voice: false,
}

/**
 * A fake server whose PATCH answers only when the test lets it go: `release()` answers the one
 * waiting, so the test can look at the page while a change saves.
 */
function serveSlowly(): { calls: Call[]; release: () => void } {
  let now = JO
  let waiting: (() => void) | null = null
  const calls = mockApi({
    '/api/v1/auth/me': { auth_required: false, user: null, session: null },
    '/api/v1/hubspot/owners': { owners: [] },
    '/api/v1/people': () => Response.json([now]),
    [`/api/v1/people/${ID}`]: (call: Call) => {
      if (call.method !== 'PATCH') return undefined
      return new Promise<Response>((resolve) => {
        waiting = () => {
          now = { ...now, ...(call.body as Partial<Person>) }
          resolve(Response.json(now))
        }
      }) as unknown as Response
    },
  })
  return {
    calls,
    release: () => {
      const answer = waiting
      waiting = null
      answer?.()
    },
  }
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
  it('a tick keeps the focus while it saves, and a second press waits for it', async () => {
    width()
    const { calls, release } = serveSlowly()
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
    const sheet = await screen.findByRole('dialog')
    const approve = (): HTMLElement =>
      within(within(sheet).getByRole('group', { name: 'Finance' })).getByRole('checkbox', {
        name: 'Approve claims and mark them paid',
      })

    approve().focus()
    await user.keyboard(' ')
    await waitFor(() => {
      expect(patches(calls)).toEqual([{ features: ['companies.call_logs', 'finance.approve'] }])
    })
    // Saving: dimmed and marked as off, but never disabled, so the focus stays on it.
    expect(approve()).toHaveAttribute('aria-disabled', 'true')
    expect(approve()).toBeEnabled()
    expect(approve()).toHaveFocus()
    // Every other tick waits too, and a second press sends nothing.
    expect(
      within(within(sheet).getByRole('group', { name: 'Finance' })).getByRole('checkbox', {
        name: 'Code the card statement',
      }),
    ).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard(' ')
    expect(patches(calls)).toHaveLength(1)

    release()
    expect(await screen.findByText('Jo Sample can use this now.')).toBeInTheDocument()
    await waitFor(() => {
      expect(approve()).not.toHaveAttribute('aria-disabled')
    })
    expect(approve()).toBeChecked()
    expect(approve()).toHaveFocus()

    // Once it's in, the same key turns it off again.
    await user.keyboard(' ')
    await waitFor(() => {
      expect(patches(calls)).toHaveLength(2)
    })
    expect(patches(calls)[1]).toEqual({ features: ['companies.call_logs'] })
    release()
    expect(await screen.findByText('Turned off for Jo Sample.')).toBeInTheDocument()
  })

  it.each([
    [
      'Live voice',
      /Live voice \(paid by the minute\)/,
      { live_voice: true },
      'Live voice is on for Jo Sample.',
    ],
    ['Can sign in', /Can sign in/, { active: false }, "Jo Sample can't sign in now."],
  ])('the %s switch keeps the focus while it saves', async (_label, name, body, done) => {
    width()
    const { calls, release } = serveSlowly()
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
    const sheet = await screen.findByRole('dialog')
    const toggle = (): HTMLElement => within(sheet).getByRole('switch', { name })

    toggle().focus()
    await user.keyboard(' ')
    await waitFor(() => {
      expect(patches(calls)).toEqual([body])
    })
    expect(toggle()).toHaveAttribute('aria-disabled', 'true')
    expect(toggle()).toBeEnabled()
    expect(toggle()).toHaveFocus()
    await user.keyboard(' ')
    expect(patches(calls)).toHaveLength(1)

    release()
    expect(await screen.findByText(done)).toBeInTheDocument()
    await waitFor(() => {
      expect(toggle()).not.toHaveAttribute('aria-disabled')
    })
    expect(toggle()).toHaveFocus()
  })

  it('the department list keeps the focus while it saves, and stays shut until it is in', async () => {
    width()
    const { calls, release } = serveSlowly()
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
    const sheet = await screen.findByRole('dialog')
    const list = (): HTMLElement => within(sheet).getByRole('combobox', { name: 'Department' })

    await user.click(list())
    await user.click(await screen.findByRole('option', { name: 'Ops' }))
    await waitFor(() => {
      expect(patches(calls)).toEqual([{ department: 'ops' }])
    })
    expect(list()).toHaveAttribute('aria-disabled', 'true')
    expect(list()).toBeEnabled()
    expect(list()).toHaveFocus()
    // Meanwhile the list doesn't open, and a typed first letter (Finance's) picks nothing.
    await user.keyboard('{ArrowDown}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await user.keyboard('f')
    expect(patches(calls)).toHaveLength(1)

    release()
    expect(await screen.findByText('Jo Sample is in Ops now.')).toBeInTheDocument()
    await waitFor(() => {
      expect(list()).toHaveTextContent('Ops')
    })
    expect(list()).not.toHaveAttribute('aria-disabled')
    expect(list()).toHaveFocus()
  })

  it('the role list keeps the focus while it saves, and stays shut until it is in', async () => {
    width()
    const { calls, release } = serveSlowly()
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
    const sheet = await screen.findByRole('dialog')
    const role = (): HTMLElement => within(sheet).getByRole('combobox', { name: 'Role' })

    await user.click(role())
    await user.click(await screen.findByRole('option', { name: 'Viewer' }))
    await waitFor(() => {
      expect(patches(calls)).toHaveLength(1)
    })
    expect(patches(calls)[0]).toMatchObject({ role: 'viewer' })
    expect(role()).toHaveAttribute('aria-disabled', 'true')
    expect(role()).toBeEnabled()
    expect(role()).toHaveFocus()
    // Meanwhile the list doesn't open, and a typed first letter (Admin's) picks nothing.
    await user.keyboard('{ArrowDown}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await user.keyboard('a')
    expect(patches(calls)).toHaveLength(1)

    release()
    expect(await screen.findByText('Jo Sample is Viewer now.')).toBeInTheDocument()
    await waitFor(() => {
      expect(role()).toHaveTextContent('Viewer')
    })
    expect(role()).not.toHaveAttribute('aria-disabled')
    expect(role()).toHaveFocus()
    // Once it's in, the same key opens the list.
    await user.keyboard('{ArrowDown}')
    expect(await screen.findByRole('listbox')).toBeInTheDocument()
  })

  it.each([
    [
      'Username',
      'jo.sample',
      { username: 'jo.sample' },
      'Jo Sample signs in as jo.sample now. Tell them.',
    ],
    [
      'Position',
      'Sales Director',
      { position: 'Sales Director' },
      "Jo Sample's position is Sales Director.",
    ],
  ])(
    'the Save by %s keeps the focus while it saves, and after',
    async (label, typed, body, done) => {
      width()
      const { calls, release } = serveSlowly()
      const { user } = renderWithProviders(<AdminPeopleTab />)
      await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
      const sheet = await screen.findByRole('dialog')
      const field = within(sheet).getByLabelText(label)
      const form = field.closest('form')
      if (!form) throw new Error(`${label} has no form`)
      const save = (): HTMLElement => within(form).getByRole('button', { name: 'Save' })

      // Nothing to save yet: marked as off, and a press sends nothing.
      expect(save()).toHaveAttribute('aria-disabled', 'true')
      await user.click(save())
      expect(patches(calls)).toEqual([])

      await user.type(field, typed)
      expect(save()).not.toHaveAttribute('aria-disabled')
      await user.click(save())
      await waitFor(() => {
        expect(patches(calls)).toEqual([body])
      })
      expect(save()).toHaveAttribute('aria-disabled', 'true')
      expect(save()).toBeEnabled()
      expect(save()).toHaveFocus()
      await user.click(save())
      expect(patches(calls)).toHaveLength(1)

      release()
      expect(await screen.findByText(done)).toBeInTheDocument()
      expect(save()).toBeEnabled()
      expect(save()).toHaveFocus()
    },
  )
})
