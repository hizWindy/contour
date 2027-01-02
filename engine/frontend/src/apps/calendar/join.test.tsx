/**
 * "Join" on my own online meeting (PLAN-V41 T2-8, choice 22): the link's rules (`join.ts`), then the
 * button wherever Calendar shows that meeting, against the fake backend. It is Tuesday 8 December
 * 2026, 10:15 am in Melbourne.
 *
 * - **Only mine, and only while there is something to join:** never a teammate's, one that is over,
 *   one that was called off, or one that moved to an office.
 * - **It only joins:** a press on it never opens the meeting's panel, or the row it is in.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Booking } from '@/api/hooks/bookings'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { meetingHref } from './address'
import { bookingServer, forgetBookings } from './booking/fake-server'
import {
  bookingOut,
  MEET_LINK,
  NO_TEAMS_LINK,
  ON_TEAMS,
  TEAMS_LINK,
  THU_2,
  THU_3,
  THU_LABEL,
} from './booking/fixtures'
import { browserIn, WITH_MEETINGS } from './fake-server'
import { event, MELBOURNE, NOW, weekOut } from './fixtures'
import { clientMeeting, TEAM_WEDNESDAY } from './fixtures-meetings'
import CalendarPage from './index'
import { joinBooking, joinHref, joinMeeting } from './join'

const ID = '0f0f0f0f-1111-2222-3333-444444444444'

/** Mine, booked here: Thursday 2:00 to 3:00 pm on Microsoft Teams, with its pre-read ready. */
const ONLINE = clientMeeting({
  key: `booking:${ID}`,
  title: 'Contour and Northwind',
  starts_at: THU_2,
  ends_at: THU_3,
  pre_read: { id: 'f0f0f0f0-0000-0000-0000-000000000009', status: 'draft', sent_at: null },
  step: 'ready',
  button: 'open_pre_read',
  join_url: TEAMS_LINK,
})
const BOOKED: Booking = bookingOut({
  id: ID,
  starts_at: THU_2,
  ends_at: THU_3,
  when_label: THU_LABEL,
  ...ON_TEAMS,
})

function open(address: string, meetings: MeetingRangeItem[] = [ONLINE], booking = BOOKED) {
  bookingServer({
    features: WITH_MEETINGS,
    bookings: [booking],
    meetings,
    week: weekOut(
      meetings
        .filter((item) => item.booking_id !== null)
        .map((item) =>
          event({
            id: 'event-1',
            title: item.title,
            starts_at: item.starts_at,
            ends_at: item.ends_at ?? item.starts_at,
            booked_here: true,
            booking_id: item.booking_id,
            company_name: item.company_name,
          }),
        ),
    ),
  })
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [address] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, search: () => router.state.location.search }
}

/** Every "Join" on the screen, as a screen reader hears it. */
const joins = (within_: HTMLElement = document.body): string[] =>
  [...within_.querySelectorAll('[data-slot="join"]')].map((link) => link.textContent)
/** What is over the page: an event's small card, or a panel. */
const over = (): Promise<HTMLElement> => screen.findByRole('dialog', {}, { timeout: 5000 })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
  forgetBookings()
})

afterEach(() => {
  window.localStorage.clear()
  forgetBookings()
  toast.dismiss()
})

describe('the link', () => {
  it.each([
    ['a Teams link', TEAMS_LINK, TEAMS_LINK],
    ['a Google Meet link', MEET_LINK, MEET_LINK],
    ['a long one, which Teams makes', `https://teams.example.test/${'a'.repeat(1900)}`, undefined],
    ['none', null, null],
    ['none, from an older server', undefined, null],
    ['not https', 'http://meet.example.test/abc', null],
    ['a script', 'javascript:alert(1)', null],
    ['a name and a password in it', 'https://jo:secret@meet.example.test/abc', null],
    ['a blank in it', 'https://meet.example.test/a b', null],
    ['longer than any link', `https://teams.example.test/${'a'.repeat(2000)}`, null],
  ])('%s', (_name, link, expected) => {
    expect(joinHref(link)).toBe(expected === undefined ? link : expected)
  })

  it.each<[MeetingRangeItem['step'], boolean]>([
    ['to_prepare', true],
    ['ready', true],
    ['needs_follow_up', false],
    ['done', false],
    ['no_notes', false],
    ['cancelled', false],
  ])('of a meeting that is “%s”: %s', (step, shows) => {
    expect(joinMeeting({ step, join_url: TEAMS_LINK })).toBe(shows ? TEAMS_LINK : null)
  })

  it.each<[string, Partial<Booking>, boolean]>([
    ['still to come', {}, true],
    ['under way', { starts_at: '2026-12-07T23:00:00Z', ends_at: '2026-12-08T00:00:00Z' }, true],
    ['over', { starts_at: '2026-12-07T22:00:00Z', ends_at: '2026-12-07T23:15:00Z' }, false],
    ['called off', { status: 'cancelled' }, false],
    ['moved to an office, with its old link', { place_kind: 'our_office' }, false],
    ['with no link yet', NO_TEAMS_LINK, false],
  ])('of a booking that is %s', (_name, changes, shows) => {
    expect(joinBooking({ ...BOOKED, ...changes }, new Date(NOW))).toBe(shows ? TEAMS_LINK : null)
  })
})

