/**
 * A phone that is turned on its side, and back (PLAN-V41 T2-11): the booking card and "How did it
 * go?" keep what was typed, because each stays the box it opened as. At 844px wide the other box
 * would be made anew. It is Tuesday 8 December 2026, 10:15 am in Melbourne. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asTurning } from '@/test/screen'
import { browserIn, WITH_MEETINGS } from '../fake-server'
import { MELBOURNE, NOW } from '../fixtures'
import CalendarPage from '../index'
import { bookingServer, forgetBookings } from './fake-server'
import { draftFor, PAST_BOOKING, PAST_BOOKING_ID } from './fixtures'

const UPRIGHT = 390
const ON_ITS_SIDE = 844
const SHEET = 'bottom-sheet'

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  forgetBookings()
  bookingServer({ features: WITH_MEETINGS, bookings: [PAST_BOOKING], draft: draftFor })
})

afterEach(() => {
  forgetBookings()
})

const dialog = (name: RegExp): Promise<HTMLElement> =>
  screen.findByRole('dialog', { name }, { timeout: 5000 })

it.each([
  ['the booking card', '?book=1', /^Book a meeting/, 'Title', 'Fit-out ideas', 'booking-dialog'],
  [
    '"How did it go?"',
    `?follow_up=${PAST_BOOKING_ID}`,
    /^How did it go/,
    /^What happened/,
    'They liked it.',
    'follow-up-panel',
  ],
])('%s keeps what was typed', async (_name, search, title, label, typed, wide) => {
  const turnTo = asTurning(UPRIGHT)
  const { user } = renderWithProviders(<CalendarPage />, { route: `/calendar${search}` })
  const sheet = await dialog(title)
  expect(sheet).toHaveAttribute('data-slot', SHEET)
  const box = await within(sheet).findByLabelText(label, {}, { timeout: 5000 })
  await user.clear(box)
  await user.type(box, typed)
  for (const width of [ON_ITS_SIDE, UPRIGHT, ON_ITS_SIDE]) {
    act(() => {
      turnTo(width)
    })
    // The very same box, and not one that looks like it.
    expect(box).toBeInTheDocument()
    expect(box).toHaveValue(typed)
    expect(box.closest('[role="dialog"]')).toHaveAttribute('data-slot', SHEET)
  }
  // Opened again on its side, it is the one for that width.
  await user.click(within(sheet).getByRole('button', { name: 'Close' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  if (wide === 'booking-dialog') {
    await user.click(screen.getByRole('button', { name: /^Book a meeting/ }))
    expect(await dialog(title)).toHaveAttribute('data-slot', wide)
  }
})
