/**
 * The top bar's sign of AI work (PLAN-V31 T2-4, choice 19): what it shows and when it asks the
 * server. A made-up backend answers `GET /ai/work` with what `server.answer` holds at the time,
 * and counts each ask. Made-up names only.
 */
import { act, screen, within } from '@testing-library/react'
import { MutationObserver, type QueryClient } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { AiWorkItem, AiWorkOut } from '@/api/hooks/ai-work'
import { SAMPLE_USER, signInOff, stubAuthBackend } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders, startManualClock } from '@/test/render'
import { AiWorkSign } from './ai-work'
import { AppFrame } from './app-frame'

const WORK = '/api/v1/ai/work'

/** 12:00 pm on Friday 4 Dec 2026 in Melbourne. */
const NOW = new Date('2026-12-04T01:00:00Z')
const minutesAgo = (minutes: number): string =>
  new Date(NOW.getTime() - minutes * 60_000).toISOString()

const REVIEW_ID = '0d5c1f6e-1111-4aaa-8bbb-000000000001'
const PREP_ID = '0d5c1f6e-1111-4aaa-8bbb-000000000002'
const RESEARCH_ID = '0d5c1f6e-1111-4aaa-8bbb-000000000003'
const PRE_READ_ID = '0d5c1f6e-1111-4aaa-8bbb-000000000004'

/** Northwind's deal review, on step 2 of 3, started 2 minutes ago. */
function review(change: Partial<AiWorkItem> = {}): AiWorkItem {
  return {
    kind: 'deal_review',
    id: REVIEW_ID,
    subject: 'Northwind',
    stage: 1,
    steps: 3,
    status: 'running',
    started_at: minutesAgo(2),
    finished_at: null,
    error: null,
    link: '/deals/501',
    ...change,
  }
}

function prep(change: Partial<AiWorkItem> = {}): AiWorkItem {
  return review({
    kind: 'call_prep',
    id: PREP_ID,
    subject: 'Sample Logistics Pty Ltd',
    stage: 0,
    link: '/companies/hubspot%3A301',
    ...change,
  })
}

function research(change: Partial<AiWorkItem> = {}): AiWorkItem {
  return review({
    kind: 'research',
    id: RESEARCH_ID,
    subject: 'Sample Logistics Pty Ltd',
    stage: null,
    steps: null,
    started_at: minutesAgo(0),
    link: `/research/${RESEARCH_ID}`,
    ...change,
  })
}

const ready = (item: AiWorkItem, minutes = 0): AiWorkItem => ({
  ...item,
  status: 'ready',
  finished_at: minutesAgo(minutes),
})

const failed = (item: AiWorkItem, error: string | null): AiWorkItem => ({
  ...item,
  status: 'failed',
  finished_at: minutesAgo(0),
  error,
})

function answerOf(...items: AiWorkItem[]): AiWorkOut {
  return { items, running: items.filter((item) => item.status === 'running').length }
}

interface Server {
  answer: AiWorkOut
  calls: Call[]
}

/** Sign-in is off on this backend: everyone may use it. */
const SIGN_IN_OFF = { auth_required: false, user: null, session: null }

/**
 * The backend: `/ai/work` says what `answer` holds when it is asked. `me` is who is signed in:
 * an answer's JSON, or a function for a whole Response.
 */
function workServer(answer: AiWorkOut, me: unknown = SIGN_IN_OFF): Server {
  const server: Server = { answer, calls: [] }
  server.calls = mockApi({ [WORK]: () => Response.json(server.answer), '/api/v1/auth/me': me })
  return server
}

const asks = (server: Server): number => server.calls.filter((call) => call.path === WORK).length

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

/** The sign on a page at `at`, as the top bar draws it, for someone the app knows. */
function renderSign(at = '/companies', client: QueryClient = createTestQueryClient()) {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <>
            <AiWorkSign />
            <Where />
          </>
        ),
      },
    ],
    { initialEntries: [at] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, {
    withRouter: false,
    queryClient: client,
  })
  return { ...result, router, client }
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The first answer is in. */
const settled = (): Promise<void> => wait(10)

function sign(): HTMLElement | null {
  return screen.queryByRole('button', { name: /^AI work/ })
}

function exactClock(): void {
  startManualClock()
  vi.setSystemTime(NOW)
}

