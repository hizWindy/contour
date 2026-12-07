/**
 * Edit person's line on their Outlook calendar (PLAN-V35 T6-2, choice 40): who is connected, since
 * when, and the admin's Disconnect, which asks first. The People tab against a fake server that
 * answers as the routes do (`GET` and `DELETE /calendar/connections/{user_id}`). Made-up names
 * only: Jo Sample and Pat Sample.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { Person } from '@/api/hooks'
import type { OutlookConnection } from '@/api/hooks/calendar'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import AdminPeopleTab from './people'

const JO: Person = {
  id: 'aaaaaaaa-2222-3333-4444-555555555555',
  name: 'Jo Sample',
  email: 'jo@example.test',
  username: null,
  position: null,
  role: 'staff',
  apps: ['calendar'],
  features: ['calendar.book'],
  active: true,
  created_at: '2026-12-01T00:00:00Z',
  last_signed_in_at: null,
  hubspot_owner: null,
  hubspot: 'none',
  live_voice: false,
}
const PAT: Person = { ...JO, id: 'bbbbbbbb-2222-3333-4444-555555555555', name: 'Pat Sample' }

const CONNECTED: OutlookConnection = {
  state: 'connected',
  email: 'jo.sample@example.test',
  connected_at: '2026-12-01T02:00:00Z',
  time_zone: 'Australia/Melbourne',
  error: null,
}
const NOT_CONNECTED: OutlookConnection = {
  state: 'not_connected',
  email: null,
  connected_at: null,
  time_zone: null,
  error: null,
}

const pathOf = (person: Person): string => `/api/v1/calendar/connections/${person.id}`

/** The People tab's server, with each person's Outlook connection, or a failure to answer with. */
function serve(
  connections: Record<string, OutlookConnection | (() => Response)>,
  onDelete?: () => Response,
): Call[] {
  const now = { ...connections }
  const answers: Record<string, unknown> = {
    '/api/v1/auth/me': { auth_required: false, user: null, session: null },
    '/api/v1/hubspot/owners': { owners: [] },
    '/api/v1/people': [JO, PAT],
  }
  for (const person of [JO, PAT]) {
    answers[pathOf(person)] = (call: Call) => {
      if (call.method === 'DELETE') {
        if (onDelete) return onDelete()
        now[person.id] = NOT_CONNECTED
        return Response.json(NOT_CONNECTED)
      }
      const answer = now[person.id] ?? NOT_CONNECTED
      return typeof answer === 'function' ? answer() : Response.json(answer)
    }
  }
  return mockApi(answers)
}

async function openEdit(name: string) {
  const view = renderWithProviders(<AdminPeopleTab />)
  await view.user.click(await screen.findByRole('button', { name: `Edit ${name}` }))
  const sheet = await screen.findByRole('dialog')
  const line = within(sheet).getByRole('group', { name: 'Outlook calendar' })
  return { ...view, sheet, line }
}

const deletes = (calls: Call[]): string[] =>
  calls.filter((call) => call.method === 'DELETE').map((call) => call.path)

afterEach(() => {
  toast.dismiss()
})

