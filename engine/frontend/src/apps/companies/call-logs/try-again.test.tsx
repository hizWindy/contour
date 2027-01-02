/**
 * Call logs' Try again tab (PLAN-V41 T3-1, choices 31 to 33): the second of four tabs, two groups,
 * the four buttons, what a row says once its task is made (T3-9), Stop trying with its Undo, the
 * keys, and every state. Against a small server that keeps the list between requests. Made-up names
 * only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { TryAgain, TryAgainItem } from '@/api/hooks/try-again'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions } from '@/api/types'
import type { TaskDraft } from '@/apps/assistant/card/draft'
import { write } from '@/apps/assistant/card/fixtures'
import { sendDraft } from '@/apps/assistant/card/send'
import { closeCard, openedCard } from '@/apps/assistant/card/store'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import CallLogsPage from './index'
import {
  IN_PERTH,
  manyPeople,
  NOT_LINKED,
  NOW,
  PEOPLE,
  person,
  SWITCHBOARD,
  TRY_AN_EMAIL,
  tryAgain,
} from './try-again-fixtures'

const API = '/api/v1/companies'
const LIST = `${API}/try-again`
const STOPS = `${LIST}/stops`
const STOP_ID = '0f3c9a2e-5555-6666-7777-888888888888'

const OPTIONS: CallNoteOptions = {
  enabled: true,
  ai_enabled: true,
  sending_ready: true,
  waiting_for: null,
  outcomes: ['Connected', 'No answer', 'Left voicemail', 'Busy'],
  fields: [],
  soft_seconds: 180,
  max_chars: 6000,
  voice_tool: 'browser_service',
}

const ALL_TICKS = ['companies.companies', 'companies.call_logs', 'companies.call_prep']

function signedIn(role: 'staff' | 'viewer' = 'staff', features: string[] = ALL_TICKS): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'sam@example.test',
      username: 'sam',
      name: 'Sam',
      position: null,
      role,
      apps: ['companies'],
      features,
    },
  }
}

interface Server {
  people: TryAgainItem[]
  /** The whole answer, in place of a page of `people`. */
  answer: TryAgain | null
  /** The list answers 500. */
  listFails: boolean
  /** What Stop trying does: answer, refuse, or wait until `release()`. */
  stop: 'ok' | 'fail' | 'wait'
  /** What its Undo does. */
  undo: 'ok' | 'fail'
  release: () => void
  calls: Call[]
}

function problem(status: number, title: string, detail: string): Response {
  return Response.json({ title, detail, status, code: 'test_problem' }, { status })
}

/** The list, and who was taken off it, kept between requests, as the server keeps them. */
function serve(changes: Partial<Omit<Server, 'calls' | 'release'>> = {}): Server {
  const server: Server = {
    people: [...PEOPLE],
    answer: null,
    listFails: false,
    stop: 'ok',
    undo: 'ok',
    release: () => undefined,
    calls: [],
    ...changes,
  }
  let stopped: { item: TryAgainItem; place: number } | null = null
  let before = server.people
  const nothing = { total: 0, items: [] }
  const answers: Record<string, unknown> = {
    [`${API}/call-notes/options`]: OPTIONS,
    [`${API}/call-notes/summary`]: { to_confirm: 2, needs_look: 0, logged_today: 0 },
    [`${API}/201`]: () => problem(404, 'Not found', 'Not in this test.'),
    [LIST]: (call: Call) => {
      if (server.listFails) return problem(500, 'Server error', 'It broke.')
      if (server.answer) return Response.json(server.answer)
      const query = new URLSearchParams(call.search)
      const limit = Number(query.get('limit'))
      const offset = Number(query.get('offset'))
      return Response.json(tryAgain(server.people, { limit, offset }))
    },
    [STOPS]: (call: Call) => {
      if (server.stop === 'fail') return problem(503, 'Not now', 'Try again in a minute.')
      const body = call.body as { contact_id?: string; company_key?: string }
      const place = server.people.findIndex(
        (item) =>
          item.contact_id === (body.contact_id ?? null) || item.company_key === body.company_key,
      )
      const item = server.people[place]
      if (item) {
        stopped = { item, place }
        server.people = server.people.filter((one) => one !== item)
      }
      return Response.json({ id: STOP_ID }, { status: 201 })
    },
    [`${STOPS}/${STOP_ID}`]: () => {
      if (server.undo === 'fail') return problem(503, 'Not now', 'Try again in a minute.')
      if (stopped) {
        server.people = [
          ...server.people.slice(0, stopped.place),
          stopped.item,
          ...server.people.slice(stopped.place),
        ]
        stopped = null
      }
      return new Response(null, { status: 204 })
    },
    [`${API}/call-notes`]: (call: Call) => {
      if (call.method === 'GET') return Response.json(nothing)
      // A call just logged: the server leaves that person alone for a day.
      const body = call.body as { contact_id: string | null }
      before = server.people
      server.people = server.people.filter((item) => item.contact_id !== body.contact_id)
      return Response.json({ id: 'n1', status: 'sorting' }, { status: 201 })
    },
    [`${API}/call-notes/n1`]: () => {
      server.people = before
      return new Response(null, { status: 204 })
    },
  }
  server.calls = mockApi(answers)
  if (server.stop === 'wait') {
    // Holds Stop trying's answer until the test lets it go.
    const answer = globalThis.fetch
    const held = new Promise<void>((resolve) => {
      server.release = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        if (request.method === 'POST' && new URL(request.url).pathname === STOPS) await held
        return answer(request)
      }),
    )
  }
  return server
}

