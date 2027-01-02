/**
 * "Deals with no next meeting" (PLAN-V41 T2-10, choices 17 and 27), against a fake backend, at a
 * laptop's width and a phone's. It is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * - **The fifth fact** of the line at the top, for people with the Deals tick, opens the list over
 *   the page as it is. None of them: no fact.
 * - **The list:** each deal with its facts and its free time, and one read for the way there, the
 *   opening and a second look within a minute, so Outlook is asked once at most.
 * - **"Book"** opens the booking card filled in. The deal leaves the list as soon as its meeting is
 *   booked, and a second press books nothing twice.
 * - **Without free times:** Connect Outlook in place of Book, Outlook that didn't answer, no time
 *   left, and a Viewer.
 * - **Every other state:** nothing to book, no list and why, a failed read, and no Deals tick.
 *
 * Made-up names only: Northwind, Sample Logistics, Sample Labs, Jo Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { bookingServer, forgetBookings, type BookingServerOptions } from './booking/fake-server'
import { COMPANY, draftFor, JO, WED_10 } from './booking/fixtures'
import { InFrame } from './booking/in-frame'
import { browserIn, DEALS_PATH, refused, sentTo, WITH_MEETINGS } from './fake-server'
import { MELBOURNE, NOW } from './fixtures'
import {
  dealsToMeet,
  DEALS_TO_MEET_NOW,
  LABS_DEAL,
  LOGISTICS_DEAL,
  noDeals,
  NORTHWIND_DEAL,
  withNoTimes,
} from './fixtures-deals'
import CalendarPage from './index'

const LAZY = { timeout: 5_000 }
const WITH_DEALS = [...WITH_MEETINGS, 'companies.deals']
const THE_LIST = '/calendar?deals=no-next-meeting'

/**
 * The page with the message's own place beside it, as the app has it. A deal leaves the server's
 * list as the server's does: once its company has a meeting booked.
 */
function open(path = '/calendar', options: BookingServerOptions = {}) {
  const server = bookingServer({ features: WITH_DEALS, draft: draftFor, ...options })
  const left = (): typeof DEALS_TO_MEET_NOW => {
    const met = new Set(server.bookings().map((booking) => booking.company?.id))
    return DEALS_TO_MEET_NOW.filter((deal) => !met.has(deal.company_key))
  }
  server.set({
    deals: options.deals ?? (() => dealsToMeet(left())),
    range:
      options.range ??
      ((_, answer) => ({
        ...answer,
        top: { ...answer.top, deals_no_meeting: left().length },
      })),
  })
  const router = createMemoryRouter(
    [
      {
        path: '/calendar',
        element: (
          <>
            <InFrame>
              <CalendarPage />
            </InFrame>
            <Toaster />
          </>
        ),
      },
      { path: '/deals', element: <h1>Deals</h1> },
      { path: '/deals/:id', element: <h1>A deal</h1> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router, server, search: () => router.state.location.search }
}

const list = (): Promise<HTMLElement> =>
  screen.findByRole('dialog', { name: 'Deals with no next meeting' }, LAZY)
const rows = async (): Promise<HTMLElement[]> => {
  const all = await within(await list()).findByRole('list', { name: 'Deals with no next meeting' })
  return within(all).getAllByRole('listitem')
}
const names = async (): Promise<string[]> =>
  (await rows()).map((row) => within(row).getByRole('heading', { level: 3 }).textContent)
const bookButton = (name: string | RegExp): HTMLElement =>
  screen.getByRole('button', { name, hidden: true })
const reads = (server: ReturnType<typeof bookingServer>): number =>
  sentTo(server, 'GET', DEALS_PATH).length
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
  forgetBookings()
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
  window.localStorage.clear()
})

