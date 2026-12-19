/**
 * While the demo site resets its samples (PLAN-V39 T3-1, choice 12), every request but the health
 * route answers 503 `demo_resetting`. That is never an error page or a red box: a read waits
 * behind one calm line and runs again by itself, and a save says the server's words and can be
 * pressed again. Live never sends the code. A fake server.
 */
import { QueryClientProvider, useMutation, useQuery, type QueryClient } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiProblem, unwrap } from '@/api/client'
import { connectionOf, DEMO_RESETTING, problemKind, RETRY_EVERY_MS } from '@/api/connection'
import { createQueryClient, shouldRetry } from '@/api/query'
import { WORDS } from '@/api/words'
import LoginPage from '@/auth/login-page'
import { ErrorState } from '@/components/error-state'
import { Toaster } from '@/components/ui/sonner'
import { changeDetail, toastProblem } from '@/lib/problems'
import { signedIn, signedOut } from '@/test/fake-auth'
import { ConnectionBar } from './connection-bar'
import { errorPageKind } from './error-pages/choose'
import { RequireSignIn } from './require-sign-in'

/** The server's own answer while a reset runs. */
const BODY = {
  title: 'The demo is resetting',
  status: 503,
  detail:
    'Every sample is going back to how it started. This takes under a minute. Try again then.',
  code: DEMO_RESETTING,
}
const resetting = (): Response =>
  Response.json(BODY, { status: 503, headers: { 'Retry-After': '10' } })
const problem = (): ApiProblem =>
  new ApiProblem({ ...BODY, retry_after_seconds: 10, request_id: 'req-1' })

/**
 * A demo server the test can put into a reset and bring back. As the real one: while it resets,
 * the health route still answers, and every other route answers 503 `demo_resetting`.
 */
function demoBackend(start: 'resetting' | 'up' = 'resetting') {
  const backend = { resetting: start === 'resetting', signedOut: false, calls: [] as string[] }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const path = new URL(request.url).pathname.replace('/api/v1', '')
      backend.calls.push(`${request.method} ${path}`)
      if (path === '/health') return Promise.resolve(Response.json({ status: 'ok', demo: true }))
      if (backend.resetting) return Promise.resolve(resetting())
      if (path === '/auth/me') return Promise.resolve(backend.signedOut ? signedOut() : signedIn())
      return Promise.resolve(Response.json({ items: ['Sample Freight Pty Ltd'] }))
    }),
  )
  return backend
}

/** A page with one read and one save, under the connection bar, with the app's own query client. */
function Page() {
  const list = useQuery({
    queryKey: ['sample-list'],
    queryFn: async ({ signal }) => unwrap(await api.GET('/lead-finder/leads', { signal })),
  })
  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/schedules/{schedule_id}/run', {
          params: { path: { schedule_id: 'sample' } },
        }),
      ),
    onError: toastProblem,
  })
  return (
    <>
      <ConnectionBar />
      {list.error ? <ErrorState error={list.error} context="The list couldn't be loaded." /> : null}
      {list.data ? <p>The list is here</p> : null}
      <button
        type="button"
        onClick={() => {
          save.mutate()
        }}
      >
        Save it
      </button>
      {save.isSuccess ? <p>Saved</p> : null}
      <Toaster />
    </>
  )
}

function renderPage(client: QueryClient = createQueryClient()) {
  const view = render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  )
  return { ...view, client }
}

const bar = (): HTMLElement | null => document.querySelector('[data-slot=connection-bar]')

afterEach(() => {
  toast.dismiss()
})

describe('what kind of failure the demo’s reset is', () => {
  it('is its own kind, only for a 503 with the server’s code', () => {
    expect(problemKind(problem())).toBe('resetting')
    expect(problemKind(new ApiProblem({ title: 't', status: 503, code: 'busy' }))).toBe('busy')
    expect(problemKind(new ApiProblem({ title: 't', status: 503 }))).toBe('server')
    // The reset that couldn't finish is an answer to "Reset now", shown by its own button.
    expect(
      problemKind(new ApiProblem({ title: 't', status: 503, code: 'demo_reset_failed' })),
    ).toBe('server')
    expect(problemKind(new ApiProblem({ title: 't', status: 409, code: DEMO_RESETTING }))).toBe(
      'answer',
    )
  })

  it('is not retried by the read itself: the connection’s check asks again', () => {
    expect(shouldRetry(0, problem())).toBe(false)
    expect(shouldRetry(0, new ApiProblem({ title: 't', status: 503 }))).toBe(true)
  })

  it('gets a calm page, never an error page', () => {
    expect(errorPageKind(problem())).toBe('resetting')
  })

  it('tells a failed save the server’s own words', () => {
    expect(changeDetail(problem())).toBe(BODY.detail)
  })
})