describe('the sign: "AI working: 2" (choice 19)', () => {
  it('shows how many are running, from the server, and again after a reload', async () => {
    exactClock()
    const server = workServer(answerOf(review(), research()))
    const first = renderSign()
    await settled()
    expect(screen.getByRole('button', { name: 'AI working: 2' })).toHaveTextContent('AI working: 2')

    // A reload: a new page, a new cache. The sign comes back from the server's answer.
    first.unmount()
    renderSign()
    await settled()
    expect(screen.getByRole('button', { name: 'AI working: 2' })).toBeInTheDocument()
    expect(asks(server)).toBe(2)
  })

  it('shows nothing, and asks nothing more, while nothing runs', async () => {
    exactClock()
    const server = workServer(answerOf(ready(review(), 3)))
    renderSign()
    await settled()
    expect(sign()).toBeNull()
    expect(asks(server)).toBe(1)

    await wait(60_000)
    expect(asks(server)).toBe(1)
    expect(sign()).toBeNull()
  })

  it('asks every 5 seconds while something runs, and stops when nothing does', async () => {
    exactClock()
    const server = workServer(answerOf(review()))
    renderSign()
    await settled()
    expect(asks(server)).toBe(1)

    await wait(4_980)
    expect(asks(server)).toBe(1)
    await wait(20)
    expect(asks(server)).toBe(2)
    await wait(5_000)
    expect(asks(server)).toBe(3)

    server.answer = answerOf(ready(review()))
    await wait(5_000)
    expect(asks(server)).toBe(4)
    expect(sign()).toBeNull()
    await wait(60_000)
    expect(asks(server)).toBe(4)
  })

  it('asks again after a change that worked, and not after one that failed', async () => {
    exactClock()
    const server = workServer(answerOf())
    const { client } = renderSign()
    await settled()
    expect(asks(server)).toBe(1)

    // Any change made through the query client: a review, a prep or a run that starts.
    server.answer = answerOf(review({ stage: 0 }))
    await act(async () => {
      await new MutationObserver(client, { mutationFn: () => Promise.resolve('started') }).mutate()
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(asks(server)).toBe(2)
    expect(screen.getByRole('button', { name: 'AI working: 1' })).toBeInTheDocument()

    server.answer = answerOf()
    await act(async () => {
      await new MutationObserver(client, {
        mutationFn: () => Promise.reject(new Error('refused')),
      })
        .mutate()
        .catch(() => undefined)
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(asks(server)).toBe(2)
  })

  it('asks again when the window gets focus', async () => {
    exactClock()
    const server = workServer(answerOf())
    renderSign()
    await settled()
    expect(asks(server)).toBe(1)

    server.answer = answerOf(review())
    await act(async () => {
      window.dispatchEvent(new FocusEvent('focus'))
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(asks(server)).toBe(2)
    expect(screen.getByRole('button', { name: 'AI working: 1' })).toBeInTheDocument()
  })

  it('shows nothing and asks nothing when no one is signed in', async () => {
    exactClock()
    const server = workServer(answerOf(review()), () =>
      Response.json(
        { title: 'Sign in needed', status: 401, code: 'auth_required' },
        { status: 401 },
      ),
    )
    renderSign()
    await wait(100)
    expect(server.calls.some((call) => call.path === '/api/v1/auth/me')).toBe(true)
    expect(asks(server)).toBe(0)
    expect(sign()).toBeNull()
  })

  it("asks for a signed-in person's own work", async () => {
    exactClock()
    const server = workServer(answerOf(review()), {
      auth_required: true,
      user: SAMPLE_USER,
      session: null,
    })
    renderSign()
    await settled()
    expect(asks(server)).toBe(1)
    expect(screen.getByRole('button', { name: 'AI working: 1' })).toBeInTheDocument()
  })
})

describe('the list behind the sign', () => {
  it('lists each task with its verb, subject, step, start and page, then what ended', async () => {
    exactClock()
    workServer(
      answerOf(
        review(),
        research(),
        ready(prep(), 4),
        failed(
          {
            ...prep(),
            kind: 'pre_read',
            id: PRE_READ_ID,
            link: `/assistant/meetings/${PRE_READ_ID}`,
          },
          "HubSpot didn't answer. Draft it again.",
        ),
      ),
    )
    const { user, router } = renderSign()
    await settled()

    await user.click(screen.getByRole('button', { name: 'AI working: 2' }))
    const list = screen.getByRole('dialog', { name: 'AI work' })
    const running = within(list).getByRole('region', { name: 'Running now' })
    const [first, second] = within(running).getAllByRole('link')
    expect(first).toHaveAccessibleName(
      "Reviewing Northwind's deal. Step 2 of 3: Checking HubSpot. Started 2 minutes ago.",
    )
    expect(first).toHaveAttribute('href', '/deals/501')
    // A research has no steps here: its page shows how it goes.
    expect(second).toHaveAccessibleName('Researching Sample Logistics Pty Ltd. Started just now.')
    expect(second).toHaveAttribute('href', `/research/${RESEARCH_ID}`)

    const ended = within(list).getByRole('region', { name: 'Ended in the last 10 minutes' })
    const [done, broke] = within(ended).getAllByRole('link')
    expect(done).toHaveAccessibleName(
      'Call prep ready: Sample Logistics Pty Ltd. Ended 4 minutes ago.',
    )
    expect(broke).toHaveAccessibleName(
      "Pre-read failed: Sample Logistics Pty Ltd. HubSpot didn't answer. Draft it again. Ended just now.",
    )

    // A task opens its page, and the list closes.
    await user.click(first)
    expect(router.state.location.pathname).toBe('/deals/501')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('works by keyboard: Enter opens it, Escape shuts it and gives the focus back', async () => {
    exactClock()
    workServer(answerOf(review()))
    const { user } = renderSign()
    await settled()
    const button = screen.getByRole('button', { name: 'AI working: 1' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveAttribute('aria-expanded', 'false')

    button.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('dialog', { name: 'AI work' })).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-expanded', 'true')

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(button).toHaveFocus()
  })

  it('stays while the list is open when the last task ends, then goes once it is shut', async () => {
    exactClock()
    const server = workServer(answerOf(review()))
    const { user } = renderSign('/deals/501')
    await settled()
    await user.click(screen.getByRole('button', { name: 'AI working: 1' }))

    server.answer = answerOf(ready(review()))
    await wait(5_000)
    const list = screen.getByRole('dialog', { name: 'AI work' })
    expect(within(list).getByText('Nothing is running now.')).toBeInTheDocument()
    expect(within(list).getByText('Deal review ready: Northwind')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI work' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(sign()).toBeNull()
  })
})

describe('in the top bar', () => {
  it('sits in the top bar of every page', async () => {
    stubAuthBackend({
      me: signInOff(),
      other: (url) => (url.pathname === WORK ? Response.json(answerOf(review())) : undefined),
    })
    const router = createMemoryRouter(
      [{ path: '/', element: <AppFrame />, children: [{ index: true, element: <h1>Home</h1> }] }],
      { initialEntries: ['/'] },
    )
    renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
    const button = await screen.findByRole('button', { name: 'AI working: 1' })
    expect(document.querySelector('header')).toContainElement(button)
  })
})
