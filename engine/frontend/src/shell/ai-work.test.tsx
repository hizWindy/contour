/**
 * The top bar's "Running" sign and the "done" notice (PLAN-V36 T5-2, choices 19 to 21; from
 * PLAN-V31 T2-4, choices 19 and 20): what it shows, its three groups for each role, when it asks
 * the server (5 seconds for your own work, 30 for the rest), and when it tells. A made-up backend
 * answers `GET /running` with what `server.answer` holds at the time, and counts each ask.
 * Made-up names only (Northwind, Sample Logistics Pty Ltd, Jo Sample, Mia Sample).
 */
import { act, screen, within } from '@testing-library/react'
import { MutationObserver, type QueryClient } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, unwrap } from '@/api/client'
import type {
  AiWorkItem,
  RunningOut,
  SharedJobItem,
  TheirWorkItem,
  YourWorkItem,
} from '@/api/hooks/ai-work'
import { SAMPLE_USER, signInOff, stubAuthBackend } from '@/test/fake-auth'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders, startManualClock } from '@/test/render'
import { AiWorkSign } from './ai-work'
import { MISSING_FOR_MS, onItsPage } from './ai-work-memory'
import { AppFrame } from './app-frame'

const WORK = '/api/v1/running'
const RESEARCH = '/api/v1/companies/assistant/research'

/** A write that starts AI work, as the Assistant's research sends it: throws when refused. */
async function startOne(key: string): Promise<unknown> {
  return unwrap(
    await api.POST('/companies/assistant/research', {
      body: { company: 'Northwind' },
      params: { header: { 'idempotency-key': key } },
    }),
  )
}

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

const BOOKING_ID = '0a0a0a0a-1111-4aaa-8bbb-000000000007'

/** The thank-you email after a meeting booked in Contour: in "How did it go?", on Calendar. */
function email(change: Partial<AiWorkItem> = {}): AiWorkItem {
  return review({
    kind: 'thank_you',
    id: '0d5c1f6e-1111-4aaa-8bbb-000000000008',
    subject: 'Jo Sample',
    stage: 0,
    steps: 2,
    link: `/calendar?follow_up=${BOOKING_ID}`,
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

/** Your own tasks, as the server lists them: Stop shows where it says so. */
function answerOf(...items: (AiWorkItem | YourWorkItem)[]): RunningOut {
  const yours = items.map((item): YourWorkItem => ({ can_stop: false, ...item }))
  return {
    yours,
    running: yours.filter((item) => item.status === 'running').length,
    shared: [],
    shared_running: 0,
    everyone: null,
    everyone_running: 0,
  }
}

/** The same answer, with these shared jobs and, for the Platform admin, someone else's work. */
function withRest(
  answer: RunningOut,
  shared: SharedJobItem[],
  everyone: TheirWorkItem[] | null = null,
): RunningOut {
  return {
    ...answer,
    shared,
    shared_running: shared.filter((job) => job.status === 'running').length,
    everyone,
    everyone_running: (everyone ?? []).filter((item) => item.status === 'running').length,
  }
}

/** Copy HubSpot, started by the schedule at 11:30 am today (Melbourne). */
function copyHubSpot(change: Partial<SharedJobItem> = {}): SharedJobItem {
  return {
    job: 'core.hubspot_sync',
    title: 'Copy HubSpot',
    status: 'running',
    started_at: minutesAgo(30),
    by_hand: false,
    link: '/companies',
    ...change,
  }
}

interface Server {
  answer: RunningOut
  calls: Call[]
}

/** Sign-in is off on this backend: everyone may use it. */
const SIGN_IN_OFF = { auth_required: false, user: null, session: null }

/**
 * The backend: `/running` says what `answer` holds when it is asked. `me` is who is signed in:
 * an answer's JSON, or a function for a whole Response.
 */
function workServer(answer: RunningOut, me: unknown = SIGN_IN_OFF): Server {
  const server: Server = { answer, calls: [] }
  server.calls = mockApi({ [WORK]: () => Response.json(server.answer), '/api/v1/auth/me': me })
  return server
}

const asks = (server: Server): number => server.calls.filter((call) => call.path === WORK).length

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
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
  return screen.queryByRole('button', { name: /^Running/ })
}

function exactClock(): void {
  startManualClock()
  vi.setSystemTime(NOW)
}

beforeEach(() => {
  window.sessionStorage.clear()
})

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
})