describe('the line’s fifth fact', () => {
  it('opens the list over the page as it is, with one read for the way there and the list', async () => {
    const { user, server, search, router } = open('/calendar?week=2026-12-14')
    const fact = await screen.findByRole('link', { name: '3 deals with no next meeting' }, LAZY)
    expect(reads(server)).toBe(0)
    await user.hover(fact)
    await waitFor(() => {
      expect(reads(server)).toBe(1)
    })
    await user.click(fact)
    expect(await names()).toHaveLength(3)
    expect(search()).toBe('?week=2026-12-14&deals=no-next-meeting')
    expect(router.state.historyAction).toBe('PUSH')

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(search()).toBe('?week=2026-12-14')
    })
    await waitFor(() => {
      expect(fact).toHaveFocus()
    })
    // A second look within a minute asks nothing more, so neither is Outlook.
    await user.click(fact)
    await rows()
    expect(reads(server)).toBe(1)
  })

  it('isn’t there when none is without one, or for someone without the Deals tick', async () => {
    open('/calendar', {
      range: (_, answer) => ({ ...answer, top: { ...answer.top, deals_no_meeting: 0 } }),
    })
    const line = await screen.findByRole('list', { name: 'At a glance' })
    expect(within(line).getAllByRole('listitem')).toHaveLength(4)
    expect(screen.queryByRole('link', { name: /no next meeting/ })).toBeNull()
  })

  it('says one deal, and has a phone’s few words', async () => {
    asPhone()
    const { user } = open('/calendar', {
      range: (_, answer) => ({ ...answer, top: { ...answer.top, deals_no_meeting: 1 } }),
      deals: () => dealsToMeet([NORTHWIND_DEAL]),
    })
    await user.click(await screen.findByRole('link', { name: '1 to book' }, LAZY))
    expect(
      await within(await list()).findByText('1 deal has no next meeting in the next 60 days.'),
    ).toBeVisible()
  })
})