describe('a read while the demo resets', () => {
  it('shows one calm line at once, waits, and runs again by itself when the reset is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const backend = demoBackend()
    const { client } = renderPage()

    // At once, with no retries first: the bar's calm line, in the server's words.
    await waitFor(() => {
      expect(bar()).not.toBeNull()
    })
    expect(backend.calls.filter((call) => call === 'GET /lead-finder/leads')).toHaveLength(1)
    expect(bar()).toHaveAttribute('data-state', 'resetting')
    expect(bar()).toHaveTextContent('The demo is resetting. This takes under a minute.')
    // The calm colour of "updating", never the warning one.
    expect(bar()).toHaveClass('bg-accent-soft', 'text-accent-ink')
    expect(bar()).not.toHaveClass('bg-review-soft')
    expect(connectionOf(client).get().state).toBe('resetting')

    // The card that couldn't load is a quiet line with the server's words: no red box.
    const card = document.querySelector('[data-slot=error-state]')
    expect(card).toHaveAttribute('role', 'status')
    expect(card).toHaveTextContent(BODY.title)
    expect(card).toHaveTextContent(BODY.detail)
    expect(card?.className).not.toMatch(/destructive/)
    expect(screen.queryByRole('alert')).toBeNull()

    // Still resetting at the first check: it asks who is signed in, because health stays open.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_EVERY_MS)
    })
    expect(backend.calls).toContain('GET /auth/me')
    expect(backend.calls).not.toContain('GET /health')
    expect(bar()).toHaveAttribute('data-state', 'resetting')
    expect(screen.queryByText('The list is here')).toBeNull()

    // Done: the next check finds it, the bar goes, and the read runs again by itself.
    backend.resetting = false
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_EVERY_MS)
    })
    expect(await screen.findByText('The list is here')).toBeInTheDocument()
    expect(bar()).toBeNull()
    expect(document.querySelector('[data-slot=error-state]')).toBeNull()
  })

  it('reads every page’s data again once the reset is done, not only what failed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const backend = demoBackend('up')
    const { client } = renderPage()
    await screen.findByText('The list is here')
    // Another page's list, read before the reset, and fine at the time.
    client.setQueryData(['another-list'], ['before the reset'])

    backend.resetting = true
    await act(async () => {
      await client.refetchQueries({ queryKey: ['sample-list'] })
    })
    await waitFor(() => {
      expect(bar()).toHaveAttribute('data-state', 'resetting')
    })

    backend.resetting = false
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_EVERY_MS)
    })
    await waitFor(() => {
      expect(bar()).toBeNull()
    })
    expect(client.getQueryState(['another-list'])?.isInvalidated).toBe(true)
  })

  it('"Try now" asks at once', async () => {
    const backend = demoBackend()
    renderPage()
    await waitFor(() => {
      expect(bar()).not.toBeNull()
    })
    backend.resetting = false
    act(() => {
      screen.getByRole('button', { name: 'Try now' }).click()
    })
    expect(await screen.findByText('The list is here')).toBeInTheDocument()
    expect(bar()).toBeNull()
  })
})

describe('a save pressed while the demo resets', () => {
  it('says the server’s words in a plain toast, and can be pressed again', async () => {
    const backend = demoBackend('up')
    renderPage()
    await screen.findByText('The list is here')

    backend.resetting = true
    act(() => {
      screen.getByRole('button', { name: 'Save it' }).click()
    })
    const said = (await screen.findByText(BODY.detail)).closest('[data-sonner-toast]')
    expect(said).toHaveTextContent(BODY.title)
    expect(said).not.toHaveAttribute('data-type', 'error')
    expect(screen.queryByRole('alert')).toBeNull()
    // The bar says it too, calmly.
    expect(bar()).toHaveAttribute('data-state', 'resetting')

    // Pressed again inside the server's wait: the same words, and nothing more is asked.
    const sent = backend.calls.length
    act(() => {
      screen.getByRole('button', { name: 'Save it' }).click()
    })
    await waitFor(() => {
      expect(screen.getAllByText(BODY.detail).length).toBeGreaterThan(0)
    })
    expect(backend.calls).toHaveLength(sent)

    // The reset is done: the bar's check finds it, and the save goes through.
    backend.resetting = false
    act(() => {
      screen.getByRole('button', { name: 'Try now' }).click()
    })
    await waitFor(() => {
      expect(bar()).toBeNull()
    })
    act(() => {
      screen.getByRole('button', { name: 'Save it' }).click()
    })
    expect(await screen.findByText('Saved')).toBeInTheDocument()
    expect(backend.calls.filter((call) => call.startsWith('POST'))).toHaveLength(2)
  })

  it('keeps an error toast for a real failure', async () => {
    render(<Toaster />)
    act(() => {
      toastProblem(new ApiProblem({ title: 'Sample failure', status: 500, detail: 'It broke.' }))
    })
    const said = (await screen.findByText('Sample failure')).closest('[data-sonner-toast]')
    expect(said).toHaveAttribute('data-type', 'error')
  })
})