describe("Edit person's Outlook calendar line", () => {
  it('says who is connected and since when, and Disconnect asks first', async () => {
    const calls = serve({ [JO.id]: CONNECTED })
    const { user, line } = await openEdit('Jo Sample')

    expect(
      await within(line).findByText('Connected as jo.sample@example.test since 1 Dec 2026.'),
    ).toBeInTheDocument()
    await user.click(within(line).getByRole('button', { name: 'Disconnect' }))

    const card = await screen.findByRole('alertdialog', {
      name: "Disconnect Jo Sample's Outlook calendar?",
    })
    expect(card).toHaveTextContent('Contour deletes their saved Microsoft sign-in.')
    expect(card).toHaveTextContent('Meetings already booked stay in Outlook.')
    // Nothing is sent until the admin says so.
    expect(deletes(calls)).toEqual([])

    await user.click(within(card).getByRole('button', { name: 'Disconnect' }))

    expect(
      await screen.findByText("Jo Sample's Outlook calendar is disconnected."),
    ).toBeInTheDocument()
    expect(deletes(calls)).toEqual([pathOf(JO)])
    // The line says so, and Disconnect is gone.
    expect(
      await within(line).findByText('Not connected. They connect from their own profile menu.'),
    ).toBeInTheDocument()
    expect(within(line).queryByRole('button')).toBeNull()
    // The sheet is still open, on the same person.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('sends nothing when the admin cancels', async () => {
    const calls = serve({ [JO.id]: CONNECTED })
    const { user, line } = await openEdit('Jo Sample')

    await user.click(await within(line).findByRole('button', { name: 'Disconnect' }))
    const card = await screen.findByRole('alertdialog')
    await user.click(within(card).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(deletes(calls)).toEqual([])
    expect(within(line).getByText(/^Connected as jo\.sample@example\.test/)).toBeInTheDocument()
  })

  it('disconnects the person being edited, not another', async () => {
    const calls = serve({
      [JO.id]: CONNECTED,
      [PAT.id]: { ...CONNECTED, email: 'pat@example.test' },
    })
    const { user, line } = await openEdit('Pat Sample')

    expect(await within(line).findByText(/^Connected as pat@example\.test/)).toBeInTheDocument()
    await user.click(within(line).getByRole('button', { name: 'Disconnect' }))
    const card = await screen.findByRole('alertdialog', {
      name: "Disconnect Pat Sample's Outlook calendar?",
    })
    await user.click(within(card).getByRole('button', { name: 'Disconnect' }))

    await screen.findByText("Pat Sample's Outlook calendar is disconnected.")
    expect(deletes(calls)).toEqual([pathOf(PAT)])
  })

  it('says why when Disconnect fails, and keeps the person connected', async () => {
    const calls = serve({ [JO.id]: CONNECTED }, () =>
      Response.json(
        {
          title: 'Something went wrong on our side',
          status: 500,
          detail: 'Try again in a minute.',
          code: 'server_error',
        },
        { status: 500, headers: { 'content-type': 'application/problem+json' } },
      ),
    )
    const { user, line } = await openEdit('Jo Sample')

    await user.click(await within(line).findByRole('button', { name: 'Disconnect' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Disconnect' }),
    )

    expect(await screen.findByText('Something went wrong on our side')).toBeInTheDocument()
    expect(deletes(calls)).toEqual([pathOf(JO)])
    expect(within(line).getByText(/^Connected as jo\.sample@example\.test/)).toBeInTheDocument()
    await waitFor(() => {
      expect(within(line).getByRole('button', { name: 'Disconnect' })).toBeEnabled()
    })
  })

  it('says where the person connects when they are not connected, with no button', async () => {
    serve({})
    const { line } = await openEdit('Jo Sample')

    expect(
      await within(line).findByText('Not connected. They connect from their own profile menu.'),
    ).toBeInTheDocument()
    expect(within(line).queryByRole('button')).toBeNull()
  })

  it('says Microsoft refused the saved sign-in, and still lets the admin delete it', async () => {
    serve({ [JO.id]: { ...CONNECTED, state: 'reconnect', error: 'Microsoft refused.' } })
    const { line } = await openEdit('Jo Sample')

    expect(
      await within(line).findByText(
        'Microsoft no longer accepts the saved sign-in for jo.sample@example.test. They need to connect again.',
      ),
    ).toBeInTheDocument()
    expect(within(line).getByRole('button', { name: 'Disconnect' })).toBeEnabled()
  })

  it('says Calendar is not set up yet in the server’s words, with no button', async () => {
    serve({
      [JO.id]: {
        ...NOT_CONNECTED,
        state: 'off',
        error: "Calendar isn't set up yet. An admin needs to add Contour's Microsoft app.",
      },
    })
    const { line } = await openEdit('Jo Sample')

    expect(
      await within(line).findByText(
        "Calendar isn't set up yet. An admin needs to add Contour's Microsoft app.",
      ),
    ).toBeInTheDocument()
    expect(within(line).queryByRole('button')).toBeNull()
  })

  it('keeps its row while it loads, and offers Try again when the read fails', async () => {
    let fail = true
    serve({
      [JO.id]: () =>
        fail
          ? Response.json({ title: 'Not found', status: 404 }, { status: 404 })
          : Response.json(CONNECTED),
    })
    const { user, line } = await openEdit('Jo Sample')

    // Its name and its row are there from the start.
    expect(within(line).getByText('Outlook calendar')).toBeInTheDocument()
    expect(line).toHaveClass('min-h-10')
    expect(await within(line).findByText("This couldn't be loaded.")).toBeInTheDocument()

    fail = false
    await user.click(within(line).getByRole('button', { name: 'Try again: Outlook calendar' }))
    expect(
      await within(line).findByText(/^Connected as jo\.sample@example\.test/),
    ).toBeInTheDocument()
  })

  it('never shows a token: only the address and the date', async () => {
    serve({ [JO.id]: CONNECTED })
    const { line } = await openEdit('Jo Sample')

    await within(line).findByText(/^Connected as/)
    expect(line.textContent).toBe(
      'Outlook calendarConnected as jo.sample@example.test since 1 Dec 2026.Disconnect',
    )
  })
})