function renderTab(signIn: SignIn = signedIn(), route = '/assistant/call-logs?tab=try-again') {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return renderWithProviders(<CallLogsPage />, { route, queryClient })
}

function asked(server: Server, method: string, path: string): Call[] {
  return server.calls.filter((call) => call.method === method && call.path === path)
}

/** The rows under a group's title, by who they are. */
function rowsUnder(title: string): string[] {
  const list = screen.getByRole('list', { name: title })
  return within(list)
    .getAllByRole('article')
    .filter((row) => !row.closest('[inert]'))
    .map((row) => row.querySelector('p')?.textContent ?? '')
}

function row(name: string): HTMLElement {
  return screen.getByRole('article', { name })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) })
})

afterEach(() => {
  closeCard()
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
})

describe('the tab', () => {
  it('is the second of four, with how many people there are to ring, whichever tab is open', async () => {
    serve()
    const { user } = renderTab(signedIn(), '/assistant/call-logs')
    expect(await screen.findByRole('tab', { name: 'Try again 4' })).toHaveAttribute(
      'aria-selected',
      'false',
    )
    // Each tab by its name, in the row's order (the counts roll, so their text holds every digit).
    const names = ['To confirm 2', 'Try again 4', 'History', 'Needs a look']
    expect(screen.getAllByRole('tab')).toEqual(
      names.map((name) => screen.getByRole('tab', { name })),
    )
    // They wrap when they don't fit: nothing slides sideways.
    expect(screen.getByRole('tablist')).toHaveClass('flex-wrap')
    expect(screen.getByRole('tablist').className).not.toMatch(/overflow-x-auto/)
    await user.click(screen.getByRole('tab', { name: 'Try again 4' }))
    expect(await screen.findByRole('group', { name: 'Who to ring again' })).toBeInTheDocument()
  })

  it('shows who to ring now first, then another time, each with why and my last call', async () => {
    serve()
    renderTab()
    expect(await screen.findByRole('heading', { name: 'Good time now' })).toBeInTheDocument()
    expect(rowsUnder('Good time now')).toEqual(['Jo Sample, Sample Logistics', 'Sample Labs'])
    expect(rowsUnder('Another time')).toEqual(['Sam, Northwind', 'Priya, Sample Health'])

    const jo = row('Jo Sample, Sample Logistics')
    expect(jo).toHaveTextContent('You tried twice in the afternoon. Try a morning.')
    expect(jo).toHaveTextContent('No answer, Thu 3:10 pm')
    expect(row('Sample Labs')).toHaveTextContent('Reception was closed for the holidays.')
    expect(row('Sam, Northwind')).toHaveTextContent('Mon 3:10 pm (12:10 pm Perth time)')
    // Only the one whose city HubSpot doesn't know says whose clock it goes by.
    expect(screen.getAllByText(/Goes by Melbourne time/)).toHaveLength(1)
    expect(row('Priya, Sample Health')).toHaveTextContent(
      'Goes by Melbourne time, as HubSpot has no city for them.',
    )
    expect(screen.getByText("HubSpot's calls are in up to 6:00 am today.")).toBeInTheDocument()
  })

  it('brings 25 at a time, and the focus goes on to the new ones once Show more has gone', async () => {
    const server = serve({ people: manyPeople(30) })
    const { user } = renderTab()
    expect(await screen.findByRole('tab', { name: 'Try again 30' })).toBeInTheDocument()
    await screen.findByRole('list', { name: 'Good time now' })
    expect(screen.getAllByRole('article')).toHaveLength(25)
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(30)
    })
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
    expect(row('Person 26, Sample Logistics')).toHaveFocus()
    expect(asked(server, 'GET', LIST).map((call) => call.search)).toContain('?limit=25&offset=25')
  })
})