describe('opening the site while the demo resets', () => {
  it('shows a calm page instead of the app, and the app by itself when the reset is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const backend = demoBackend()
    const client = createQueryClient()
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <RequireSignIn>
              <p>The app</p>
            </RequireSignIn>
          ),
        },
      ],
      { initialEntries: ['/'] },
    )
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const title = await screen.findByRole('heading', { level: 1, name: WORDS.resetting.title })
    expect(title).toBeInTheDocument()
    expect(screen.getByText(WORDS.resetting.detail)).toBeInTheDocument()
    // A status, never an alert, and none of the error page's words.
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/Something went wrong|Details for support/)).toBeNull()
    expect(screen.queryByText('The app')).toBeNull()
    expect(screen.getByRole('button', { name: 'Try now' })).toBeInTheDocument()

    backend.resetting = false
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_EVERY_MS)
    })
    expect(await screen.findByText('The app')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: WORDS.resetting.title })).toBeNull()
  })
})

describe('the error box', () => {
  it('is the quiet line for the reset, and the red box for anything else', () => {
    const { rerender } = render(<ErrorState error={problem()} />)
    const quiet = document.querySelector('[data-slot=error-state]')
    expect(quiet).toHaveAttribute('role', 'status')
    expect(quiet).toHaveAttribute('data-code', DEMO_RESETTING)
    expect(quiet).toHaveTextContent(BODY.detail)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

    rerender(<ErrorState error={new ApiProblem({ title: 'Sample failure', status: 500 })} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Sample failure')
  })
})

describe('how often the site asks during a reset (PLAN-V39 T4-3, F1)', () => {
  const asked = (backend: { calls: string[] }, call: string): number =>
    backend.calls.filter((one) => one === call).length

  /** A signed-in page whose list asks again every second, as a live page's does. */
  function Polling() {
    const list = useQuery({
      queryKey: ['sample-poll'],
      queryFn: async ({ signal }) => unwrap(await api.GET('/lead-finder/leads', { signal })),
      refetchInterval: 1000,
    })
    return (
      <>
        <ConnectionBar />
        <p>{list.isError ? 'The list waits' : list.data ? 'The list is here' : 'Reading'}</p>
      </>
    )
  }

  it('asks once, then once every 10 seconds, on a signed-in page that polls', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const backend = demoBackend()
    render(
      <QueryClientProvider client={createQueryClient()}>
        <Polling />
      </QueryClientProvider>,
    )
    await screen.findByText('The list waits')
    expect(bar()).toHaveAttribute('data-state', 'resetting')

    // Nine seconds of a reset: the page's own poll fires nine times, and none leaves the browser.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000)
    })
    expect(backend.calls).toEqual(['GET /lead-finder/leads'])

    // At ten seconds the connection asks once. Still resetting: ten more seconds of nothing.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500)
    })
    expect(asked(backend, 'GET /auth/me')).toBe(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000)
    })
    expect(backend.calls).toHaveLength(2)

    // Done: the next check finds it, and the list reads again by itself.
    backend.resetting = false
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500)
    })
    expect(await screen.findByText('The list is here')).toBeInTheDocument()
    expect(bar()).toBeNull()
  })

  it('never loops on the sign-in page: the form stays, calm, with the band and the title', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) })
    const backend = demoBackend()
    const router = createMemoryRouter([{ path: '/login', element: <LoginPage /> }], {
      initialEntries: ['/login'],
    })
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    // The form is there and can be typed into.
    const email = await screen.findByLabelText('Email or username')
    await user.type(email, 'jo@example.test')
    expect(email).toHaveValue('jo@example.test')
    // The band, the title and one calm line, though "who is signed in" can't answer.
    await waitFor(() => {
      expect(document.querySelector('[data-slot=demo-band]')).not.toBeNull()
    })
    expect(document.title.startsWith('Demo · ')).toBe(true)
    expect(bar()).toHaveAttribute('data-state', 'resetting')
    expect(bar()).toHaveTextContent('The demo is resetting.')
    expect(screen.queryByRole('alert')).toBeNull()

    // Eight seconds in: "who is signed in" was asked once, and the open health check once.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000)
    })
    expect(asked(backend, 'GET /auth/me')).toBe(1)
    expect(asked(backend, 'GET /health')).toBe(1)
    expect(backend.calls).toHaveLength(2)
    expect(email).toHaveValue('jo@example.test')

    // Sign in pressed during the reset: the server's words, calmly, and nothing leaves the browser.
    await user.type(screen.getByLabelText('Password'), 'a long phrase of words')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    const said = await screen.findByText(`${BODY.title}. ${BODY.detail}`)
    expect(said.closest('[role=status]')).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/didn't answer/)).toBeNull()
    expect(backend.calls).toHaveLength(2)

    // Still resetting at the 10 second check: one more question, no more.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(asked(backend, 'GET /auth/me')).toBe(2)
    expect(backend.calls.filter((call) => call !== 'GET /health')).toHaveLength(2)

    // Done: the line goes by itself, and the band stays (the health answer says this is the demo).
    backend.resetting = false
    backend.signedOut = true
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    await waitFor(() => {
      expect(bar()).toBeNull()
    })
    expect(document.querySelector('[data-slot=demo-band]')).not.toBeNull()
    expect(screen.getByLabelText('Email or username')).toHaveValue('jo@example.test')
  })

  it('a good health answer alone never ends a reset', async () => {
    const backend = demoBackend()
    const client = createQueryClient()
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(connectionOf(client).get().state).toBe('resetting')
    })
    // The open health check answers 200 during the reset, as the real one does.
    await client.fetchQuery({
      queryKey: ['health', 'sample'],
      queryFn: async () => unwrap(await api.GET('/health')),
    })
    expect(connectionOf(client).get().state).toBe('resetting')
    expect(asked(backend, 'GET /lead-finder/leads')).toBe(1)
  })
})

