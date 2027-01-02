/**
 * Back on a phone, after a box over Calendar has closed (PLAN-V41 T1-6), with the browser's own
 * history. A box is a step in it, and the address says which box is open. So the address changes
 * only once the step is gone: one Back is then the page before, and never the box again, or an empty
 * one. However it closes, and also when one box leads to the next.
 *
 * It is Tuesday 8 December 2026, 10:15 am in Melbourne. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { meetingHref } from './address'
import { bookingServer, forgetBookings } from './booking/fake-server'
import { BOOKING_ID, NORTHWIND_BOOKING, PAST_BOOKING, PAST_BOOKING_ID } from './booking/fixtures'
import { InFrame } from './booking/in-frame'
import { WITH_MEETINGS } from './fake-server'
import { NOW } from './fixtures'
import { LABS_LAST_FRIDAY } from './fixtures-meetings'
import CalendarPage from './index'

const LAZY = { timeout: 5000 }

/** The step of a sheet is the browser's current entry. */
function onStep(): boolean {
  const state: unknown = window.history.state
  return typeof state === 'object' && state !== null && 'contour-sheet' in state
}

/** Home, and then Calendar at this address. */
function open(address: string) {
  bookingServer({
    bookings: [NORTHWIND_BOOKING, PAST_BOOKING],
    features: [...WITH_MEETINGS, 'companies.call_logs'],
  })
  window.history.pushState(null, '', '/')
  window.history.pushState(null, '', address)
  const router = createBrowserRouter([
    { path: '/', element: <h1>Home</h1> },
    {
      path: '/calendar',
      element: (
        <InFrame>
          <CalendarPage />
        </InFrame>
      ),
    },
  ])
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

type User = ReturnType<typeof open>['user']

const box = (name: string | RegExp): Promise<HTMLElement> =>
  screen.findByRole('dialog', { name }, LAZY)

async function bookItOf(card: HTMLElement): Promise<HTMLElement> {
  const button = within(card).getByRole('button', { name: /^(Book|Move) it/ })
  await waitFor(() => {
    expect(button).toBeEnabled()
  })
  return button
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  forgetBookings()
  asPhone()
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

describe('Back on a phone', () => {
  it.each<[string, string, (user: User) => Promise<void>]>([
    [
      'the booking card, after "Book it"',
      '/calendar?book=1',
      async (user) => {
        await user.click(await bookItOf(await box(/^Book a meeting/)))
      },
    ],
    [
      'the booking card, after its Close',
      '/calendar?book=1',
      async (user) => {
        await user.click(
          within(await box(/^Book a meeting/)).getByRole('button', { name: 'Close' }),
        )
      },
    ],
    [
      'the brief, its Move, and the card that opens',
      `/calendar?booking=${BOOKING_ID}`,
      async (user) => {
        const brief = await box(/^Before the meeting/)
        await user.click(await within(brief).findByRole('button', { name: 'Move' }, LAZY))
        const card = await box(/^Move the meeting/)
        // One is open at a time, and the address is clean before the next one opens.
        expect(screen.getAllByRole('dialog')).toHaveLength(1)
        expect(window.location.search).toBe('')
        await user.click(within(card).getByRole('button', { name: 'Close' }))
      },
    ],
    [
      'the brief, its Cancel, and "Keep it"',
      `/calendar?booking=${BOOKING_ID}`,
      async (user) => {
        const brief = await box(/^Before the meeting/)
        await user.click(await within(brief).findByRole('button', { name: /^Cancel/ }, LAZY))
        await user.click(await screen.findByRole('button', { name: 'Keep it' }, LAZY))
      },
    ],
    [
      '"How did it go?", which closes by itself',
      `/calendar?follow_up=${PAST_BOOKING_ID}`,
      async (user) => {
        const follow = await box(/^How did it go/)
        await user.click(
          await within(follow).findByRole('button', { name: "Don't ask again" }, LAZY),
        )
      },
    ],
    [
      'a meeting’s panel, and its Log meeting',
      meetingHref(LABS_LAST_FRIDAY.key),
      async (user) => {
        const meeting = await box('Sample Labs')
        await user.click(await within(meeting).findByRole('button', { name: /^Log meeting/ }, LAZY))
        await box(/Log/)
        await user.keyboard('{Escape}')
      },
    ],
  ])('is the page before, after %s', async (_name, address, closes) => {
    const { user } = open(address)
    await closes(user)
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(window.location.search).toBe('')
    }, LAZY)
    expect(onStep()).toBe(false)

    act(() => {
      window.history.back()
    })
    expect(await screen.findByRole('heading', { name: 'Home' }, LAZY)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes the card itself first, and books nothing', async () => {
    const { user } = open('/calendar?book=1')
    await box(/^Book a meeting/)
    await waitFor(() => {
      expect(onStep()).toBe(true)
    })
    act(() => {
      window.history.back()
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(window.location.pathname + window.location.search).toBe('/calendar')
    }, LAZY)
    // And it opens again from the page's button.
    await user.click(screen.getByRole('button', { name: 'Book a meeting' }))
    expect(await box(/^Book a meeting/)).toBeInTheDocument()
  })
})

it('on a laptop a box leaves the address at once: it has no step of its own', async () => {
  asLaptop()
  const { user } = open(`/calendar?booking=${BOOKING_ID}`)
  const brief = await box(/^Before the meeting/)
  expect(onStep()).toBe(false)
  await user.click(await within(brief).findByRole('button', { name: 'Move' }, LAZY))
  expect(window.location.search).toBe('')
  expect(await box(/^Move the meeting/)).toBeInTheDocument()
})