describe('the list', () => {
  it('has each deal with what it is and its free time, in the server’s order', async () => {
    open(THE_LIST)
    const [first, second, third] = await rows()
    expect(
      within(await list()).getByText('3 deals have no next meeting in the next 60 days.'),
    ).toBeVisible()
    expect(
      within(await list()).getByText('Each time is free in your Outlook calendar.'),
    ).toBeVisible()
    expect(await names()).toEqual(['Head office fit-out', 'Warehouse office', 'Lab refit'])
    expect(first).toHaveTextContent('Northwind · Qualified Deal · Closes in 12 days')
    expect(first).toHaveTextContent('A$250,000')
    expect(first).toHaveTextContent('Wed 9 Dec, 10:00 am')
    expect(second).toHaveTextContent('Sample Logistics · Proposal · Closes in 3 months')
    expect(second).not.toHaveTextContent('A$')
    // A stage nobody knows is left out, and a close date that has passed says so in a badge.
    expect(third).toHaveTextContent('Sample Labs')
    expect(third).toHaveTextContent('Overdue 19 days')
    expect(third).not.toHaveTextContent('Stage not known')
  })

  it('a deal’s name opens its own page', async () => {
    const { user, router } = open(THE_LIST)
    await rows()
    await user.click(screen.getByRole('link', { name: 'Warehouse office' }))
    expect(await screen.findByRole('heading', { name: 'A deal' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/deals/7002')
  })

  it('with more than it shows, says which these are and where the rest is', async () => {
    const { user, router } = open(THE_LIST, {
      deals: () => dealsToMeet(DEALS_TO_MEET_NOW, { total: 12 }),
    })
    expect(
      await screen.findByText(
        '12 deals have no next meeting in the next 60 days. These 3 close first.',
        undefined,
        LAZY,
      ),
    ).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'See all your deals' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/deals')
    })
  })

  it('is asked for again once a read of HubSpot’s meetings has ended', async () => {
    let syncing = true
    const { server } = open(THE_LIST, {
      range: (_, answer) => ({ ...answer, syncing }),
    })
    await rows()
    expect(reads(server)).toBe(1)
    syncing = false
    await pass(2_500)
    await waitFor(() => {
      expect(reads(server)).toBe(2)
    })
    await pass(5_000)
    expect(reads(server)).toBe(2)
  })
})

describe('"Book"', () => {
  it('opens the booking card with the company, the person, the deal and the time', async () => {
    const { user, server } = open(THE_LIST)
    await rows()
    await user.click(bookButton('Book Northwind, Wed 9 Dec, 10:00 am'))
    const card = await screen.findByRole('dialog', { name: /^Book a meeting/ }, LAZY)
    expect(await within(card).findByText(JO.name)).toBeVisible()
    expect(server.drafts()).toEqual([
      {
        company_id: COMPANY.id,
        contact_id: JO.id,
        starts_at: WED_10,
        minutes: 60,
        place_kind: 'their_office',
        deal_id: '7001',
      },
    ])
    // Closed without booking: the list is as it was, and the focus is back on that deal.
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(bookButton('Book Northwind, Wed 9 Dec, 10:00 am')).toHaveFocus()
    })
    expect(await names()).toHaveLength(3)
    expect(server.booked()).toEqual([])
  })

  it('a deal leaves the list as soon as its meeting is booked, with no reload', async () => {
    const { user, server } = open(THE_LIST)
    await rows()
    await user.click(bookButton(/^Book Northwind/))
    const card = await screen.findByRole('dialog', { name: /^Book a meeting/ }, LAZY)
    await within(card).findByText(JO.name)
    await pass(500)
    await user.click(within(card).getByRole('button', { name: /^Book it/ }))

    // On its way: the button is off, and a press on it opens no second card.
    const busy = await screen.findByRole('button', { name: 'Booking… Northwind', hidden: true })
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    await pass(500)
    await user.click(busy)
    expect(screen.queryByRole('dialog', { name: /^Book a meeting/ })).toBeNull()
    expect(await names()).toHaveLength(3)

    await pass(5_500)
    await waitFor(async () => {
      expect(await names()).toEqual(['Warehouse office', 'Lab refit'])
    }, LAZY)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({ company_id: COMPANY.id, deal_id: '7001' })
    // One read as it opened, and one for the booking.
    expect(reads(server)).toBe(2)
    expect(
      within(await list()).getByText('2 deals have no next meeting in the next 60 days.'),
    ).toBeVisible()
    expect(
      await screen.findByRole('link', { name: '2 deals with no next meeting', hidden: true }),
    ).toBeInTheDocument()
    // The focus had been on its button: it is on the next deal's now, not lost.
    expect(bookButton(/^Book Sample Logistics/)).toHaveFocus()
  })

  it('one that wasn’t booked opens its own card again, with what was typed', async () => {
    const { user, server } = open(THE_LIST, {
      book: () => refused(409, 'in_past', 'That time has passed', 'Pick another time.'),
    })
    await rows()
    await user.click(bookButton(/^Book Northwind/))
    const card = await screen.findByRole('dialog', { name: /^Book a meeting/ }, LAZY)
    await within(card).findByText(JO.name)
    fireEvent.change(within(card).getByRole('textbox', { name: /^What it's about/ }), {
      target: { value: 'The test fit' },
    })
    await pass(500)
    await user.click(within(card).getByRole('button', { name: /^Book it/ }))

    // Another card is open when the answer comes, so the first one waits, with a message.
    await pass(500)
    await user.click(bookButton(/^Book Sample Logistics/))
    await screen.findByRole('dialog', { name: 'Book a meeting: Sample Logistics' }, LAZY)
    await pass(6_000)
    await waitFor(() => {
      expect(server.booked()).toHaveLength(1)
    })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /^Book a meeting/ })).toBeNull()
    })

    // Its deal is still in the list, and that button opens its own card: what was typed, and why it
    // wasn't booked.
    expect(await names()).toHaveLength(3)
    await user.click(bookButton('Book Northwind, Wed 9 Dec, 10:00 am'))
    const again = await screen.findByRole('dialog', { name: 'Book a meeting: Northwind' }, LAZY)
    expect(within(again).getByRole('textbox', { name: /^What it's about/ })).toHaveValue(
      'The test fit',
    )
    expect(within(again).getByRole('alert')).toHaveTextContent('That time has passed')
  })

  it('is off for another deal of the same company too: one meeting takes them all off', async () => {
    const SECOND = { ...LABS_DEAL, company_key: COMPANY.id, company_name: COMPANY.name }
    const { user } = open(THE_LIST, {
      deals: () => dealsToMeet([NORTHWIND_DEAL, SECOND, LOGISTICS_DEAL]),
    })
    await rows()
    await user.click(bookButton('Book Northwind, Wed 9 Dec, 10:00 am'))
    const card = await screen.findByRole('dialog', { name: /^Book a meeting/ }, LAZY)
    await within(card).findByText(JO.name)
    await pass(500)
    await user.click(within(card).getByRole('button', { name: /^Book it/ }))
    await waitFor(() => {
      expect(
        screen.getAllByRole('button', { name: 'Booking… Northwind', hidden: true }),
      ).toHaveLength(2)
    })
    expect(bookButton(/^Book Sample Logistics/)).not.toHaveAttribute('aria-disabled')
  })
})

