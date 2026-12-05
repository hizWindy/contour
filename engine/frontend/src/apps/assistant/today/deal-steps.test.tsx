/**
 * Today's Deals part (PLAN-V29 T5-6, choice 37) against a fake server, at a laptop's width
 * (1440px) and a phone's (390px): it keeps "Deals that need a nudge", and adds each deal's top
 * check and one action, red first, with Make it a task, Open deal and Not now. Not now hides a
 * line at once, with Undo. J, K, Enter, L and V work on the new lines. Made-up names only:
 * Northwind Pty Ltd, Vitera Pty Ltd, Sample Logistics Pty Ltd.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions, Today, TodayDealStep } from '@/api/types'
import { mockApi, type Answer, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { CLOCK, write } from '../card/fixtures'
import { onScreen, showOnScreen } from '../voice/on-screen'
import { amberStep, deal, NORTHWIND, step, TEST_DAY, TEST_NOW, today } from './fixtures'
import TodayPage from './index'

const TODAY = '/api/v1/companies/assistant/today'
const OPTIONS = '/api/v1/companies/call-notes/options'
const TASKS = '/api/v1/companies/assistant/tasks'
const TASK_PREVIEW = `${TASKS}/preview`

function notNowPath(dealId: string): string {
  return `${TODAY}/deals/${dealId}/not-now`
}

function options(): CallNoteOptions {
  return {
    enabled: true,
    ai_enabled: true,
    sending_ready: true,
    waiting_for: null,
    outcomes: ['Connected', 'No answer'],
    fields: [],
    soft_seconds: 180,
    max_chars: 6000,
    voice_tool: 'browser_service',
  }
}

/** Jo Sample, with the Assistant's ticks and the Deals tick. */
const JO = {
  id: '11111111-2222-3333-4444-555555555555',
  email: 'jo@example.test',
  username: 'jo',
  name: 'Jo Sample',
  position: null,
  apps: ['companies'],
  features: ['companies.call_logs', 'companies.meetings', 'companies.deals'],
}

/** A Viewer with the Deals tick: the server sends them no lines, but none of theirs may change. */
const VIEWER: SignIn = { state: 'signed_in', user: { ...JO, role: 'viewer' } }

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function refusal(status: number, code: string, title: string, detail: string): Response {
  return Response.json({ title, status, detail, code }, { status })
}

/**
 * The server's Today with my deals' lines, which remembers a Not now and its Undo, so reading Today
 * again after a Not now leaves the line out.
 */
function lineServer(steps: TodayDealStep[] = [step(), amberStep()], change: Partial<Today> = {}) {
  const hidden = new Set<string>()
  const answer: Answer = () =>
    Response.json(
      today({ deal_steps: steps.filter((one) => !hidden.has(one.id)), deals: [deal()], ...change }),
    )
  const more: Record<string, unknown> = Object.fromEntries(
    steps.map((one) => [
      notNowPath(one.id),
      (call: Call) => {
        if (call.method === 'POST') {
          hidden.add(one.id)
          return Response.json({ deal_id: one.id, hidden_until: '2026-11-26T09:00:00+11:00' })
        }
        hidden.delete(one.id)
        return new Response(null, { status: 204 })
      },
    ]),
  )
  return { answer, more, hidden }
}

interface Open {
  answer?: Today | Answer
  more?: Record<string, unknown>
  signIn?: SignIn
}

function openToday({ answer = today(), more = {}, signIn = { state: 'off' } }: Open = {}) {
  const calls = mockApi({ [TODAY]: answer, [OPTIONS]: options(), ...more })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <TodayPage />
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
  const sent = (method: string, path: string): Call[] =>
    calls.filter((call) => call.method === method && call.path === path)
  return { calls, sent, ...view }
}

async function dealsPart() {
  return within(await screen.findByRole('region', { name: 'Deals that need a nudge' }))
}

/** A line, by its action and its company: how a screen reader hears it. */
const RED_LINE = 'Call the CFO: not contacted for 3 months Northwind Pty Ltd'
const AMBER_LINE = 'Agree a next step and its date Vitera Pty Ltd'
const NUDGE = 'Sample Logistics Pty Ltd Stage 2 fitout'