describe('the sign: "Running: 2" (choice 19)', () => {
  it('shows how many are running, from the server, and again after a reload', async () => {
    exactClock()
    const server = workServer(answerOf(review(), research()))
    const first = renderSign()
    await settled()
    expect(screen.getByRole('button', { name: 'Running: 2' })).toHaveTextContent('Running: 2')

    // A reload: a new page, a new cache. The sign comes back from the server's answer.
    first.unmount()
    renderSign()
    await settled()
    expect(screen.getByRole('button', { name: 'Running: 2' })).toBeInTheDocument()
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

  it('asks again, once, after a change that worked, and not after one that failed', async () => {
    exactClock()
    let refuse = false
    const server = workServer(answerOf())
    server.calls = mockApi({
      [WORK]: () => Response.json(server.answer),
      '/api/v1/auth/me': SIGN_IN_OFF,
      [RESEARCH]: () =>
        refuse
          ? Response.json({ title: 'Not now', status: 409 }, { status: 409 })
          : Response.json({ run_id: 'r1' }, { status: 202 }),
    })
    const { client } = renderSign()
    await settled()
    expect(asks(server)).toBe(1)

    // Any change made through the query client: a review, a prep or a run that starts.
    server.answer = answerOf(review({ stage: 0 }))
    await act(async () => {
      await new MutationObserver(client, { mutationFn: () => startOne('one') }).mutate()
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(asks(server)).toBe(2)
    expect(screen.getByRole('button', { name: 'Running: 1' })).toBeInTheDocument()

    refuse = true
    server.answer = answerOf()
    await act(async () => {
      await new MutationObserver(client, { mutationFn: () => startOne('two') })
        .mutate()
        .catch(() => undefined)
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(asks(server)).toBe(2)
  })

  it("asks again after a plain request that starts AI work, as the Assistant's research does", async () => {
    exactClock()
    const server = workServer(answerOf())
    server.calls = mockApi({
      [WORK]: () => Response.json(server.answer),
      '/api/v1/auth/me': SIGN_IN_OFF,
      [RESEARCH]: () => Response.json({ run_id: 'r1' }, { status: 202 }),
    })
    renderSign()
    await settled()
    expect(asks(server)).toBe(1)

    // No change in the query client: a plain request, then the server's list has the research.
    server.answer = answerOf(review({ stage: 0 }))
    await act(async () => {
      await startOne('three')
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(asks(server)).toBe(2)
    expect(screen.getByRole('button', { name: 'Running: 1' })).toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Running: 1' })).toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Running: 1' })).toBeInTheDocument()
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

    await user.click(screen.getByRole('button', { name: 'Running: 2' }))
    const list = screen.getByRole('dialog', { name: 'Running' })
    const yours = within(list).getByRole('region', { name: 'Yours' })
    const [first, second, done, broke] = within(yours).getAllByRole('link')
    expect(first).toHaveAccessibleName(
      "Reviewing Northwind's deal. Step 2 of 3: Checking HubSpot. Started 2 minutes ago.",
    )
    expect(first).toHaveAttribute('href', '/deals/501')
    // A research has no steps here: its page shows how it goes.
    expect(second).toHaveAccessibleName('Researching Sample Logistics Pty Ltd. Started just now.')
    expect(second).toHaveAttribute('href', `/research/${RESEARCH_ID}`)

    // What ended in the last 10 minutes comes after, in the same group.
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
    const button = screen.getByRole('button', { name: 'Running: 1' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveAttribute('aria-expanded', 'false')

    button.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('dialog', { name: 'Running' })).toBeInTheDocument()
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
    await user.click(screen.getByRole('button', { name: 'Running: 1' }))

    server.answer = answerOf(ready(review()))
    await wait(5_000)
    const list = screen.getByRole('dialog', { name: 'Running' })
    expect(within(list).getByText('Nothing is running now.')).toBeInTheDocument()
    expect(within(list).getByText('Deal review ready: Northwind')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Running' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(sign()).toBeNull()
  })
})

/** Who is signed in, with a role and ticks, as `/auth/me` answers. */
function signedInAs(
  role: 'platform_admin' | 'admin' | 'staff' | 'viewer',
  features: string[] = [],
) {
  return {
    auth_required: true,
    user: { ...SAMPLE_USER, role, apps: [], features },
    session: null,
  }
}

const MIA_RUN_ID = '0d5c1f6e-1111-4aaa-8bbb-000000000005'
const JO_REVIEW_ID = '0d5c1f6e-1111-4aaa-8bbb-000000000006'

/** Your own Lead Finder run, going: Stop shows where the server says so. */
function run(change: Partial<YourWorkItem> = {}): YourWorkItem {
  return {
    ...review({
      kind: 'lead_finder_run',
      id: MIA_RUN_ID,
      subject: 'new leads in Perth',
      stage: null,
      steps: null,
      link: `/runs/${MIA_RUN_ID}`,
    }),
    can_stop: true,
    ...change,
  }
}

/** Jo Sample's deal review, for the Platform admin's "Everyone's work". */
function jos(change: Partial<TheirWorkItem> = {}): TheirWorkItem {
  return { ...review({ id: JO_REVIEW_ID, link: '/deals/777' }), by: 'Jo Sample', ...change }
}

async function openList(user: ReturnType<typeof renderSign>['user'], name: string) {
  await user.click(screen.getByRole('button', { name }))
  return screen.getByRole('dialog', { name: 'Running' })
}

describe('the sign counts only your own work (choice 19)', () => {
  it('says "Running" with no number while only shared jobs run', async () => {
    exactClock()
    workServer(withRest(answerOf(), [copyHubSpot()]))
    renderSign()
    await settled()
    const button = screen.getByRole('button', { name: 'Running' })
    expect(button).toHaveTextContent('Running')
    expect(button).not.toHaveTextContent(/\d/)
  })

  it("counts yours, never the shared jobs or anyone else's", async () => {
    exactClock()
    workServer(withRest(answerOf(review()), [copyHubSpot(), copyHubSpot({ job: 'x' })], [jos()]))
    renderSign()
    await settled()
    expect(screen.getByRole('button', { name: 'Running: 1' })).toBeInTheDocument()
  })

  it('shows nothing while only ended shared jobs are listed', async () => {
    exactClock()
    workServer(withRest(answerOf(), [copyHubSpot({ status: 'ended' })]))
    renderSign()
    await settled()
    expect(sign()).toBeNull()
  })
})

describe('the two speeds (choice 21)', () => {
  it('asks every 30 seconds while only shared jobs run, then every 5 once yours runs', async () => {
    exactClock()
    const server = workServer(withRest(answerOf(), [copyHubSpot()]))
    renderSign()
    await settled()
    expect(asks(server)).toBe(1)

    await wait(29_980)
    expect(asks(server)).toBe(1)
    await wait(20)
    expect(asks(server)).toBe(2)

    server.answer = withRest(answerOf(review()), [copyHubSpot()])
    await wait(30_000)
    expect(asks(server)).toBe(3)
    await wait(5_000)
    expect(asks(server)).toBe(4)

    // All done: it stops asking.
    server.answer = answerOf(ready(review()))
    await wait(5_000)
    expect(asks(server)).toBe(5)
    await wait(120_000)
    expect(asks(server)).toBe(5)
  })

  it("asks every 30 seconds for the Platform admin while only someone else's work runs", async () => {
    exactClock()
    const server = workServer(withRest(answerOf(), [], [jos()]), signedInAs('platform_admin'))
    renderSign()
    await settled()
    expect(screen.getByRole('button', { name: 'Running' })).toBeInTheDocument()
    await wait(5_000)
    expect(asks(server)).toBe(1)
    await wait(25_000)
    expect(asks(server)).toBe(2)
  })
})

describe('the list, for each role (choices 17, 19 and 20)', () => {
  it("the Platform admin: yours, then running for everyone, then everyone's work, and all schedules", async () => {
    exactClock()
    workServer(
      withRest(
        answerOf(review()),
        [
          copyHubSpot(),
          copyHubSpot({
            job: 'core.sign_in_records',
            title: 'Old sign-in records',
            status: 'ended',
            link: '/admin/schedules',
          }),
        ],
        [jos()],
      ),
      signedInAs('platform_admin'),
    )
    const { user, router } = renderSign()
    await settled()
    const list = await openList(user, 'Running: 1')

    const groups = within(list).getAllByRole('region')
    expect(groups.map((group) => within(group).getByRole('heading').textContent)).toEqual([
      'Yours',
      'Running for everyone',
      "Everyone's work",
    ])
    const [copy, records] = within(groups[1]).getAllByRole('link')
    expect(copy).toHaveAccessibleName('Copy HubSpot. Started by the schedule at 11:30 am.')
    expect(copy).toHaveAttribute('href', '/companies')
    expect(records).toHaveAccessibleName(
      'Old sign-in records. Started by the schedule at 11:30 am. Finished.',
    )
    const [theirs] = within(groups[2]).getAllByRole('link')
    expect(theirs).toHaveAccessibleName(
      "Reviewing Northwind's deal. By Jo Sample. Step 2 of 3: Checking HubSpot. Started 2 minutes ago.",
    )

    await user.click(within(list).getByRole('link', { name: 'See all schedules' }))
    expect(router.state.location.pathname).toBe('/admin/schedules')
  })

  it.each([
    ['admin', ['companies.companies']],
    ['staff', ['companies.companies', 'lead_finder.start_run']],
  ] as const)('%s: yours and running for everyone, never all schedules', async (role, ticks) => {
    exactClock()
    workServer(
      withRest(answerOf(run()), [copyHubSpot({ by_hand: true, started_at: minutesAgo(60 * 24) })]),
      signedInAs(role, [...ticks]),
    )
    const { user } = renderSign()
    await settled()
    const list = await openList(user, 'Running: 1')

    expect(
      within(list)
        .getAllByRole('region')
        .map((group) => within(group).getByRole('heading').textContent),
    ).toEqual(['Yours', 'Running for everyone'])
    // Yesterday, with Run now: its date, and never who pressed it.
    expect(within(list).getByRole('link', { name: /^Copy HubSpot/ })).toHaveAccessibleName(
      'Copy HubSpot. Started by hand on 3 Dec 2026, 12:00 pm.',
    )
    expect(within(list).queryByRole('link', { name: 'See all schedules' })).toBeNull()
    expect(
      within(list).getByRole('button', { name: 'Stop researching new leads in Perth' }),
    ).toBeInTheDocument()
  })

  it('a Viewer: no Stop, as the server says, and no schedules', async () => {
    exactClock()
    workServer(
      withRest(answerOf(run({ can_stop: false })), [copyHubSpot()]),
      signedInAs('viewer', ['lead_finder.results']),
    )
    const { user } = renderSign()
    await settled()
    const list = await openList(user, 'Running: 1')

    expect(
      within(list).getByRole('link', { name: /^Researching new leads in Perth/ }),
    ).toBeInTheDocument()
    expect(within(list).queryByRole('button', { name: /^Stop/ })).toBeNull()
    expect(within(list).queryByRole('link', { name: 'See all schedules' })).toBeNull()
  })

  it('Stop asks the run to stop, and the list asks again', async () => {
    exactClock()
    const server = workServer(answerOf(run()), signedInAs('staff', ['lead_finder.start_run']))
    const cancel = `/api/v1/runs/${MIA_RUN_ID}/cancel`
    server.calls = mockApi({
      [WORK]: () => Response.json(server.answer),
      '/api/v1/auth/me': signedInAs('staff', ['lead_finder.start_run']),
      [cancel]: () => {
        server.answer = answerOf(
          run({
            status: 'failed',
            finished_at: minutesAgo(0),
            error: 'Stopped by a person.',
            can_stop: false,
          }),
        )
        return Response.json({ id: MIA_RUN_ID })
      },
    })
    const { user } = renderSign()
    await settled()
    const list = await openList(user, 'Running: 1')

    await user.click(
      within(list).getByRole('button', { name: 'Stop researching new leads in Perth' }),
    )
    await wait(10)
    expect(
      server.calls.filter((call) => call.path === cancel && call.method === 'POST'),
    ).toHaveLength(1)
    expect(asks(server)).toBe(2)
    expect(within(list).getByText('Lead Finder run failed: new leads in Perth')).toBeInTheDocument()
  })

  it.each(['click', 'keyboard'] as const)(
    'opening it by %s puts the focus on the first row, never on Stop (T5-3)',
    async (how) => {
      exactClock()
      const server = workServer(
        withRest(answerOf(run()), [copyHubSpot()]),
        signedInAs('staff', ['lead_finder.start_run']),
      )
      const { user } = renderSign()
      await settled()
      const button = screen.getByRole('button', { name: 'Running: 1' })
      if (how === 'click') {
        await user.click(button)
      } else {
        button.focus()
        await user.keyboard('{Enter}')
      }
      const list = screen.getByRole('dialog', { name: 'Running' })

      const stop = within(list).getByRole('button', { name: 'Stop researching new leads in Perth' })
      expect(stop).not.toHaveFocus()
      expect(
        within(list).getByRole('link', { name: /^Researching new leads in Perth/ }),
      ).toHaveFocus()

      // Enter, Enter: the second opens the run, and never stops it.
      await user.keyboard('{Enter}')
      await wait(10)
      expect(server.calls.filter((call) => call.method === 'POST')).toHaveLength(0)
    },
  )

  it('puts the focus on the list itself when its first row has no link (T5-3)', async () => {
    exactClock()
    workServer(withRest(answerOf(), [copyHubSpot({ link: null })]))
    const { user } = renderSign()
    await settled()
    const list = await openList(user, 'Running')

    expect(list).toHaveFocus()
    const shared = within(list).getByRole('region', { name: 'Running for everyone' })
    expect(within(shared).queryByRole('link')).toBeNull()
    expect(within(shared).getByText('Copy HubSpot')).toBeInTheDocument()
  })

  it('shows a shared row with no link as words only, when no page it has opens for you (T5-3)', async () => {
    exactClock()
    workServer(
      withRest(answerOf(review()), [
        copyHubSpot({ link: null }),
        copyHubSpot({ job: 'x', title: 'Read the newsletters' }),
      ]),
      signedInAs('staff', ['lead_finder.rules']),
    )
    const { user } = renderSign()
    await settled()
    const list = await openList(user, 'Running: 1')

    const [, shared] = within(list).getAllByRole('region')
    expect(within(shared).getAllByRole('listitem')).toHaveLength(2)
    expect(
      within(shared)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/companies'])
    expect(within(shared).getByText('Copy HubSpot').closest('a')).toBeNull()
  })

  it('says "Nothing is running now." while the list is open and nothing is left', async () => {
    exactClock()
    const server = workServer(withRest(answerOf(), [copyHubSpot()]))
    const { user } = renderSign()
    await settled()
    const list = await openList(user, 'Running')
    server.answer = answerOf()
    await wait(30_000)
    expect(within(list).getByText('Nothing is running now.')).toBeInTheDocument()
    expect(within(list).queryAllByRole('region')).toHaveLength(0)
  })
})

describe('the "done" notice is for your own work only (choice 21)', () => {
  it("says nothing when a shared job or someone else's task ends", async () => {
    exactClock()
    const success = vi.spyOn(toast, 'success')
    const server = workServer(
      withRest(answerOf(), [copyHubSpot()], [jos()]),
      signedInAs('platform_admin'),
    )
    renderSign('/companies')
    await settled()

    server.answer = withRest(
      answerOf(),
      [copyHubSpot({ status: 'ended' })],
      [jos({ status: 'ready', finished_at: minutesAgo(0) })],
    )
    await wait(30_000)
    expect(asks(server)).toBe(2)
    expect(success).not.toHaveBeenCalled()
    expect(screen.queryByText('Deal review ready: Northwind')).toBeNull()
  })
})

describe('the "done" notice (choice 20)', () => {
  it('says a task is ready when it ends on another page, and Open goes to it', async () => {
    exactClock()
    const server = workServer(answerOf(review()))
    const { user, router } = renderSign('/companies')
    await settled()

    server.answer = answerOf(ready(review()))
    await wait(5_000)
    expect(await screen.findByText('Deal review ready: Northwind')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open' }))
    expect(router.state.location.pathname).toBe('/deals/501')
    expect(screen.getByTestId('where')).toHaveTextContent('/deals/501')
  })

  it('says a failure in plain words, with the server’s words for why', async () => {
    exactClock()
    const server = workServer(answerOf(review()))
    renderSign('/assistant')
    await settled()

    server.answer = answerOf(
      failed(review(), 'Contour restarted while this review was running. Review it again.'),
    )
    await wait(5_000)
    expect(await screen.findByText('Deal review failed: Northwind')).toBeInTheDocument()
    expect(
      screen.getByText('Contour restarted while this review was running. Review it again.'),
    ).toBeInTheDocument()
  })

  it('says nothing on the task’s own page, and nothing later on another page', async () => {
    exactClock()
    const server = workServer(answerOf(review()))
    const { router } = renderSign('/deals/501')
    await settled()

    server.answer = answerOf(ready(review()))
    await wait(5_000)
    expect(asks(server)).toBe(2)
    expect(screen.queryByText('Deal review ready: Northwind')).toBeNull()

    await act(async () => {
      await router.navigate('/companies')
      window.dispatchEvent(new FocusEvent('focus'))
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(asks(server)).toBe(3)
    expect(screen.queryByText('Deal review ready: Northwind')).toBeNull()
  })

  it('comes on Calendar once "How did it go?" is closed, and not while it is open (T3-9)', async () => {
    exactClock()
    const server = workServer(answerOf(email()))
    const open = `/calendar?look=board&follow_up=${BOOKING_ID}`
    const first = renderSign(open)
    await settled()
    // The panel is closed, and Board stays on screen.
    await act(async () => {
      await first.router.navigate('/calendar?look=board')
    })
    server.answer = answerOf(ready(email()))
    await wait(5_000)
    expect(await screen.findByText('Thank-you email ready: Jo Sample')).toBeInTheDocument()
    await first.user.click(screen.getByRole('button', { name: 'Open' }))
    expect(screen.getByTestId('where')).toHaveTextContent(`/calendar?follow_up=${BOOKING_ID}`)
    first.unmount()
    toast.dismiss()

    // The panel open: it shows the email itself.
    const other = email({ id: RESEARCH_ID })
    server.answer = answerOf(other)
    renderSign(open)
    await settled()
    server.answer = answerOf(ready(other))
    await wait(5_000)
    expect(asks(server)).toBeGreaterThan(2)
    await wait(1_000)
    expect(screen.queryByText('Thank-you email ready: Jo Sample')).toBeNull()
  })

  it('says it once for each task, even after a reload', async () => {
    exactClock()
    const told = vi.spyOn(toast, 'success')
    const server = workServer(answerOf(review(), prep()))
    const first = renderSign('/research')
    await settled()

    server.answer = answerOf(prep(), ready(review()))
    await wait(5_000)
    expect(await screen.findByText('Deal review ready: Northwind')).toBeInTheDocument()
    await wait(15_000) // call prep still runs, so the list is read three more times
    expect(asks(server)).toBe(5)
    expect(told).toHaveBeenCalledTimes(1)
    expect(told).toHaveBeenCalledWith('Deal review ready: Northwind', expect.anything())

    // A reload: the review is still in the list as ready, and is never told again.
    first.unmount()
    renderSign('/research')
    await settled()
    await wait(5_000)
    expect(asks(server)).toBe(7)
    expect(told).toHaveBeenCalledTimes(1)
  })

  it('never tells about work it never saw running', async () => {
    exactClock()
    workServer(answerOf(ready(review()), failed(prep(), 'Try again.')))
    renderSign('/companies/hubspot%3A999')
    await settled()
    await wait(5_000)
    expect(screen.queryByText('Deal review ready: Northwind')).toBeNull()
    expect(screen.queryByText('Call prep failed: Sample Logistics Pty Ltd')).toBeNull()
  })

  it('tells about a task that ended while the page reloaded', async () => {
    exactClock()
    const server = workServer(answerOf(review()))
    const first = renderSign('/companies')
    await settled()
    first.unmount()

    server.answer = answerOf(ready(review()))
    renderSign('/companies')
    await settled()
    expect(await screen.findByText('Deal review ready: Northwind')).toBeInTheDocument()
  })

  it('keeps asking a while for a task that drops out of the list, as a research between its run and its report', async () => {
    exactClock()
    const server = workServer(answerOf(research()))
    renderSign('/companies')
    await settled()

    // The run has ended and the report isn't filled yet: the list doesn't hold it.
    server.answer = answerOf()
    await wait(5_000)
    expect(asks(server)).toBe(2)
    expect(sign()).toBeNull()
    await wait(5_000)
    expect(asks(server)).toBe(3)

    server.answer = answerOf(ready(research()))
    await wait(5_000)
    expect(asks(server)).toBe(4)
    expect(
      await screen.findByText('Research report ready: Sample Logistics Pty Ltd'),
    ).toBeInTheDocument()
    await wait(60_000)
    expect(asks(server)).toBe(4)
  })

  it('lets a missing task go after a while, and stops asking', async () => {
    exactClock()
    const server = workServer(answerOf(research()))
    renderSign('/companies')
    await settled()
    server.answer = answerOf()
    await wait(MISSING_FOR_MS + 10_000)
    const asked = asks(server)
    expect(asked).toBeGreaterThan(2)
    await wait(60_000)
    expect(asks(server)).toBe(asked)
  })
})

describe('a task’s own page', () => {
  it.each([
    ['/deals/501', review(), true],
    ['/deals/502', review(), false],
    ['/deals', review(), false],
    ['/deals/501/', review(), true],
    ['/companies/hubspot%3A301', prep(), true],
    ['/companies/hubspot:301', prep(), true],
    // Call prep opens in a panel beside the Companies list too.
    ['/companies', prep(), true],
    ['/companies', review(), false],
    [
      '/assistant/call-logs',
      { ...review(), kind: 'call_notes', link: '/assistant/call-logs' },
      true,
    ],
    ['/assistant', { ...review(), kind: 'call_notes', link: '/assistant/call-logs' }, false],
    // A link with no query: whatever its page shows.
    ['/deals/501?part=calls', review(), true],
    ['/companies?q=north', prep(), true],
  ] as const)('%s', (address, item, here) => {
    expect(onItsPage(item, address)).toBe(here)
  })

  // A link with a query opens a panel or one row on its page: only an address that has it open.
  it.each([
    [`?follow_up=${BOOKING_ID}`, true],
    [`?look=board&time=week&follow_up=${BOOKING_ID}#top`, true],
    ['?look=board&time=week', false],
    ['', false],
    ['?follow_up=0b0b0b0b-1111-4aaa-8bbb-000000000007', false],
    // The meeting's own panel shows its email too, and the brief before it doesn't.
    [`?look=board&meeting=booking%3A${BOOKING_ID}`, true],
    ['?meeting=booking%3A0b0b0b0b-1111-4aaa-8bbb-000000000007', false],
    [`?booking=${BOOKING_ID}`, false],
  ])('the email of a booked meeting, on /calendar%s', (query, here) => {
    expect(onItsPage(email(), `/calendar${query}`)).toBe(here)
  })

  it.each([
    ['?when=past&q=Sample+Logistics+Pty+Ltd', true],
    ['?q=Sample%20Logistics%20Pty%20Ltd&who=mine&when=past', true],
    ['?when=past', false],
    ['?q=Sample%20Logistics%20Pty%20Ltd', false],
    ['?when=past&q=Northwind', false],
  ])('the email of another meeting, on /assistant/meetings%s', (query, here) => {
    const link = '/assistant/meetings?when=past&q=Sample%20Logistics%20Pty%20Ltd'
    expect(onItsPage(email({ link }), `/assistant/meetings${query}`)).toBe(here)
  })

  // Card coding with no month in its address shows the newest one.
  it.each([
    ['?month=2026-11&status=to_check', true],
    ['', true],
    ['?load=statement', true],
    ['?month=2026-10', false],
  ])('a month of card lines, on /finance/card%s', (query, here) => {
    const item: AiWorkItem = {
      ...review(),
      kind: 'card_coding',
      link: '/finance/card?month=2026-11',
    }
    expect(onItsPage(item, `/finance/card${query}`)).toBe(here)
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
    const button = await screen.findByRole('button', { name: 'Running: 1' })
    expect(document.querySelector('header')).toContainElement(button)
  })
})
