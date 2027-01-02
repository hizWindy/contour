/**
 * A booking card over Calendar knows the client meetings that the page shows (PLAN-V41 T2-11), so it
 * never calls the time of one free, although Outlook doesn't have it. It is Tuesday 8 December 2026,
 * 10:15 am in Melbourne. Made-up names only.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { browserIn, WITH_MEETINGS } from '../fake-server'
import { MELBOURNE, NOW } from '../fixtures'
import { clientMeeting, LABS_THURSDAY } from '../fixtures-meetings'
import CalendarPage from '../index'
import { bookingServer, forgetBookings } from './fake-server'
import { clashOut, draftFor, freeTimesOut, THU_2, THU_3 } from './fixtures'
import { FREE_TIMES_TAKEN } from './words'

/** In HubSpot only, at the time of a free one: Thursday at 2:00 pm. */
const HEALTH_THURSDAY = clientMeeting({
  key: 'meeting:9021',
  title: 'Second site meeting',
  company_name: 'Sample Health',
  starts_at: THU_2,
  ends_at: THU_3,
})

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
  forgetBookings()
})

afterEach(() => {
  forgetBookings()
})

it('says which client I have then, offers no such time, and is free in Outlook at any other', async () => {
  const server = bookingServer({
    features: WITH_MEETINGS,
    meetings: [LABS_THURSDAY, HEALTH_THURSDAY],
    draft: draftFor,
    // Outlook has neither of them.
    clash: clashOut(),
  })
  const { user } = renderWithProviders(<CalendarPage />, {
    route: '/calendar?book=2026-12-10T11:00',
  })
  const card = await screen.findByRole('dialog', { name: /^Book a meeting/ }, { timeout: 5000 })
  const says = (words: string): Promise<void> =>
    waitFor(() => {
      expect(card.querySelector('[data-slot="booking-calendar"]')).toHaveTextContent(words)
    })
  await says('You have Sample Labs at 11:00 am then. You can still book this.')
  // Still so once Outlook has called the time free, and the card can be booked.
  await waitFor(() => {
    expect(server.clashes()).toHaveLength(1)
  })
  await says('You have Sample Labs at 11:00 am then. You can still book this.')

  const times = (): (string | null)[] =>
    [...card.querySelectorAll('[data-slot="booking-free-times"] button')].map(
      (time) => time.textContent,
    )
  await waitFor(() => {
    expect(times()).toEqual(['Wed 9 Dec, 10:00 am', 'Fri 11 Dec, 9:30 am'])
  })
  await user.click(within(card).getByRole('button', { name: 'Fri 11 Dec, 9:30 am' }))
  await says('Free in your Outlook.')
  fireEvent.change(within(card).getByLabelText('Day'), { target: { value: '2026-12-10' } })
  fireEvent.change(within(card).getByLabelText('Time'), { target: { value: '14:30' } })
  await says('You have Sample Health at 2:00 pm then. You can still book this.')
})

it('says so when my client meetings take every free time, until another day is picked', async () => {
  bookingServer({
    features: WITH_MEETINGS,
    meetings: [LABS_THURSDAY, HEALTH_THURSDAY],
    draft: draftFor,
    clash: clashOut(),
    freeTimes: (search) => {
      const all = freeTimesOut()
      if (search.get('day') === '2026-12-14') return all
      return freeTimesOut({ slots: all.slots.filter(({ starts_at }) => starts_at === THU_2) })
    },
  })
  renderWithProviders(<CalendarPage />, { route: '/calendar?book=2026-12-10' })
  const card = await screen.findByRole('dialog', { name: /^Book a meeting/ }, { timeout: 5000 })
  expect(await within(card).findByText(FREE_TIMES_TAKEN)).toBeVisible()
  fireEvent.change(within(card).getByLabelText('Day'), { target: { value: '2026-12-14' } })
  expect(await within(card).findByRole('button', { name: 'Fri 11 Dec, 9:30 am' })).toBeVisible()
  expect(within(card).queryByText(FREE_TIMES_TAKEN)).toBeNull()
})
