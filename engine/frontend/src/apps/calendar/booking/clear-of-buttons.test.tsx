/**
 * By keyboard, what has the focus on the booking card comes into view clear of "Book it" (PLAN-V41
 * T2-11). Nothing has a place here: `scripts/calendar-booking.js` (focus) measures it in a browser.
 */
import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { NOW } from '../fixtures'
import { bookingServer, forgetBookings } from './fake-server'
import { draftFor, WED_10 } from './fixtures'
import { InFrame, Opener } from './in-frame'
import { pass } from './pass'

beforeEach(() => {
  startManualClock()
  vi.setSystemTime(new Date(NOW))
  asLaptop()
  forgetBookings()
  bookingServer({ draft: draftFor })
})

afterEach(() => {
  forgetBookings()
})

it('each box that Tab reaches is brought into view with room for the buttons, and no button is', async () => {
  const shown: HTMLElement[] = []
  const bringIn = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (
    this: HTMLElement,
  ) {
    shown.push(this)
  })
  const { user } = renderWithProviders(
    <InFrame>
      <Opener name="Open the card" start={{ source: 'calendar', startsAt: WED_10 }} />
    </InFrame>,
  )
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Open the card' }))
  await pass(500)
  const card = within(screen.getByRole('dialog'))
  const about = card.getByLabelText(/^What it’s about|^What it's about/)
  const title = card.getByLabelText('Title')
  const bookIt = card.getByRole('button', { name: 'Book it' })
  bringIn.mockClear()
  shown.length = 0
  about.focus()
  // Past "Add it to the invite" to the title, then past "Also log in HubSpot" to the button.
  while (document.activeElement !== bookIt) await user.tab()
  expect(shown).toContain(title)
  expect(shown).not.toContain(bookIt)
  while (document.activeElement !== about) await user.tab({ shift: true })
  expect(shown.at(-1)).toBe(about)
  expect(bringIn).toHaveBeenCalledWith({ block: 'nearest' })
  // The room itself is the card's, for each of its boxes.
  expect(about.closest('[data-slot="booking-card"]')?.className).toContain('scroll-mb-36')
})