function article(name: string): HTMLElement {
  return screen.getByRole('article', { name })
}

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
  showOnScreen(null)
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])("Today's Deals part, on %s", (_width, size) => {
  it("keeps its nudges, and adds each deal's top check and one action, red first", async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    openToday({ answer: today({ deal_steps: [step(), amberStep()] }) })
    const part = await dealsPart()
    // The lines first, red first, then the deals that need a nudge.
    expect(part.getAllByRole('article').map((row) => row.getAttribute('data-row'))).toEqual([
      'step:501',
      'step:502',
      'deal:d1',
    ])
    const red = article(RED_LINE)
    expect(within(red).getByText('Northwind Pty Ltd')).toBeInTheDocument()
    expect(within(red).getByText('· Northwind fitout · Qualified Deal')).toBeInTheDocument()
    expect(within(red).getByText('Off track')).toHaveAttribute('data-rating', 'red')
    expect(within(red).getByText('Not contacted for 3 months: the CFO')).toBeInTheDocument()
    // Its three buttons, each naming its deal for a screen reader.
    const context = ': Northwind Pty Ltd, Northwind fitout'
    expect(
      within(red).getByRole('button', { name: `Make it a task${context}` }),
    ).toBeInTheDocument()
    expect(within(red).getByRole('link', { name: `Open deal${context}` })).toHaveAttribute(
      'href',
      '/deals/501',
    )
    const notNow = within(red).getByRole('button', { name: `Not now${context}` })
    // A finger gets the bigger buttons.
    expect(notNow).toHaveClass('touch:h-11')
    const amber = article(AMBER_LINE)
    expect(within(amber).getByText('Needs a look')).toHaveAttribute('data-rating', 'amber')
    expect(within(amber).getByText('No next step')).toBeInTheDocument()
    // The nudge stays as it was.
    const nudge = article(NUDGE)
    expect(within(nudge).getByText('Close date passed, 12 Nov')).toBeInTheDocument()
    expect(within(nudge).getByRole('link', { name: /^Open: / })).toHaveAttribute(
      'href',
      '/companies/201',
    )
  })

  it("doesn't nudge a deal that has a line of its own (TBC); the other nudges stay", async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    openToday({
      answer: today({
        deal_steps: [step()],
        deals: [
          deal({
            id: '501',
            name: 'Northwind fitout',
            company: NORTHWIND,
            why: 'Close date passed, 12 Nov',
          }),
          deal(),
        ],
        deals_more: 2,
      }),
    })
    const part = await dealsPart()
    expect(part.getAllByRole('article').map((row) => row.getAttribute('data-row'))).toEqual([
      'step:501',
      'deal:d1',
    ])
    expect(part.getByText('And 2 more deals that need a nudge.')).toBeInTheDocument()
  })

  it('without lines the part is as it was, and empty it says so', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const { unmount } = openToday()
    const part = await dealsPart()
    expect(part.getAllByRole('article').map((row) => row.getAttribute('data-row'))).toEqual([
      'deal:d1',
    ])
    unmount()
    openToday({ answer: today({ parts: ['deals'], deals: [], deal_steps: [] }) })
    expect(await screen.findByRole('heading', { name: 'Nothing due today.' })).toBeInTheDocument()
  })

  it('a day with only lines is not empty', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    openToday({ answer: today({ parts: ['deals'], deals: [], deal_steps: [step()] }) })
    await dealsPart()
    expect(article(RED_LINE)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Nothing due today.' })).toBeNull()
  })

  it('J and K move through the lines too, Enter opens the deal, and V uses its company', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const { user } = openToday({
      answer: today({ parts: ['deals'], deal_steps: [step(), amberStep()] }),
    })
    await dealsPart()
    await user.keyboard('j')
    const red = article(RED_LINE)
    expect(red).toHaveAttribute('aria-current', 'true')
    expect(red).toHaveFocus()
    expect(onScreen()).toEqual({ onPage: { company_key: '301' }, names: ['Northwind Pty Ltd'] })
    await user.keyboard('j')
    expect(article(AMBER_LINE)).toHaveAttribute('aria-current', 'true')
    await user.keyboard('j')
    expect(article(NUDGE)).toHaveAttribute('aria-current', 'true')
    await user.keyboard('k')
    await user.keyboard('k')
    expect(red).toHaveAttribute('aria-current', 'true')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent('/deals/501')
  })

  it("L logs a call with the line's company", async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const { user } = openToday({ answer: today({ parts: ['deals'], deal_steps: [step()] }) })
    await dealsPart()
    await user.keyboard('j')
    await user.keyboard('l')
    const panel = await screen.findByRole('dialog', {}, { timeout: 5000 })
    expect(within(panel).getAllByText(/Northwind Pty Ltd/).length).toBeGreaterThan(0)
  })

  it('Not now hides the line at once, with Undo, and Undo shows it again', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const server = lineServer()
    const { sent, user } = openToday({ answer: server.answer, more: server.more })
    await dealsPart()
    const leaving = article(RED_LINE)
    await user.click(within(leaving).getByRole('button', { name: /^Not now: Northwind/ }))
    // It leaves at once: out of the keys' and a screen reader's reach while it fades, then gone.
    await waitFor(() => {
      expect(leaving.closest('[inert]')).not.toBeNull()
    })
    await waitFor(
      () => {
        expect(screen.queryByRole('article', { name: RED_LINE })).toBeNull()
      },
      { timeout: 5000 },
    )
    expect(await screen.findByText('Step hidden for 7 days: Northwind fitout')).toBeInTheDocument()
    await waitFor(() => {
      expect(sent('POST', notNowPath('501'))).toHaveLength(1)
    })
    // Today is read again, and the server leaves it out.
    await waitFor(() => {
      expect(sent('GET', TODAY).length).toBeGreaterThan(1)
    })
    expect(screen.queryByRole('article', { name: RED_LINE })).toBeNull()
    expect(article(AMBER_LINE)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('article', { name: RED_LINE })).toBeInTheDocument()
    await waitFor(() => {
      expect(sent('DELETE', notNowPath('501'))).toHaveLength(1)
    })
    expect(await screen.findByText('Step back on Today: Northwind fitout')).toBeInTheDocument()
    expect(server.hidden.has('501')).toBe(false)
  })

  it('a Not now the server refuses brings the line back, and says why in its words', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const { user } = openToday({
      answer: today({ deal_steps: [step()] }),
      more: {
        [notNowPath('501')]: () =>
          refusal(
            403,
            'viewer_read_only',
            'View only',
            'Viewers can look but not change things. Ask the Platform admin if you need more.',
          ),
      },
    })
    await dealsPart()
    await user.click(within(article(RED_LINE)).getByRole('button', { name: /^Not now: Northwind/ }))
    expect(await screen.findByText('The step is still on Today')).toBeInTheDocument()
    expect(
      screen.getByText(
        'View only. Viewers can look but not change things. Ask the Platform admin if you need more.',
      ),
    ).toBeInTheDocument()
    expect(await screen.findByRole('article', { name: RED_LINE })).toBeInTheDocument()
  })

  it('a deal gone from our copy stays off, Today is read again, and the toast says so', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const gone =
      'This deal is no longer in our HubSpot copy. Sync with HubSpot, then open the deal again.'
    const { sent, user } = openToday({
      answer: today({ deal_steps: [step()] }),
      more: {
        [notNowPath('501')]: () => refusal(404, 'deal_not_found', "We can't find that deal", gone),
      },
    })
    await dealsPart()
    await user.click(within(article(RED_LINE)).getByRole('button', { name: /^Not now: Northwind/ }))
    expect(await screen.findByText("We can't find that deal")).toBeInTheDocument()
    expect(screen.getByText(gone)).toBeInTheDocument()
    await waitFor(() => {
      expect(sent('GET', TODAY).length).toBeGreaterThan(1)
    })
    expect(screen.queryByText('The step is still on Today')).toBeNull()
  })

  it("Make it a task: the line's action as a call task on the deal, under one key, after the hold", async () => {
    size()
    vi.useFakeTimers({ ...CLOCK, now: TEST_NOW })
    const preview = write({
      hubspot_company_id: NORTHWIND.key,
      subject: 'Call the CFO: not contacted for 3 months',
      plan: {
        ...write().plan,
        company_id: NORTHWIND.key,
        company_name: NORTHWIND.name,
        deal_id: '501',
        tasks: ['Call: Call the CFO: not contacted for 3 months, due Thu 19 Nov, for you'],
      },
    })
    const { sent, user } = openToday({
      answer: today({ deal_steps: [step()] }),
      more: {
        [TASK_PREVIEW]: preview,
        [TASKS]: () => Response.json({ ...preview, status: 'done' }, { status: 201 }),
      },
    })
    await dealsPart()
    await user.click(
      within(article(RED_LINE)).getByRole('button', { name: /^Make it a task: Northwind/ }),
    )
    // Its code loads the first time a line asks for it.
    const dialog = await screen.findByRole(
      'alertdialog',
      { name: 'Add this task in HubSpot?' },
      { timeout: 5000 },
    )
    expect(
      within(dialog).getByText('A call task for you, due today, on the company and this deal.'),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(sent('POST', TASK_PREVIEW)).toHaveLength(1)
    })
    const body = {
      company_key: '301',
      subject: 'Call the CFO: not contacted for 3 months',
      body: 'Not contacted for 3 months: the CFO',
      due: TEST_DAY,
      kind: 'call',
      deal_id: '501',
    }
    const [asked] = sent('POST', TASK_PREVIEW)
    expect(asked?.body).toEqual(body)
    const key = asked?.headers?.get('Idempotency-Key') ?? ''
    expect(key).not.toBe('')
    expect(
      await within(dialog).findByText(
        'Call: Call the CFO: not contacted for 3 months, due Thu 19 Nov, for you',
      ),
    ).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Add the task' }))
    expect(
      within(dialog).getByText('Adding the task in 5 s.', { selector: '[aria-hidden]' }),
    ).toBeVisible()
    expect(sent('POST', TASKS)).toHaveLength(0)
    const reads = sent('GET', TODAY).length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    await waitFor(() => {
      expect(sent('POST', TASKS)).toHaveLength(1)
    })
    const [added] = sent('POST', TASKS)
    expect(added?.body).toEqual(body)
    expect(added?.headers?.get('Idempotency-Key')).toBe(key)
    expect(await within(dialog).findByRole('heading', { name: 'Task added' })).toBeInTheDocument()
    // Today is read again: the new task shows in the tasks part.
    await waitFor(() => {
      expect(sent('GET', TODAY).length).toBeGreaterThan(reads)
    })
  })

  it("Esc or Cancel on Make it a task puts the focus back on the line's button (WCAG 2.4.3)", async () => {
    size()
    vi.useFakeTimers({ ...CLOCK, now: TEST_NOW })
    const { user } = openToday({
      answer: today({ deal_steps: [step()] }),
      more: { [TASK_PREVIEW]: write() },
    })
    await dealsPart()
    const button = within(article(RED_LINE)).getByRole('button', {
      name: /^Make it a task: Northwind/,
    })
    // By keyboard, as the browser check did: the button has the focus, and Enter opens the dialog.
    act(() => {
      button.focus()
    })
    await user.keyboard('{Enter}')
    await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' }, { timeout: 5000 })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })

    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('alertdialog', { name: 'Add this task in HubSpot?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
    // The line it came from is the active one, so J and K carry on from there.
    expect(article(RED_LINE)).toHaveAttribute('aria-current', 'true')
  })

  it("while HubSpot can't be written, the task's preview says so, and offers Copy", async () => {
    size()
    vi.useFakeTimers({ ...CLOCK, now: TEST_NOW })
    const waitingFor = "HubSpot can't be changed from Contour yet. Ask your Platform admin."
    const { sent, user } = openToday({
      answer: today({ deal_steps: [step()] }),
      more: { [TASK_PREVIEW]: write({ can_write: false, waiting_for: waitingFor }) },
    })
    await dealsPart()
    await user.click(
      within(article(RED_LINE)).getByRole('button', { name: /^Make it a task: Northwind/ }),
    )
    const dialog = await screen.findByRole(
      'alertdialog',
      { name: 'Add this task in HubSpot?' },
      { timeout: 5000 },
    )
    expect(await within(dialog).findByText(waitingFor)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add the task' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Copy the task' }))
    expect(await navigator.clipboard.readText()).toBe(
      'Call the CFO: not contacted for 3 months\n\nNot contacted for 3 months: the CFO',
    )
    expect(sent('POST', TASKS)).toHaveLength(0)
  })

  it('an account with no HubSpot user is never offered a task, which HubSpot would refuse', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    // The server leaves the Deals part out for them (PLAN-V23 choice 16): this is the guard.
    const noUser: SignIn = { state: 'signed_in', user: { ...JO, role: 'staff', hubspot: 'none' } }
    openToday({ signIn: noUser, answer: today({ deal_steps: [step()] }) })
    await dealsPart()
    const red = article(RED_LINE)
    expect(within(red).queryByRole('button', { name: /^Make it a task/ })).toBeNull()
    expect(within(red).getByRole('link', { name: /^Open deal/ })).toBeInTheDocument()
    expect(within(red).getByRole('button', { name: /^Not now/ })).toBeInTheDocument()
  })

  it('a Viewer sees the lines, and Open deal, but no Make it a task or Not now', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    openToday({ signIn: VIEWER, answer: today({ deal_steps: [step()] }) })
    await dealsPart()
    const red = article(RED_LINE)
    expect(within(red).getByRole('link', { name: /^Open deal/ })).toBeInTheDocument()
    expect(within(red).queryByRole('button', { name: /^Make it a task/ })).toBeNull()
    expect(within(red).queryByRole('button', { name: /^Not now/ })).toBeNull()
  })
})