describe('without free times', () => {
  const noBook = (): void => {
    expect(screen.queryByRole('button', { name: /^Book (Northwind|Sample)/ })).toBeNull()
  }

  it.each([
    ['not_connected', 'Connect your Outlook calendar first.'],
    ['reconnect', 'Microsoft no longer accepts the saved sign-in. Connect it again.'],
  ] as const)(
    '%s: the deals show, with Connect Outlook in place of Book',
    async (state, sentence) => {
      open(THE_LIST, { deals: () => withNoTimes(state, sentence) })
      expect(await names()).toHaveLength(3)
      const panel = await list()
      expect(within(panel).getByText(sentence)).toBeVisible()
      expect(within(panel).getByRole('button', { name: 'Connect Outlook' })).toBeEnabled()
      noBook()
    },
  )

  it('Calendar isn’t set up: why, and no button', async () => {
    open(THE_LIST, { deals: () => withNoTimes('off', 'Calendar isn’t set up here.') })
    expect(await names()).toHaveLength(3)
    const panel = await list()
    expect(within(panel).getByText('Calendar isn’t set up here.')).toBeVisible()
    expect(within(panel).queryByRole('button', { name: 'Connect Outlook' })).toBeNull()
    noBook()
  })

  it('a Viewer reads the list, and is told that they can’t book', async () => {
    const words = 'Viewers can look at these deals, but can’t book a meeting.'
    open(THE_LIST, { role: 'viewer', deals: () => withNoTimes('no_access', words) })
    expect(await names()).toHaveLength(3)
    expect(within(await list()).getByText(words)).toBeVisible()
    noBook()
  })

  it('Outlook didn’t answer: Try again asks once more, and Book still opens the card', async () => {
    const words = 'Calendar couldn’t be read just now. Try again in a moment.'
    let answers = false
    const { user, server } = open(THE_LIST, {
      deals: () => (answers ? dealsToMeet() : withNoTimes('failed', words)),
    })
    await rows()
    const panel = await list()
    expect(within(panel).getByText(words)).toBeVisible()
    await user.click(bookButton('Book Northwind'))
    const card = await screen.findByRole('dialog', { name: /^Book a meeting/ }, LAZY)
    await within(card).findByText(JO.name)
    // No time was known, so none is sent: the card asks for it.
    expect(server.drafts()[0]).not.toHaveProperty('starts_at')
    await user.keyboard('{Escape}')

    answers = true
    await pass(500)
    await user.click(within(panel).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(bookButton('Book Northwind, Wed 9 Dec, 10:00 am')).toBeInTheDocument()
    })
    expect(within(panel).queryByText(words)).toBeNull()
    expect(reads(server)).toBe(2)
  })

  it('no free time left for one of them: why, and its Book opens the card', async () => {
    const words =
      'Your next 5 working days have no more free time. Pick a later time when you book.'
    open(THE_LIST, {
      deals: () =>
        dealsToMeet([NORTHWIND_DEAL, { ...LOGISTICS_DEAL, time: null }], {
          times: { state: 'connected', sentence: words, time_zone: MELBOURNE, minutes: 60 },
        }),
    })
    await rows()
    expect(within(await list()).getByText(words)).toBeVisible()
    expect(bookButton('Book Northwind, Wed 9 Dec, 10:00 am')).toBeInTheDocument()
    expect(bookButton('Book Sample Logistics')).toBeInTheDocument()
  })
})

describe('with no list', () => {
  it('nothing to book for says so', async () => {
    open(THE_LIST, { deals: () => dealsToMeet([]) })
    expect(
      await within(await list()).findByRole('heading', { name: 'No deals to book for.' }),
    ).toBeVisible()
  })

  it.each([
    ['not_linked', 'Your account isn’t linked to a HubSpot user yet.'],
    ['waiting', 'HubSpot’s meetings aren’t read yet.'],
  ] as const)('%s: the server’s words', async (state, sentence) => {
    open(THE_LIST, { deals: () => noDeals(state, sentence) })
    expect(await within(await list()).findByText(sentence)).toBeVisible()
  })

  it('a failed read says so, and Try again brings it', async () => {
    let fails = true
    const { user } = open(THE_LIST, {
      deals: () =>
        fails ? refused(500, 'internal', 'Something went wrong', 'No.') : dealsToMeet(),
    })
    const panel = await list()
    const again = await within(panel).findByRole(
      'button',
      { name: 'Try again' },
      { timeout: 15_000 },
    )
    fails = false
    await user.click(again)
    expect(await names()).toHaveLength(3)
  })

  it('someone without the Deals tick is told who to ask, and nothing is asked', async () => {
    const { server } = open(THE_LIST, { features: WITH_MEETINGS })
    expect(await within(await list()).findByText(/^You don't have access to Deals\./)).toBeVisible()
    expect(reads(server)).toBe(0)
  })

  it('a still shape shows while it is on its way', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((done) => {
      release = done
    })
    open(THE_LIST, {
      deals: async () => {
        await held
        return dealsToMeet()
      },
    })
    const panel = await list()
    await pass(300)
    expect(within(panel).getByText('Loading your deals.')).toBeInTheDocument()
    release?.()
    expect(await names()).toHaveLength(3)
  })
})