describe('a row’s buttons', () => {
  it('Log a call opens the page’s own panel with the person picked', async () => {
    serve()
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(
      screen.getByRole('button', { name: 'Log a call, Jo Sample, Sample Logistics' }),
    )
    const panel = await screen.findByRole('dialog', { name: 'Log call' })
    expect(panel).toHaveTextContent('Jo Sample, Office manager · Sample Logistics')
    // It is known who the call was with, so it isn't asked.
    expect(within(panel).queryByText('Who was the call with?')).toBeNull()
  })

  it('a call that named nobody asks who it was with, and with no company it starts at the list', async () => {
    serve({
      people: [SWITCHBOARD, person({ key: 'contact:509', company_key: null, company_name: null })],
    })
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(screen.getByRole('button', { name: 'Log a call, Sample Labs' }))
    expect(await screen.findByText('Who was the call with?')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    // No company: no Prep for them either.
    const nowhere = row('Jo Sample')
    expect(within(nowhere).queryByRole('link')).toBeNull()
    await user.click(within(nowhere).getByRole('button', { name: 'Log a call, Jo Sample' }))
    expect(await screen.findByText('Which company was the call with?')).toBeInTheDocument()
  })

  it('Prep opens call prep, for someone who may use it', async () => {
    serve()
    const { unmount } = renderTab()
    expect(
      await screen.findByRole('link', { name: 'Prep, Jo Sample, Sample Logistics' }),
    ).toHaveAttribute('href', '/companies/201?prep=1')
    unmount()

    serve()
    renderTab(signedIn('staff', ['companies.companies', 'companies.call_logs']))
    await screen.findByRole('list', { name: 'Good time now' })
    expect(screen.queryByRole('link', { name: /^Prep/ })).toBeNull()
  })

  it('Later opens the app’s own task card, filled in', async () => {
    serve()
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(screen.getByRole('button', { name: 'Later, Jo Sample, Sample Logistics' }))
    expect(openedCard()).toMatchObject({
      kind: 'draft',
      draft: {
        action: 'task',
        kind: 'call',
        subject: 'Follow up with Jo Sample',
        due: '2027-01-06',
        company: { found: { key: '201', name: 'Sample Logistics' } },
        by: '11111111-2222-3333-4444-555555555555',
      },
    })
  })

  it('after six tries the first button makes an email task, and there is no Log a call', async () => {
    serve()
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Another time' })
    const priya = row('Priya, Sample Health')
    expect(priya).toHaveTextContent('6 tries, no answer. Try an email.')
    expect(
      within(priya)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual([
      'Add email task, Priya, Sample Health',
      'Later, Priya, Sample Health',
      'Stop trying, Priya, Sample Health',
    ])
    await user.click(within(priya).getByRole('button', { name: /^Add email task/ }))
    expect(openedCard()).toMatchObject({ draft: { kind: 'email', subject: 'Email Priya' } })
  })

  it('a company that isn’t in HubSpot yet has no task to make: Log a call, and no Later', async () => {
    serve({ people: [{ ...TRY_AN_EMAIL, company_key: 'lead:12' }] })
    renderTab()
    await screen.findByRole('list', { name: 'Another time' })
    const priya = row('Priya, Sample Health')
    expect(within(priya).getByRole('button', { name: /^Log a call/ })).toBeInTheDocument()
    expect(within(priya).queryByRole('button', { name: /^(Later|Add email task)/ })).toBeNull()
  })

  it('a Viewer reads the list, and has no buttons', async () => {
    serve()
    renderTab(signedIn('viewer'))
    await screen.findByRole('list', { name: 'Good time now' })
    const list = screen.getByRole('group', { name: 'Who to ring again' })
    expect(within(list).getAllByRole('article')).toHaveLength(4)
    expect(within(list).queryByRole('button')).toBeNull()
    expect(within(list).queryByRole('link')).toBeNull()
  })
})

describe('once a task is made from a row (PLAN-V41 T3-9)', () => {
  const TASKS = `${API}/assistant/tasks`
  const LABS = 'Sample Labs'

  /** The page, with one person nobody has a task for yet: what is kept lasts for the whole file. */
  function open(id: string, changes: Partial<TryAgainItem> = {}, signIn?: SignIn) {
    const server = serve({
      people: [
        person({ key: `contact:${id}`, contact_id: id, person_name: 'Priya', ...changes }),
        SWITCHBOARD,
      ],
    })
    return { server, ...renderTab(signIn) }
  }

  /** The card's own send, as its 5 seconds end, with what the person changed on the card. */
  async function sendCard(changes: Partial<TaskDraft>, status: 'done' | 'failed' = 'done') {
    const card = openedCard()
    if (card?.kind !== 'draft' || card.draft.action !== 'task') throw new Error('No task card')
    const draft = { ...card.draft, ...changes }
    const calls = mockApi({ [TASKS]: write({ status }) })
    await act(async () => {
      await sendDraft(draft, {
        client: createTestQueryClient(),
        today: '2027-01-05',
        reopen: vi.fn(),
        go: vi.fn(),
      })
    })
    closeCard()
    return calls
  }

  it('Later: the row says so, with the day the card had, and Later can still be pressed', async () => {
    const { user, unmount } = open('601')
    const priya = await screen.findByRole('article', { name: 'Priya, Sample Logistics' })
    await user.click(within(priya).getByRole('button', { name: /^Later/ }))
    expect(screen.queryByText(/^Task added, due/)).toBeNull()

    const calls = await sendCard({ when: 'fri' })
    expect(within(priya).getByText('Task added, due Fri 8 Jan')).toBeInTheDocument()
    expect(row(LABS)).not.toHaveTextContent('Task added')
    // HubSpot gets the task as before: which row it was made from is ours.
    expect(JSON.stringify(calls[0]?.body)).toContain('2027-01-08')
    expect(JSON.stringify(calls[0]?.body)).not.toContain('contact:601')

    // A second one may be meant. The row then says the newest day.
    await user.click(within(priya).getByRole('button', { name: /^Later/ }))
    await sendCard({ when: '12 jan' })
    expect(within(priya).getByText('Task added, due Tue 12 Jan')).toBeInTheDocument()

    // Still there after a look at another page.
    unmount()
    open('601')
    expect(await screen.findByText('Task added, due Tue 12 Jan')).toBeInTheDocument()
  })

  it('Add email task says so too', async () => {
    const { user } = open('602', {
      suggestion: 'email',
      words: '6 tries, no answer. Try an email.',
    })
    await user.click(await screen.findByRole('button', { name: /^Add email task/ }))
    await sendCard({})
    expect(screen.getByText('Task added, due Wed 6 Jan')).toBeInTheDocument()
  })

  it('says nothing when HubSpot didn’t take it', async () => {
    const { user } = open('603')
    await user.click(await screen.findByRole('button', { name: /^Later, Priya/ }))
    await sendCard({}, 'failed')
    expect(screen.queryByText(/^Task added, due/)).toBeNull()
  })

  it('is for the person who made it: the next one to sign in here sees none of it', async () => {
    const { user, unmount } = open('604')
    await user.click(await screen.findByRole('button', { name: /^Later, Priya/ }))
    await sendCard({})
    expect(screen.getByText('Task added, due Wed 6 Jan')).toBeInTheDocument()
    unmount()

    const other = signedIn()
    if (other.state !== 'signed_in') throw new Error('Not signed in')
    open(
      '604',
      {},
      { ...other, user: { ...other.user, id: '99999999-2222-3333-4444-555555555555' } },
    )
    await screen.findByRole('article', { name: 'Priya, Sample Logistics' })
    expect(screen.queryByText(/^Task added, due/)).toBeNull()
  })
})

describe('Stop trying', () => {
  it('takes the person off at once with Undo, and Undo puts them back where they were', async () => {
    const server = serve()
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(
      screen.getByRole('button', { name: 'Stop trying, Jo Sample, Sample Logistics' }),
    )
    expect(rowsUnder('Good time now')).toEqual(['Sample Labs'])
    expect(screen.getByRole('tab', { name: 'Try again 3' })).toBeInTheDocument()
    // The focus goes on to the next person, never to the top of the page.
    expect(row('Sample Labs')).toHaveFocus()
    expect(await screen.findByText('Stopped trying Jo Sample.')).toBeInTheDocument()
    await waitFor(() => {
      expect(asked(server, 'POST', STOPS).map((call) => call.body)).toEqual([{ contact_id: '501' }])
    })

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(rowsUnder('Good time now')).toEqual(['Jo Sample, Sample Logistics', 'Sample Labs'])
    expect(screen.getByRole('tab', { name: 'Try again 4' })).toBeInTheDocument()
    expect(await screen.findByText('Undone. Jo Sample is back on the list.')).toBeInTheDocument()
    await waitFor(() => {
      expect(asked(server, 'DELETE', `${STOPS}/${STOP_ID}`)).toHaveLength(1)
    })
    expect(rowsUnder('Good time now')).toEqual(['Jo Sample, Sample Logistics', 'Sample Labs'])
    // Back on their row, never at the top of the page with the message's button.
    expect(row('Jo Sample, Sample Logistics')).toHaveFocus()
  })

  it('names the company for a call that named nobody', async () => {
    const server = serve()
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(screen.getByRole('button', { name: 'Stop trying, Sample Labs' }))
    expect(await screen.findByText('Stopped trying Sample Labs.')).toBeInTheDocument()
    await waitFor(() => {
      expect(asked(server, 'POST', STOPS).map((call) => call.body)).toEqual([
        { company_key: '202' },
      ])
    })
  })

  it('an Undo pressed before the server has answered waits for the answer', async () => {
    const server = serve({ stop: 'wait' })
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(
      screen.getByRole('button', { name: 'Stop trying, Jo Sample, Sample Logistics' }),
    )
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(rowsUnder('Good time now')).toEqual(['Jo Sample, Sample Logistics', 'Sample Labs'])
    expect(asked(server, 'DELETE', `${STOPS}/${STOP_ID}`)).toHaveLength(0)
    server.release()
    await waitFor(() => {
      expect(asked(server, 'DELETE', `${STOPS}/${STOP_ID}`)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(rowsUnder('Good time now')).toEqual(['Jo Sample, Sample Logistics', 'Sample Labs'])
    })
  })

  it('the server says no: they are back where they were, and a toast says why', async () => {
    serve({ stop: 'fail' })
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(
      screen.getByRole('button', { name: 'Stop trying, Jo Sample, Sample Logistics' }),
    )
    expect(
      await screen.findByText('Not saved. Jo Sample is still on the list.'),
    ).toBeInTheDocument()
    expect(rowsUnder('Good time now')).toEqual(['Jo Sample, Sample Logistics', 'Sample Labs'])
    expect(screen.getByRole('tab', { name: 'Try again 4' })).toBeInTheDocument()
  })

  it('an Undo the server refuses takes them off again, and says so', async () => {
    const server = serve({ undo: 'fail' })
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(
      screen.getByRole('button', { name: 'Stop trying, Jo Sample, Sample Logistics' }),
    )
    await waitFor(() => {
      expect(asked(server, 'POST', STOPS)).toHaveLength(1)
    })
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(
      await screen.findByText('Not undone. Jo Sample is still off the list.'),
    ).toBeInTheDocument()
    expect(rowsUnder('Good time now')).toEqual(['Sample Labs'])
  })

  it('the last one off leaves "Nobody to try again.", with the focus on it', async () => {
    serve({ people: [person()] })
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(
      screen.getByRole('button', { name: 'Stop trying, Jo Sample, Sample Logistics' }),
    )
    const heading = await screen.findByRole('heading', { name: 'Nobody to try again.' })
    expect(heading.closest('[data-slot="try-again-empty"]')).toHaveFocus()
    // No count beside a tab with nobody on it.
    expect(screen.getByRole('tab', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('the keys', () => {
  it('J and K move, and Enter presses the row’s first button', async () => {
    serve()
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.keyboard('j')
    expect(row('Jo Sample, Sample Logistics')).toHaveFocus()
    await user.keyboard('jjj')
    expect(row('Priya, Sample Health')).toHaveFocus()
    expect(row('Priya, Sample Health')).toHaveAttribute('aria-current', 'true')
    await user.keyboard('{Enter}')
    expect(openedCard()).toMatchObject({ draft: { kind: 'email' } })
    await user.keyboard('k')
    expect(row('Sam, Northwind')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('dialog', { name: 'Log call' })).toHaveTextContent(
      'Sam · Northwind',
    )
  })

  it('Esc on Log call puts the focus back on its row', async () => {
    serve()
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(screen.getByRole('button', { name: 'Log a call, Sam, Northwind' }))
    await screen.findByRole('dialog', { name: 'Log call' })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(row('Sam, Northwind')).toHaveFocus()
    })
  })

  it('once a call is logged the focus goes on to the next person, and its Undo brings it back', async () => {
    const server = serve()
    const { user } = renderTab()
    await screen.findByRole('list', { name: 'Good time now' })
    await user.click(
      screen.getByRole('button', { name: 'Log a call, Jo Sample, Sample Logistics' }),
    )
    const panel = await screen.findByRole('dialog', { name: 'Log call' })
    await user.type(within(panel).getByRole('textbox'), 'No answer again.')
    await user.click(within(panel).getByRole('button', { name: 'Save and next' }))
    await waitFor(() => {
      expect(rowsUnder('Good time now')).toEqual(['Sample Labs'])
    })
    expect(asked(server, 'POST', `${API}/call-notes`).map((call) => call.body)).toMatchObject([
      { company_key: '201', contact_id: '501', text: 'No answer again.' },
    ])
    expect(screen.getByRole('tab', { name: 'Try again 3' })).toBeInTheDocument()
    await waitFor(() => {
      expect(row('Sample Labs')).toHaveFocus()
    })

    // Undo deletes the call, so the person is back once the list is read again: on to their row.
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(rowsUnder('Good time now')).toEqual(['Jo Sample, Sample Logistics', 'Sample Labs'])
    })
    expect(asked(server, 'DELETE', `${API}/call-notes/n1`)).toHaveLength(1)
    await waitFor(() => {
      expect(row('Jo Sample, Sample Logistics')).toHaveFocus()
    })
  })
})

describe('every state', () => {
  it.each([
    [
      'an account with no HubSpot user linked: the server’s own sentence',
      NOT_LINKED,
      'Nobody to try again.',
      NOT_LINKED.sentence ?? '',
    ],
    [
      'a weekend: nobody, and why',
      tryAgain([], { weekend: true }),
      "It's the weekend.",
      'This list shows nobody on a Saturday or a Sunday. Look again on Monday.',
    ],
    [
      'nobody',
      tryAgain([]),
      'Nobody to try again.',
      "Someone who doesn't answer shows here once it's time to ring them again.",
    ],
  ])('%s', async (_, answer, title, description) => {
    serve({ answer })
    renderTab()
    expect(await screen.findByRole('heading', { name: title })).toHaveClass('font-serif')
    expect(screen.getByText(description)).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Try again' })).toBeInTheDocument()
  })

  it('says when the list couldn’t be loaded, and the other tabs still work', async () => {
    const server = serve({ listFails: true })
    const { user } = renderTab()
    expect(await screen.findByText("Who to ring again couldn't be loaded.")).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'To confirm 2' })).toBeInTheDocument()
    server.listFails = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('list', { name: 'Good time now' })).toBeInTheDocument()
  })

  it('with nobody good to ring now, there is only "Another time"', async () => {
    serve({ people: [IN_PERTH] })
    renderTab()
    expect(await screen.findByRole('heading', { name: 'Another time' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Good time now' })).toBeNull()
  })
})
