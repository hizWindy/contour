/**
 * The Demo band and the tab's title (PLAN-V39 T3-2, choices 15 and 16): both show only when the
 * server says this is the demo site, on a phone and on a laptop, and never on live. A fake server.
 */
import { screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { connectionOf } from '@/api/connection'
import LoginPage from '@/auth/login-page'
import WelcomePage from '@/auth/welcome-page'
import { SAMPLE_USER, signedOut, stubAuthBackend } from '@/test/fake-auth'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { AppFrame } from './app-frame'
import { DEMO_BAND_OVER_PAGE } from './demo-band'

const WORDS = 'Demo site · Made-up data. Nothing here reaches HubSpot, email or Claude.'
const SECOND = 'Nothing here reaches HubSpot, email or Claude.'

const band = () => document.querySelector('[data-slot=demo-band]')

/** Who-am-I's answer for someone signed in, as the demo's server or live's sends it. */
function me(demo: boolean | undefined): Response {
  return Response.json({
    auth_required: true,
    user: { ...SAMPLE_USER, apps: [], features: [] },
    session: null,
    ...(demo === undefined ? {} : { demo }),
  })
}

/** The public health answer, which the pages before sign-in read. */
function health(demo: boolean | undefined) {
  return (url: URL): Response | undefined =>
    url.pathname.endsWith('/health')
      ? Response.json({
          status: 'ok',
          database: 'ok',
          pgvector: 'ok',
          apps: [],
          ...(demo === undefined ? {} : { demo }),
        })
      : undefined
}

function renderFrame(answer: Response) {
  stubAuthBackend({ me: answer })
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <AppFrame />,
        handle: { crumb: 'Home' },
        children: [{ index: true, element: <p>The home page</p> }],
      },
    ],
    { initialEntries: ['/'] },
  )
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

function renderOutside(path: '/login' | '/welcome', demo: boolean | undefined) {
  stubAuthBackend({ me: signedOut(), other: health(demo) })
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage /> },
      { path: '/welcome', element: <WelcomePage /> },
    ],
    { initialEntries: [path] },
  )
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

afterEach(() => {
  document.title = ''
})

describe('the Demo band in the app frame', () => {
  it.each([390, 1440])('shows on the demo site at %i px, above the top bar', async (width) => {
    asWidth(width)
    renderFrame(me(true))
    expect(await screen.findByText('The home page')).toBeInTheDocument()

    const line = screen.getByRole('note')
    expect(line).toBe(band())
    expect(line).toHaveTextContent(WORDS)
    // Solid Ink, never glass, and none of the connection bar's colours.
    expect(line).toHaveClass('bg-foreground', 'text-background')
    expect(line.className).not.toMatch(/glass|review|accent/)
    // One line on a phone: the second sentence stays for a screen reader, the rest shows.
    expect(screen.getByText(SECOND)).toHaveClass('max-sm:sr-only')
    // First in the page area: before the top bar.
    const bar = document.querySelector('header')
    expect(bar).not.toBeNull()
    expect(
      line.compareDocumentPosition(bar as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it.each([390, 1440])('puts "Demo · " first in the tab title at %i px', async (width) => {
    asWidth(width)
    renderFrame(me(true))
    await screen.findByText('The home page')
    await waitFor(() => {
      expect(document.title).toBe('Demo · Home - Contour')
    })
  })

  it.each([
    ['says it is not the demo', false],
    ['says nothing about it (an older backend)', undefined],
  ])('shows no band and leaves the title alone when the server %s', async (_words, demo) => {
    for (const width of [390, 1440]) {
      asWidth(width)
      const view = renderFrame(me(demo))
      await screen.findByText('The home page')
      await waitFor(() => {
        expect(document.title).toBe('Home - Contour')
      })
      expect(band()).toBeNull()
      expect(screen.queryByText(/Demo site/)).toBeNull()
      view.unmount()
    }
  })

  it('shows with sign-in off too, when the server says demo', async () => {
    renderFrame(Response.json({ auth_required: false, user: null, session: null, demo: true }))
    await screen.findByText('The home page')
    expect(band()).toHaveTextContent(WORDS)
  })

  it('shows with the connection bar, the band first, and they do not look alike', async () => {
    const { queryClient } = renderFrame(me(true))
    await screen.findByText('The home page')
    connectionOf(queryClient).set('unreachable')

    const connection = await waitFor(() => {
      const found = document.querySelector('[data-slot=connection-bar]')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    const line = band() as HTMLElement
    expect(line).toHaveTextContent(WORDS)
    expect(line.compareDocumentPosition(connection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(connection).toHaveClass('bg-review-soft')
    expect(line).not.toHaveClass('bg-review-soft')
  })

  it('takes "Demo · " off the title again when the band goes', async () => {
    const view = renderFrame(me(true))
    await screen.findByText('The home page')
    await waitFor(() => {
      expect(document.title).toBe('Demo · Home - Contour')
    })
    view.unmount()
    expect(document.title).toBe('Home - Contour')
  })
})

describe('the Demo band before sign-in', () => {
  it('shows on the sign-in page of the demo site, over its top edge, with the title', async () => {
    renderOutside('/login', true)
    await screen.findByRole('heading', { name: 'Welcome back' })
    await waitFor(() => {
      expect(band()).not.toBeNull()
    })
    expect(band()).toHaveTextContent(WORDS)
    // Laid over the page's top edge, with room under it for the reset's calm line.
    expect(band()?.parentElement).toHaveClass(...DEMO_BAND_OVER_PAGE.split(' '))
    expect(document.querySelector('[data-slot=connection-bar]')).toBeNull()
    await waitFor(() => {
      expect(document.title).toBe('Demo · Sign in to Contour HQ')
    })
  })

  it.each([
    ['says it is not the demo', false],
    ['says nothing about it', undefined],
  ])('shows nothing on the sign-in page when the health answer %s', async (_words, demo) => {
    const backend = stubAuthBackend({ me: signedOut(), other: health(demo) })
    const router = createMemoryRouter([{ path: '/login', element: <LoginPage /> }], {
      initialEntries: ['/login'],
    })
    renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
    await screen.findByRole('heading', { name: 'Welcome back' })
    await waitFor(() => {
      expect(backend.calls.some((call) => call.path === '/health')).toBe(true)
    })
    expect(band()).toBeNull()
    expect(document.title).toBe('Sign in to Contour HQ')
    // The sign-in page asks the health answer once, for both of its lines.
    expect(backend.calls.filter((call) => call.path === '/health')).toHaveLength(1)
  })

  it('shows on the Welcome page of the demo site, before a new person sets a password', async () => {
    renderOutside('/welcome', true)
    await waitFor(() => {
      expect(band()).not.toBeNull()
    })
    expect(band()).toHaveTextContent(WORDS)
    await waitFor(() => {
      expect(document.title).toBe('Demo · Welcome to Contour HQ')
    })
  })

  it('shows nothing on the Welcome page of live', async () => {
    renderOutside('/welcome', false)
    await screen.findByRole('heading', { level: 1 })
    await waitFor(() => {
      expect(document.title).toBe('Welcome to Contour HQ')
    })
    expect(band()).toBeNull()
  })
})