describe('a form refused during a reset (PLAN-V39 T4-3, F7)', () => {
  /** A form that keeps its refusal in a box until the next press, as New claim does. */
  function Form() {
    const send = useMutation({
      mutationFn: async () =>
        unwrap(
          await api.POST('/schedules/{schedule_id}/run', {
            params: { path: { schedule_id: 'sample' } },
          }),
        ),
    })
    return (
      <>
        <ConnectionBar />
        {send.error ? <ErrorState error={send.error} context="The claim wasn't sent." /> : null}
        <button
          type="button"
          onClick={() => {
            send.mutate()
          }}
        >
          Send claim
        </button>
        {send.isSuccess ? <p>Sent</p> : null}
      </>
    )
  }

  it('says the reset is over once it is, and that the claim still wasn’t sent', async () => {
    const backend = demoBackend()
    render(
      <QueryClientProvider client={createQueryClient()}>
        <Form />
      </QueryClientProvider>,
    )
    act(() => {
      screen.getByRole('button', { name: 'Send claim' }).click()
    })
    const box = await waitFor(() => {
      const found = document.querySelector('[data-slot=error-state]')
      expect(found).not.toBeNull()
      return found
    })
    expect(box).toHaveTextContent('The demo is resetting')
    expect(box).toHaveTextContent("The claim wasn't sent.")
    expect(box).toHaveTextContent(BODY.detail)

    // The reset ends. The box is still there: its words are true now too.
    backend.resetting = false
    act(() => {
      screen.getByRole('button', { name: 'Try now' }).click()
    })
    await waitFor(() => {
      expect(bar()).toBeNull()
    })
    expect(box).toHaveTextContent('The demo was resetting')
    expect(box).toHaveTextContent("The claim wasn't sent.")
    expect(box).toHaveTextContent('It is done now. Try again.')
    expect(box).not.toHaveTextContent('The demo is resetting')
    expect(box).toHaveAttribute('role', 'status')

    act(() => {
      screen.getByRole('button', { name: 'Send claim' }).click()
    })
    expect(await screen.findByText('Sent')).toBeInTheDocument()
    expect(document.querySelector('[data-slot=error-state]')).toBeNull()
  })
})
