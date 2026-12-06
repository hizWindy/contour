/**
 * A company's own page (PLAN-V10 B5): on a phone "Prep a call" is a bar fixed at the bottom of the
 * screen, and the page keeps room for it, so what the keyboard lands on is never under it (WCAG
 * 2.2 2.4.11). The bar is there from the first frame, greyed out until the company is in, so the
 * page's top doesn't jump (PLAN-V33 T5-4). Made-up names only.
 */
import type { QueryClient } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions, CompanyDetail } from '@/api/types'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asPhone } from '@/test/screen'
import CompanyPage from './company-page'

function detail(): CompanyDetail {
  return {
    key: '101',
    source: 'hubspot',
    name: 'Sample Logistics Pty Ltd',
    domain: 'samplelogistics.com.au',
    website: null,
    city: 'Perth',
    state: 'WA',
    industry: 'Logistics and Supply Chain',
    staff: 300,
    linkedin_staff: null,
    description: null,
    owner: 'Levi',
    lifecycle_stage: null,
    last_talk: '2026-10-01',
    last_talk_note: null,
    next_lease_end: '2027-06-30',
    deal: 'open',
    hubspot_url: null,
    offices: [],
    deals: [],
    notes: [],
    people: [],
    calls: [],
    people_status: 'ready',
    lead: null,
  }
}

/** Call notes' switches, on. */
function notesOn(): CallNoteOptions {
  return {
    enabled: true,
    ai_enabled: false,
    sending_ready: false,
    waiting_for: 'Waiting for HubSpot write access.',
    outcomes: ['Connected', 'No answer'],
    fields: [],
    soft_seconds: 180,
    max_chars: 6000,
    voice_tool: 'browser_model',
  }
}

/**
 * The company answers (once `companyIn` is done, when given). Call notes' switches answer `notes`;
 * without it they aren't there (call notes off, as before they were merged), like anything else.
 */
function mockServer({
  notes,
  companyIn,
}: { notes?: CallNoteOptions; companyIn?: Promise<void> } = {}): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname
      if (path === '/api/v1/companies/101') {
        await companyIn
        return Response.json(detail())
      }
      if (path === '/api/v1/companies/call-notes/options' && notes) return Response.json(notes)
      return Response.json(
        { title: 'Not found', detail: 'Not here.', status: 404, code: 'not_found' },
        { status: 404 },
      )
    }),
  )
}

/** Who is signed in, known from the start, as it is inside the app's frame (sign-in off). */
function signInKnown(): QueryClient {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
  return queryClient
}

/** A company that answers only when the test says so. */
function heldCompany(): { companyIn: Promise<void>; arrive: () => void } {
  let arrive: () => void = () => undefined
  const companyIn = new Promise<void>((resolve) => {
    arrive = resolve
  })
  return { companyIn, arrive }
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>
}

function renderPage(route = '/companies/101', queryClient?: QueryClient) {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/companies/:key" element={<CompanyPage />} />
      </Routes>
      <Where />
    </>,
    { route, ...(queryClient ? { queryClient } : {}) },
  )
}

describe("a company's own page", () => {
  it('on a phone keeps what the keyboard lands on above "Prep a call" at the bottom', async () => {
    asPhone()
    mockServer()
    renderPage()
    const prep = await screen.findByRole('button', { name: 'Prep a call' })
    expect(prep.closest('[data-slot=prep-bar]')).toHaveClass('fixed', 'bottom-0')
    expect(document.documentElement.style.scrollPaddingBottom).toBe('7rem')
  })

  it('on a phone has the bar from the first frame, greyed out until the company is in (PLAN-V33 T5-4)', async () => {
    asPhone()
    const company = heldCompany()
    mockServer({ notes: notesOn(), companyIn: company.companyIn })
    renderPage('/companies/101', signInKnown())
    // The first frame: no company yet, but the bar and its room are there, so nothing jumps.
    const prep = screen.getByRole('button', { name: 'Prep a call' })
    const log = screen.getByRole('button', { name: 'Log call' })
    expect(prep.closest('[data-slot=prep-bar]')).toHaveClass('fixed', 'bottom-0')
    expect(prep).toBeDisabled()
    expect(log).toBeDisabled()
    expect(document.documentElement.style.scrollPaddingBottom).toBe('7rem')

    company.arrive()
    await screen.findByRole('heading', { level: 1, name: 'Sample Logistics Pty Ltd' })
    await waitFor(() => {
      expect(log).toBeEnabled()
    })
    expect(prep).toBeEnabled()
    // The same buttons in the same bar: it came with the page.
    expect(screen.getByRole('button', { name: 'Prep a call' })).toBe(prep)
  })

  it('on a phone drops Log call from the bar when call notes are off, and keeps Prep a call', async () => {
    asPhone()
    mockServer({ notes: { ...notesOn(), enabled: false } })
    renderPage('/companies/101', signInKnown())
    expect(screen.getByRole('button', { name: 'Log call' })).toBeDisabled()
    await screen.findByRole('heading', { level: 1, name: 'Sample Logistics Pty Ltd' })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Log call' })).toBeNull()
    })
    expect(screen.getByRole('button', { name: 'Prep a call' })).toBeEnabled()
  })

  it('on a phone takes the bar away when the company can’t be loaded', async () => {
    asPhone()
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json(
            { title: 'Not found', detail: 'Not here.', status: 404, code: 'not_found' },
            { status: 404 },
          ),
        ),
      ),
    )
    renderPage('/companies/101', signInKnown())
    expect(screen.getByRole('button', { name: 'Prep a call' })).toBeDisabled()
    await screen.findByText("This company couldn't be loaded.")
    expect(document.querySelector('[data-slot=prep-bar]')).toBeNull()
    expect(document.documentElement.style.scrollPaddingBottom).toBe('')
  })

  it('on a phone makes the website link 44px tall, its words level with the facts beside it (PLAN-V33 T5-5)', async () => {
    asPhone()
    mockServer()
    renderPage()
    const website = await screen.findByRole('link', { name: /^samplelogistics\.com\.au/ })
    expect(website).toHaveClass('touch:min-h-11', 'touch:pb-6')
  })

  it('on a laptop has no bar at the bottom, so the page keeps no room for one', async () => {
    mockServer()
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'Sample Logistics Pty Ltd' })
    expect(document.querySelector('[data-slot=prep-bar]')).toBeNull()
    expect(document.documentElement.style.scrollPaddingBottom).toBe('')
  })

  it('opens call prep with ?prep=1 (research in the Assistant, PLAN-V27 T4-2), then drops it', async () => {
    mockServer()
    renderPage('/companies/101?prep=1')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/companies\/101$/)
    })
  })
})