describe('on a laptop', () => {
  it('a row of Table has it beside the platform, and a press on it opens only the meeting', async () => {
    const { user, search } = open('/calendar?look=table&time=week', [ONLINE, TEAM_WEDNESDAY])
    await user.click(await screen.findByRole('radio', { name: 'All' }))
    await screen.findByRole('link', { name: 'Sample Health' })
    // Mine has it, and the teammate's doesn't.
    expect(joins()).toEqual(['Join: Northwind, Thu 2:00 pm (opens in a new tab)'])
    const join = screen.getByRole('link', { name: /^Join/ })
    expect(join.closest('td')).toHaveTextContent(/^TeamsJoin/)
    expect(join).toHaveAttribute('href', TEAMS_LINK)
    expect(join).toHaveAttribute('target', '_blank')
    expect(join).toHaveAttribute('rel', 'noreferrer')
    const before = search()
    await user.click(join)
    expect(search()).toBe(before)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a card on Board has it beside its step', async () => {
    const { user, search } = open('/calendar?look=board&time=week')
    const join = await screen.findByRole('link', { name: /^Join: Northwind, Thu 2:00 pm/ })
    const card = join.closest<HTMLElement>('[data-slot="board-card"]')
    expect(
      within(card ?? document.body).getByRole('link', { name: /^Open the pre-read/ }),
    ).toBeVisible()
    await user.click(join)
    expect(search()).toBe('?look=board&time=week')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('an event’s small card has it after Brief, and closes as it opens', async () => {
    const { user } = open('/calendar?look=calendar&time=week')
    await user.click(await screen.findByRole('button', { name: /^Contour and Northwind/ }))
    const card = await over()
    const names = within(card)
      .getAllByRole('link')
      .map((link) => link.textContent.replace(/:.*/, ''))
    expect(names).toEqual(['Brief', 'Join'])
    await user.click(within(card).getByRole('link', { name: /^Join/ }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  it('the meeting’s panel has it, with Brief, Move and Cancel', async () => {
    open(meetingHref(ONLINE.key))
    const panel = await over()
    const acts = await waitFor(() => {
      const found = panel.querySelector<HTMLElement>('[data-slot="booked-actions"]')
      if (!found) throw new Error('No buttons yet')
      return found
    })
    expect([...acts.querySelectorAll('a, button')].map((act) => act.textContent)).toEqual([
      `Brief: ${ONLINE.title}`,
      `Join: ${ONLINE.title} (opens in a new tab)`,
      `Move: ${ONLINE.title}`,
      `Cancel meeting: ${ONLINE.title}`,
    ])
  })

  it('an office meeting has none anywhere', async () => {
    const office: MeetingRangeItem = {
      ...ONLINE,
      where: 'in_person',
      platform: null,
      place: 'Level 3, 1 Sample Street',
      join_url: null,
    }
    open('/calendar?look=table&time=week', [office])
    await screen.findByRole('link', { name: 'Northwind' })
    expect(joins()).toEqual([])
  })
})

describe('on a phone', () => {
  beforeEach(asPhone)

  it('a card of Table has it at its corner, beside the link that opens the meeting', async () => {
    const { user, search } = open('/calendar?look=table&time=week')
    const join = await screen.findByRole('link', { name: /^Join: Northwind, Thu 2:00 pm/ })
    // Never a link inside a link: the card's own one is beside it.
    expect(join.parentElement?.closest('a')).toBeNull()
    await user.click(join)
    expect(search()).toBe('?look=table&time=week')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a row of the day list has it after Brief, so Enter on the row still opens the brief', async () => {
    const { user, search } = open('/calendar?look=calendar&time=week')
    const join = await screen.findByRole('link', { name: /^Join/ })
    const row = join.closest<HTMLElement>('li[data-calendar-event]')
    row?.focus()
    await user.keyboard('{Enter}')
    expect(search()).toContain(`booking=${ID}`)
  })
})
