/**
 * What a panel over the Calendar tab shows while it goes out (PLAN-V41 T2-11, the browser round's
 * 15d): its title and its words stay until it has gone, so nothing empties under the reader, and a
 * phone's sheet keeps its height.
 *
 * jsdom has no animations, so these tests give the panel one: it stays drawn once it is closed.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { bookingServer } from './booking/fake-server'
import { BOOKING_ID, NORTHWIND_BOOKING } from './booking/fixtures'
import {
  browserIn,
  calendarServer,
  refused,
  sentTo,
  SUMMARY_PATH,
  WITH_MEETINGS,
  type CalendarServerOptions,
} from './fake-server'
import { MELBOURNE, NOW, THIS_MONDAY } from './fixtures'
import { dealsToMeet } from './fixtures-deals'
import CalendarPage from './index'

/** Each panel's code is fetched the first time it opens. */
const LAZY = { timeout: 5_000 }

/** Every dialog has one animation as it comes and another as it goes, as the site's styles give it. */
function slowToLeave(): void {
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const styles = real(element, pseudo)
    if (!element.matches('[role="dialog"]')) return styles
    return new Proxy(styles, {
      get: (on, name) => {
        if (name === 'animationName') return `panel-${element.getAttribute('data-state') ?? ''}`
        const value = Reflect.get(on, name, on) as unknown
        return typeof value === 'function' ? (value.bind(on) as unknown) : value
      },
    })
  })
}

function open(address: string, options: CalendarServerOptions = {}) {
  const server = calendarServer({
    features: [...WITH_MEETINGS, 'companies.deals'],
    hubspot: 'linked',
    deals: () => dealsToMeet(),
    ...options,
  })
  return { ...openPage(address), server }
}

function openPage(address: string) {
  const router = createMemoryRouter([{ path: '/calendar', element: <CalendarPage /> }], {
    initialEntries: [address],
  })
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** Closes it, and waits until its address has gone. It is still drawn then. */
async function leaving(user: UserEvent, box: HTMLElement): Promise<void> {
  await user.click(within(box).getByRole('button', { name: 'Close' }))
  await waitFor(() => {
    expect(box).toHaveAttribute('data-state', 'closed')
  })
  await pass(300)
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  slowToLeave()
})

afterEach(() => {
  window.localStorage.clear()
})

describe.each([
  ['on a laptop', asLaptop],
  ['on a phone', asPhone],
])('%s', (_, screenOf) => {
  beforeEach(screenOf)

  it.each([
    ['a meeting', '?meeting=meeting%3A9005', /^Sample Logistics/, 'Sample Logistics growth plans'],
    [
      'a meeting that isn’t there any more',
      '?meeting=meeting%3A1',
      'Client meeting',
      "This meeting isn't here.",
    ],
    ['the Summary', `?summary=${THIS_MONDAY}`, /^Your week/, '4 client meetings. One is with'],
    ['the deals', '?deals=no-next-meeting', /^Deals/, 'Head office fit-out'],
  ])('%s keeps its words', async (_name, address, title, words) => {
    const { user } = open(`/calendar${address}`)
    const box = await screen.findByRole('dialog', { name: title }, LAZY)
    await waitFor(() => {
      expect(box).toHaveTextContent(words)
    })
    const before = box.textContent

    await leaving(user, box)
    expect(box).toBeInTheDocument()
    expect(box).toHaveTextContent(before)
  })

  it('the brief before a meeting keeps its words', async () => {
    bookingServer({ features: WITH_MEETINGS, bookings: [NORTHWIND_BOOKING] })
    const { user } = openPage(`/calendar?booking=${BOOKING_ID}`)
    const box = await screen.findByRole('dialog', { name: /^Before the meeting/ }, LAZY)
    await within(box).findByRole('button', { name: 'Move' }, LAZY)
    const before = box.textContent

    await leaving(user, box)
    expect(box).toHaveTextContent(before)
  })
})

describe('the Summary', () => {
  beforeEach(asLaptop)

  it('keeps what went wrong too', async () => {
    const { user } = open(`/calendar?summary=${THIS_MONDAY}`, {
      summary: () => refused(403, 'no_access', 'Not for you', 'The summary isn’t here.'),
    })
    const box = await screen.findByRole('dialog', {}, LAZY)
    await within(box).findByText("We couldn't load your summary.")
    await leaving(user, box)
    expect(box).toHaveTextContent("We couldn't load your summary.")
  })

  it('is read no more once it is closed', async () => {
    const { user, server } = open(`/calendar?summary=${THIS_MONDAY}`)
    const box = await screen.findByRole('dialog', {}, LAZY)
    await within(box).findByText(/^4 client meetings/)
    await leaving(user, box)
    // The page itself reads it ahead once, as it goes quiet.
    await pass(30_000)
    const asked = sentTo(server, 'GET', SUMMARY_PATH).length
    await pass(180_000)
    expect(sentTo(server, 'GET', SUMMARY_PATH)).toHaveLength(asked)
  })
})
