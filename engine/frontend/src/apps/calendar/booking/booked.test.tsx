/**
 * A meeting booked here, on the Calendar tab (PLAN-V35 T6-4, T6-7 and T6-8), against the fake
 * backend (`fake-server.ts`). It is Tuesday 8 December 2026, 10:15 am in Melbourne, and the week
 * has one meeting booked here: Northwind, today from 10:00 to 11:00 am.
 *
 * - Move and Cancel on a booked event, each asking once; neither for a Viewer, or once it is over;
 * - a booking that is half-done, with Finish;
 * - the brief (`?booking=<id>`): who is coming, the last contact and what was said, the deal, the
 *   news since and the pre-read, with no AI asked;
 * - "How did it go?" (`?follow_up=<id>`): the answer, AI's card, Send after the 5 seconds, Undo,
 *   "Don't ask again", and each state it can be in.
 *
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preReadHref } from '@/apps/companies/meetings/params'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { atTheFoot, toastRoom } from '@/test/toast-room'
import { outlookDown, refused, sentTo, WEEK_PATH } from '../fake-server'
import { event, NORTHWIND, NOW, weekOut } from '../fixtures'
import CalendarPage from '../index'
import { connectingDone } from '../use-connect'
import {
  bookingServer,
  BOOKINGS_PATH,
  forgetBookings,
  type BookingServer,
  type BookingServerOptions,
} from './fake-server'
import { UNDO_GUARD_MS } from './hold-undo'
import { InFrame } from './in-frame'
import { ASK_AGAIN_MS, ASK_FOR_MS, forgetOnItsWay } from './on-its-way'
import {
  BOOKING_ID,
  BOOKING_WORDS,
  bookingOut,
  briefOut,
  draftOut,
  followUpCard,
  FORM_ID,
  FRI_1030,
  FRI_930,
  NEW_BOOKING_ID,
  NO_TEAMS_LINK,
  NORTHWIND_BOOKING,
  ON_TEAMS,
  PAST_BOOKING,
  PAST_BOOKING_ID,
  TEAMS_LINK,
  THU_2,
  THU_3,
  THU_LABEL,
  UNDER_WHEN,
} from './fixtures'

const LAZY = 5000
const NORTHWIND_NAME = /^Northwind fit-out meeting, /

function renderCalendar(path = '/calendar') {
  const router = createMemoryRouter(
    [
      {
        path: '/calendar',
        element: (
          <InFrame>
            <CalendarPage />
          </InFrame>
        ),
      },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The Northwind meeting's small card, opened from its box on the week. */
async function eventCard(user: ReturnType<typeof renderCalendar>['user']): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: NORTHWIND_NAME }))
  const actions = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('[data-slot="booked-actions"]')
    if (!found) throw new Error('No buttons yet')
    return found
  })
  return actions
}

/** A week whose Northwind meeting is still to come: Thursday at 2:00 pm. */
const AHEAD = event({
  ...NORTHWIND,
  starts_at: THU_2,
  ends_at: THU_3,
})

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  connectingDone()
  forgetBookings()
})

afterEach(() => {
  connectingDone()
  forgetBookings()
  toast.dismiss()
})

describe('Move and Cancel on a booked event', () => {
  let server: BookingServer

  beforeEach(() => {
    asLaptop()
    server = bookingServer({
      week: weekOut([AHEAD]),
      bookings: [{ ...NORTHWIND_BOOKING, starts_at: THU_2, ends_at: THU_3, when_label: THU_LABEL }],
    })
  })

  it('offers the brief, Move and Cancel on the event’s card', async () => {
    const { user } = renderCalendar()
    const actions = await eventCard(user)
    expect(
      within(actions).getByRole('link', { name: 'Brief: Northwind fit-out meeting' }),
    ).toHaveAttribute('href', `/calendar?booking=${BOOKING_ID}`)
    expect(
      within(actions).getByRole('button', { name: 'Move: Northwind fit-out meeting' }),
    ).toBeVisible()
    expect(
      within(actions).getByRole('button', { name: 'Cancel meeting: Northwind fit-out meeting' }),
    ).toBeVisible()
  })

  it('moves the meeting: the card keeps its people, asks once, and changes Outlook once', async () => {
    // The card starts on the booking's own time; the rep picks Friday's free time.
    server.set({
      draft: (body) =>
        body.starts_at
          ? draftOut({
              starts_at: body.starts_at,
              ends_at: '2026-12-10T23:30:00Z',
              when_label: 'Fri 11 Dec, 9:30 am to 10:30 am',
            })
          : draftOut({ starts_at: THU_2, ends_at: THU_3, when_label: THU_LABEL }),
    })
    const { user } = renderCalendar()
    const actions = await eventCard(user)
    await user.click(within(actions).getByRole('button', { name: /^Move/ }))

    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Move the meeting' },
      { timeout: LAZY },
    )
    await within(dialog).findByText(THU_LABEL, UNDER_WHEN)
    expect(server.drafts()[0]).toEqual({ booking_id: BOOKING_ID })
    // A move keeps who is invited: the company and the person can't be changed here.
    expect(within(dialog).queryByRole('button', { name: 'Change the person' })).toBeNull()
    expect(within(dialog).queryByRole('switch')).toBeNull()

    await user.click(await within(dialog).findByRole('button', { name: 'Fri 11 Dec, 9:30 am' }))
    await within(dialog).findByText('Fri 11 Dec, 9:30 am to 10:30 am')
    await user.click(within(dialog).getByRole('button', { name: 'Move it' }))
    // The card closes at once, and the message counts (PLAN-V41 T1-2).
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(
      await screen.findByText('Moving Northwind to Fri 11 Dec, 9:30 am to 10:30 am'),
    ).toBeVisible()
    expect(screen.getByText('Moving in 5 s. Nothing has been sent yet.')).toBeInTheDocument()
    // The week shows it at its new time, marked, and only there.
    const moving = screen.getAllByRole('button', { name: NORTHWIND_NAME })
    expect(moving).toHaveLength(1)
    expect(moving[0]).toHaveAccessibleName(/Friday 11 December/)
    expect(moving[0]).toHaveTextContent('Moving…')
    expect(server.wrote('move')).toEqual([])

    await pass(5000)
    expect(await screen.findByText('Moved. Outlook told the guest.')).toBeVisible()
    const moves = server.wrote('move')
    expect(moves).toHaveLength(1)
    expect(moves[0]?.path).toBe(`/api/v1/calendar/bookings/${BOOKING_ID}/move`)
    expect(moves[0]?.body).toEqual({
      change_key: expect.stringMatching(/^[A-Za-z0-9_.:-]{8,80}$/) as string,
      starts_at: '2026-12-10T22:30:00Z',
      ends_at: '2026-12-10T23:30:00Z',
    })
    // No second meeting was booked, and the focus is back on the event.
    expect(server.booked()).toEqual([])
    await waitFor(() => {
      expect(screen.getByRole('button', { name: NORTHWIND_NAME })).toHaveFocus()
    })
  })

  it('takes no second Move or Cancel while the meeting is being moved', async () => {
    const { user } = renderCalendar()
    await user.click(within(await eventCard(user)).getByRole('button', { name: /^Move/ }))
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    await user.click(await within(dialog).findByRole('button', { name: 'Fri 11 Dec, 9:30 am' }))
    await user.click(within(dialog).getByRole('button', { name: 'Move it' }))
    await pass(UNDO_GUARD_MS)

    const actions = await eventCard(user)
    for (const name of [/^Moving…: Northwind/, /^Cancel meeting: Northwind/]) {
      const off = within(actions).getByRole('button', { name })
      expect(off).toHaveAttribute('aria-disabled', 'true')
      await user.click(off)
    }
    expect(screen.queryByRole('dialog', { name: 'Move the meeting' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await pass(5000)
    await screen.findByText('Moved. Outlook told the guest.')
    expect(server.wrote('move')).toHaveLength(1)
    expect(server.wrote('cancel')).toEqual([])
  })

  describe('when nobody knows whether it moved (T1-6)', () => {
    /** Moved to Friday, and the connection drops as it goes. */
    async function dropped(onMove: BookingServerOptions['move'] | 'lost') {
      server.set(
        onMove === 'lost' ? { lost: ({ path }) => path.endsWith('/move') } : { move: onMove },
      )
      const app = renderCalendar()
      await app.user.click(within(await eventCard(app.user)).getByRole('button', { name: /^Move/ }))
      const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
      await app.user.click(
        await within(dialog).findByRole('button', { name: 'Fri 11 Dec, 9:30 am' }),
      )
      await app.user.click(within(dialog).getByRole('button', { name: 'Move it' }))
      await pass(5000)
      await screen.findByText('Not confirmed yet.')
      return app
    }

    it('Check Calendar reads the days again, and the meeting can be moved or cancelled', async () => {
      const { user } = await dropped(() => Promise.reject(new TypeError('Failed to fetch')))
      const held = await eventCard(user)
      for (const name of [/^Not confirmed yet: Northwind/, /^Cancel meeting: Northwind/]) {
        expect(within(held).getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true')
      }
      await user.keyboard('{Escape}')
      await user.click(screen.getByRole('button', { name: 'Check Calendar' }))
      await waitFor(() => {
        expect(screen.queryByText('Not confirmed yet.')).not.toBeInTheDocument()
      })
      expect(sentTo(server, 'GET', WEEK_PATH).at(-1)?.search.get('fresh')).toBe('true')
      // It never moved, so it is where it was: once, and with both its buttons on.
      const event = await screen.findByRole('button', { name: NORTHWIND_NAME })
      expect(event).toHaveAccessibleName(/Thursday 10 December/)
      const actions = await eventCard(user)
      for (const name of [/^Move: Northwind/, /^Cancel meeting: Northwind/]) {
        expect(within(actions).getByRole('button', { name })).not.toHaveAttribute('aria-disabled')
      }
      await user.click(within(actions).getByRole('button', { name: /^Cancel meeting/ }))
      expect(await screen.findByRole('alertdialog')).toBeVisible()
    })

    it('shows the new time when Outlook has it', async () => {
      const { user } = await dropped('lost')
      server.set({
        week: weekOut([{ ...AHEAD, starts_at: FRI_930, ends_at: FRI_1030 }]),
      })
      await user.click(screen.getByRole('button', { name: 'Check Calendar' }))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: NORTHWIND_NAME })).toHaveAccessibleName(
          /Friday 11 December/,
        )
      })
      expect(server.wrote('move')).toHaveLength(1)
    })
  })

  it('opens the new time that a closed tab didn’t send: one card, one change (T1-6)', async () => {
    const app = renderCalendar()
    await app.user.click(within(await eventCard(app.user)).getByRole('button', { name: /^Move/ }))
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    fireEvent.change(await within(dialog).findByLabelText('Day'), {
      target: { value: '2026-12-11' },
    })
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '15:30' } })
    await pass(500)
    await app.user.click(within(dialog).getByRole('button', { name: 'Move it' }))
    await pass(2000)
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))
    })
    app.unmount()
    forgetOnItsWay()
    await pass(20_000)
    expect(server.wrote('move')).toEqual([])

    const { user } = renderCalendar()
    const offer = await screen.findByText("Your new time with Northwind wasn't sent.")
    await user.click(within(await eventCard(user)).getByRole('button', { name: /^Move/ }))
    const back = await screen.findByRole('dialog', {}, { timeout: LAZY })
    expect(await within(back).findByLabelText('Day')).toHaveValue('2026-12-11')
    expect(within(back).getByLabelText('Time')).toHaveValue('15:30')
    await waitFor(() => {
      expect(offer).not.toBeInTheDocument()
    })
    await pass(500)
    await user.click(within(back).getByRole('button', { name: 'Move it' }))
    await pass(5000)
    await screen.findByText('Moved. Outlook told the guest.')
    expect(server.wrote('move')).toHaveLength(1)
  })

  it('cancels after asking once, and "Keep it" changes nothing', async () => {
    const { user } = renderCalendar()
    await user.click(within(await eventCard(user)).getByRole('button', { name: /^Cancel meeting/ }))
    const box = await screen.findByRole(
      'alertdialog',
      { name: 'Cancel this meeting?' },
      { timeout: LAZY },
    )
    expect(
      await within(box).findByText(
        `Northwind, ${THU_LABEL}. Outlook tells the guest it is cancelled, and HubSpot's meeting is marked cancelled. This can't be undone.`,
      ),
    ).toBeVisible()
    await user.click(within(box).getByRole('button', { name: 'Keep it' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    expect(server.wrote('cancel')).toEqual([])
    await waitFor(() => {
      expect(screen.getByRole('button', { name: NORTHWIND_NAME })).toHaveFocus()
    })

    await user.click(within(await eventCard(user)).getByRole('button', { name: /^Cancel meeting/ }))
    const again = await screen.findByRole('alertdialog', { name: 'Cancel this meeting?' })
    await user.click(within(again).getByRole('button', { name: 'Cancel the meeting' }))
    expect(await screen.findByText('Meeting cancelled.')).toBeVisible()
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    const cancels = server.wrote('cancel')
    expect(cancels).toHaveLength(1)
    expect(cancels[0]?.path).toBe(`/api/v1/calendar/bookings/${BOOKING_ID}/cancel`)
    expect(cancels[0]?.body).toEqual({
      change_key: expect.stringMatching(/^[A-Za-z0-9_.:-]{8,80}$/) as string,
    })
    expect(server.bookings()[0]?.status).toBe('cancelled')
  })

  it('keeps the box open and says why when the cancel is refused', async () => {
    server.set({ cancel: outlookDown() })
    const { user } = renderCalendar()
    await user.click(within(await eventCard(user)).getByRole('button', { name: /^Cancel meeting/ }))
    const box = await screen.findByRole('alertdialog', {}, { timeout: LAZY })
    await user.click(within(box).getByRole('button', { name: 'Cancel the meeting' }))
    expect(await screen.findByText("Outlook didn't answer")).toBeVisible()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.queryByText('Meeting cancelled.')).not.toBeInTheDocument()
  })

  it('gives a Viewer the brief only', async () => {
    server.set({ role: 'viewer' })
    const { user } = renderCalendar()
    const actions = await eventCard(user)
    expect(within(actions).getByRole('link', { name: /^Brief/ })).toBeVisible()
    expect(within(actions).queryByRole('button')).toBeNull()
  })

  it('offers no Move or Cancel once the meeting is over', async () => {
    // Yesterday's meeting.
    server.set({
      week: weekOut([
        event({ ...NORTHWIND, starts_at: '2026-12-07T03:00:00Z', ends_at: '2026-12-07T04:00:00Z' }),
      ]),
    })
    const { user } = renderCalendar()
    await user.click(
      await screen.findByRole('button', { name: /^Northwind fit-out meeting, Monday/ }),
    )
    const actions = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-slot="booked-actions"]')
      if (!found) throw new Error('No buttons yet')
      return found
    })
    expect(within(actions).getByRole('link', { name: /^Brief/ })).toBeVisible()
    expect(within(actions).queryByRole('button')).toBeNull()
  })

  it('lists the brief, Move and Cancel under the event on a phone', async () => {
    asPhone()
    renderCalendar()
    const actions = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-slot="booked-actions"]')
      if (!found) throw new Error('No buttons yet')
      return found
    })
    expect(within(actions).getByRole('link', { name: /^Brief/ })).toBeVisible()
    expect(within(actions).getByRole('button', { name: /^Move/ })).toBeVisible()
    expect(within(actions).getByRole('button', { name: /^Cancel meeting/ })).toBeVisible()
  })
})

describe('a booking that is half-done', () => {
  beforeEach(() => {
    asLaptop()
  })

  it('is listed over the week in the server’s words, and Finish sends what is missing', async () => {
    const server = bookingServer({
      bookings: [
        bookingOut({ status: 'sending', needs_finish: true, error: BOOKING_WORDS.timedOut }),
        NORTHWIND_BOOKING,
      ],
    })
    const { user } = renderCalendar()
    const list = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-slot="unfinished-bookings"]')
      if (!found) throw new Error('No list yet')
      return found
    })
    expect(within(list).getByRole('heading', { name: '1 booking to finish' })).toBeVisible()
    expect(within(list).getByText('Northwind, Wed 9 Dec, 10:00 am')).toBeVisible()
    expect(within(list).getByText(BOOKING_WORDS.timedOut)).toBeVisible()

    await user.click(within(list).getByRole('button', { name: /^Finish/ }))
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    expect(server.wrote('finish')).toHaveLength(1)
    await waitFor(() => {
      expect(document.querySelector('[data-slot="unfinished-bookings"]')).toBeNull()
    })
  })

  it('goes by itself once Outlook has answered: one that was being sent as the page opened', async () => {
    const wednesday = { id: NEW_BOOKING_ID, title: 'Northwind again' }
    const server = bookingServer({
      bookings: [bookingOut({ ...wednesday, status: 'sending', needs_finish: true, error: null })],
    })
    renderCalendar()
    const list = (): HTMLElement | null =>
      document.querySelector('[data-slot="unfinished-bookings"]')
    await waitFor(() => {
      expect(list()).toHaveTextContent('1 booking to finish')
    })
    const reads = (path: string): number =>
      server.sent.filter((call) => call.method === 'GET' && call.path === path).length
    const weeks = reads(WEEK_PATH)
    server.add(bookingOut(wednesday))
    await pass(ASK_AGAIN_MS + 100)
    await waitFor(() => {
      expect(list()).toBeNull()
    })
    // The week is read again, so it shows the meeting. Nothing was sent, and nothing is asked now.
    await waitFor(() => {
      expect(reads(WEEK_PATH)).toBe(weeks + 1)
    })
    const lists = reads(BOOKINGS_PATH)
    await pass(ASK_AGAIN_MS * 2)
    expect(reads(BOOKINGS_PATH)).toBe(lists)
    expect(server.wrote('finish')).toEqual([])
  })

  it('is asked about for two minutes at most', async () => {
    const server = bookingServer({
      bookings: [bookingOut({ status: 'sending', needs_finish: true, error: null })],
    })
    renderCalendar()
    await waitFor(() => {
      expect(document.querySelector('[data-slot="unfinished-bookings"]')).not.toBeNull()
    })
    await pass(ASK_FOR_MS + ASK_AGAIN_MS)
    const lists = (): number => server.sent.filter((call) => call.path === BOOKINGS_PATH).length
    const before = lists()
    expect(before).toBeLessThanOrEqual(ASK_FOR_MS / ASK_AGAIN_MS + 1)
    await pass(ASK_AGAIN_MS * 3)
    expect(lists()).toBe(before)
  })

  it('shows nothing over the week when every booking is whole', async () => {
    bookingServer({ bookings: [NORTHWIND_BOOKING] })
    renderCalendar()
    await screen.findByRole('button', { name: NORTHWIND_NAME })
    expect(document.querySelector('[data-slot="unfinished-bookings"]')).toBeNull()
  })
})

describe('the brief before a meeting', () => {
  let server: BookingServer
  const panel = (): Promise<HTMLElement> =>
    screen.findByRole('dialog', { name: /^Before the meeting/ }, { timeout: LAZY })

  beforeEach(() => {
    asLaptop()
    server = bookingServer({
      bookings: [NORTHWIND_BOOKING],
      features: ['calendar.book', 'companies.meetings'],
    })
  })

  it('says who is coming, the last contact and what was said, the deal, the news since and the pre-read', async () => {
    server.set({ brief: briefOut({ booking: { ...NORTHWIND_BOOKING, meeting_form_id: FORM_ID } }) })
    renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const brief = await panel()
    expect(await within(brief).findByText('Northwind fit-out meeting')).toBeVisible()
    expect(brief).toHaveAccessibleName('Before the meeting: Northwind')
    expect(brief).toHaveAccessibleDescription(
      'Jo Sample, Office Manager. Last call on 2 Dec. 1 open deal.',
    )
    // When and where, with how long until it starts.
    expect(within(brief).getByText(/^Tue 8 Dec, 10:00 am/)).toBeVisible()
    expect(brief.querySelector('[data-slot="brief-starts"]')).toHaveTextContent('Starts in 1 hour')
    expect(within(brief).getByText('Their office: Level 3, 1 Sample Street')).toBeVisible()

    const part = (name: string | RegExp): HTMLElement => {
      const heading = within(brief).getByRole('heading', { level: 3, name })
      const section = heading.closest('section')
      if (!section) throw new Error('No part')
      return section
    }
    expect(part("Who's coming")).toHaveTextContent('Jo Sample, Office Manager')
    expect(part('Last contact')).toHaveTextContent('Call · Wed 2 Dec · by Pat Sample · Connected')
    expect(part('Last contact')).toHaveTextContent(
      'Their lease ends in June. They want to see two floor plans.',
    )
    expect(part('The deal')).toHaveTextContent('Northwind fit-out')
    expect(part('The deal')).toHaveTextContent('Proposal · A$250,000 · closes Mon 14 Dec')
    expect(part('The deal')).toHaveTextContent('Next step: Send the floor plans')
    expect(part('News since Wed 2 Dec')).toHaveTextContent(
      'Northwind hired 12 people in Melbourne. · Fri 4 Dec',
    )
    expect(within(brief).getByRole('link', { name: 'Open the pre-read' })).toHaveAttribute(
      'href',
      preReadHref(FORM_ID),
    )
    expect(within(brief).getByRole('link', { name: /^Open in Outlook/ })).toHaveAttribute(
      'href',
      'https://outlook.office.com/calendar/item/sample',
    )
    expect(within(brief).getByText('Built from saved data. No AI wrote this.')).toBeVisible()

    // One read of the brief, and nothing asked of AI.
    const paths = server.sent.map((call) => call.path)
    expect(paths.filter((path) => path.endsWith('/brief'))).toHaveLength(1)
    expect(paths.some((path) => path.includes('/ai/'))).toBe(false)
    expect(server.sent.every((call) => call.method === 'GET')).toBe(true)
  })

  it('of an online meeting says its platform, has Join, and what it’s about for my team only', async () => {
    const about = 'Show the two test fits.\nAsk about the lease.'
    server.set({
      brief: briefOut({ booking: { ...NORTHWIND_BOOKING, ...ON_TEAMS, about } }),
    })
    renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const brief = await panel()
    expect(await within(brief).findByText('Microsoft Teams')).toBeVisible()
    const join = within(brief).getByRole('link', { name: /^Join: Northwind fit-out meeting/ })
    expect(join).toHaveAttribute('href', TEAMS_LINK)
    expect(join).toHaveAttribute('target', '_blank')
    const part = within(brief).getByRole('heading', { level: 3, name: "What it's about" })
    expect(part.closest('section')).toHaveTextContent(
      "What it's aboutShow the two test fits. Ask about the lease.Only your team sees this.",
    )
    expect(brief).not.toHaveTextContent('no Teams link')
  })

  it('says when the guest has what it’s about too, and leaves it out when nothing was typed', async () => {
    server.set({
      brief: briefOut({
        booking: { ...NORTHWIND_BOOKING, about: 'The two test fits.', about_in_invite: true },
      }),
    })
    const { unmount } = renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    expect(
      await within(await panel()).findByText('The guest sees this in the invite.'),
    ).toBeVisible()
    expect(within(await panel()).queryByRole('link', { name: /^Join/ })).toBeNull()
    unmount()

    server.set({ brief: briefOut({ booking: { ...NORTHWIND_BOOKING, about: ' ' } }) })
    renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const brief = await panel()
    await within(brief).findByText('Northwind fit-out meeting')
    expect(within(brief).queryByRole('heading', { name: "What it's about" })).toBeNull()
  })

  it('says when Outlook gave no Teams link, with the way to add one', async () => {
    server.set({
      brief: briefOut({
        booking: { ...NORTHWIND_BOOKING, ...NO_TEAMS_LINK },
      }),
    })
    renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const brief = await panel()
    expect(
      await within(brief).findByText('Outlook gave no Teams link. You can add one in Outlook.'),
    ).toBeVisible()
    expect(within(brief).queryByRole('link', { name: /^Join/ })).toBeNull()
    expect(within(brief).getByRole('link', { name: /^Open in Outlook/ })).toBeVisible()
  })

  it.each([
    ['RESCHEDULED', 'Moved'],
    ['COMPLETED', 'Held'],
    ['NO_SHOW', 'No-show'],
    ['CANCELED', 'Cancelled'],
    ['SCHEDULED', 'No outcome logged'],
    ['SITE_WALK_DONE', 'Site walk done'],
  ])(
    'says a last meeting’s outcome %s in plain words, never HubSpot’s code',
    async (code, words) => {
      server.set({
        brief: briefOut({
          booking: NORTHWIND_BOOKING,
          last_contact: {
            kind: 'meeting',
            at: '2026-12-02T01:00:00Z',
            by: 'Pat Sample',
            outcome: code,
            title: 'First look at the floor',
            said: null,
          },
        }),
      })
      renderCalendar(`/calendar?booking=${BOOKING_ID}`)
      const brief = await panel()
      expect(
        await within(brief).findByText(`Meeting · Wed 2 Dec · by Pat Sample · ${words}`),
      ).toBeVisible()
      expect(brief).not.toHaveTextContent(code)
    },
  )

  it('says so when there is nobody, no last contact, no deal and no news', async () => {
    server.set({
      brief: briefOut({
        booking: NORTHWIND_BOOKING,
        who: [],
        last_contact: null,
        deal: null,
        news: [],
        meeting_form_id: null,
        starts_in_minutes: 25,
      }),
    })
    renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const brief = await panel()
    expect(await within(brief).findByText('Nobody from the client is on the invite.')).toBeVisible()
    expect(within(brief).getByText('No call or meeting with them is on record yet.')).toBeVisible()
    expect(within(brief).getByText('No open deal is linked to this meeting.')).toBeVisible()
    expect(within(brief).getByText('Nothing new since then.')).toBeVisible()
    expect(brief.querySelector('[data-slot="brief-starts"]')).toHaveTextContent(
      'Starts in 25 minutes',
    )
    expect(within(brief).queryByRole('link', { name: 'Open the pre-read' })).toBeNull()
  })

  it('closes with Esc, takes the address back and puts the focus on the page', async () => {
    const { user, router } = renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const brief = await panel()
    await within(brief).findByText('Built from saved data. No AI wrote this.')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(router.state.location.search).toBe('')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Book a meeting' })).toHaveFocus()
    })
  })

  it('opens Move and Cancel from its foot for a meeting still to come', async () => {
    const { user } = renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const brief = await panel()
    await user.click(await within(brief).findByRole('button', { name: 'Move' }))
    expect(
      await screen.findByRole('dialog', { name: 'Move the meeting' }, { timeout: LAZY }),
    ).toBeVisible()
    await waitFor(() => {
      expect(server.drafts()[0]).toEqual({ booking_id: BOOKING_ID })
    })
  })

  it('says a meeting that is not mine, and a read that failed with Try again', async () => {
    const { unmount } = renderCalendar('/calendar?booking=0e0e0e0e-1111-2222-3333-444444444444')
    const missing = await panel()
    expect(
      await within(missing).findByRole('heading', { name: "This meeting wasn't booked here." }),
    ).toBeVisible()
    expect(within(missing).getByText('Only the person who booked a meeting sees it.')).toBeVisible()
    unmount()

    let tries = 0
    server.set({
      brief: () => {
        tries += 1
        return tries === 1 ? outlookDown() : briefOut({ booking: NORTHWIND_BOOKING })
      },
    })
    const { user } = renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const failed = await panel()
    expect(await within(failed).findByText("The brief couldn't be loaded.")).toBeVisible()
    await user.click(within(failed).getByRole('button', { name: 'Try again' }))
    expect(
      await within(failed).findByText('Built from saved data. No AI wrote this.'),
    ).toBeVisible()
  })

  it('ignores an address that names no booking', async () => {
    renderCalendar('/calendar?booking=not-an-id')
    await screen.findByRole('button', { name: NORTHWIND_NAME })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(server.sent.some((call) => call.path.endsWith('/brief'))).toBe(false)
  })

  it('is a sheet from the bottom on a phone', async () => {
    asPhone()
    renderCalendar(`/calendar?booking=${BOOKING_ID}`)
    const brief = await panel()
    expect(brief).toHaveAttribute('data-slot', 'bottom-sheet')
    expect(await within(brief).findByText('Built from saved data. No AI wrote this.')).toBeVisible()
  })
})

describe('"How did it go?" after a meeting', () => {
  let server: BookingServer
  const panel = (): Promise<HTMLElement> =>
    screen.findByRole('dialog', { name: /^How did it go\?/ }, { timeout: LAZY })
  const ANSWER = 'Went well, they want a proposal by Friday, call Jo next week.'

  beforeEach(() => {
    asLaptop()
    server = bookingServer({ bookings: [PAST_BOOKING, NORTHWIND_BOOKING] })
  })

  async function sorted(): Promise<{
    box: HTMLElement
    user: ReturnType<typeof renderCalendar>['user']
    router: ReturnType<typeof renderCalendar>['router']
  }> {
    const { user, router } = renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
    const box = await panel()
    const answer = await within(box).findByLabelText('What happened, in your own words')
    await waitFor(() => {
      expect(answer).toHaveFocus()
    })
    await user.type(answer, ANSWER)
    await user.click(within(box).getByRole('button', { name: 'Sort it' }))
    await waitFor(() => {
      expect(box.querySelector('[data-slot="follow-up-card"]')).not.toBeNull()
    })
    // Send takes no press for its first moment.
    await pass(UNDO_GUARD_MS)
    return { box, user, router }
  }

  it('keeps a message off "Send to HubSpot" while the card is open (PLAN-V41 T1-6)', async () => {
    atTheFoot({ 'Send to HubSpot': 69 })
    const { user } = await sorted()
    expect(toastRoom()).toBe('85px')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(toastRoom()).toBe('')
    })
  })

  it('turns the answer into one card: how it went, the notes, the tasks and the next step', async () => {
    const { box } = await sorted()
    expect(server.wrote('follow-up/sort').map((call) => call.body)).toEqual([
      { text: ANSWER, source: 'typed' },
    ])
    expect(within(box).getByRole('radio', { name: 'It happened' })).toBeChecked()
    expect(within(box).getByLabelText('Notes')).toHaveValue(
      'Went well. They want a proposal by Friday.',
    )
    expect(within(box).getByDisplayValue('Send the proposal')).toBeVisible()
    expect(within(box).getByDisplayValue('Call Jo Sample')).toBeVisible()
    expect(within(box).getByLabelText('Next step')).toHaveValue('Proposal by Friday')
    // AI wrote it, and the card says so. Nothing has gone to HubSpot yet.
    expect(within(box).getByText(/AI/)).toBeVisible()
    expect(server.wrote('follow-up/send')).toEqual([])
  })

  it('shows AI at work while the answer is sorted, the same way every page does', async () => {
    let release: (() => void) | undefined
    server.set({
      sort: () =>
        new Promise((resolve) => {
          release = () => {
            resolve(followUpCard())
          }
        }),
    })
    const { user } = renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
    const box = await panel()
    await user.type(await within(box).findByLabelText('What happened, in your own words'), ANSWER)
    await user.click(within(box).getByRole('button', { name: 'Sort it' }))
    const working = await waitFor(() => {
      const found = box.querySelector<HTMLElement>('[data-slot="follow-up-sorting"]')
      if (!found) throw new Error('Not sorting yet')
      return found
    })
    expect(working).toHaveTextContent('how the Northwind meeting went')
    expect(working).not.toHaveTextContent('Loading')
    await act(async () => {
      release?.()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(box.querySelector('[data-slot="follow-up-card"]')).not.toBeNull()
    })
  })

  it('sends the checked card once after the 5 seconds, says so, and closes', async () => {
    const { box, user, router } = await sorted()
    const notes = within(box).getByLabelText('Notes')
    await user.type(notes, ' Budget is set.')
    await user.click(within(box).getByRole('button', { name: 'Send to HubSpot' }))

    const undo = within(box).getByRole('button', { name: 'Undo' })
    await waitFor(() => {
      expect(undo).toHaveFocus()
    })
    expect(box.querySelector('[data-slot="follow-up-hold"] [aria-hidden]')).toHaveTextContent(
      /^Sending in \d s\. Nothing has been sent yet\.$/,
    )
    expect(server.wrote('follow-up/send')).toEqual([])

    await pass(5000)
    expect(await screen.findByText('Follow-up sent to HubSpot.')).toBeVisible()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(router.state.location.search).toBe('')
    const sends = server.wrote('follow-up/send')
    expect(sends).toHaveLength(1)
    expect(sends[0]?.path).toBe(`/api/v1/calendar/bookings/${PAST_BOOKING_ID}/follow-up/send`)
    expect(sends[0]?.body).toEqual({
      went: 'held',
      notes: 'Went well. They want a proposal by Friday. Budget is set.',
      tasks: [
        { subject: 'Send the proposal', due: '2026-12-11', due_words: 'Friday', kind: 'email' },
        { subject: 'Call Jo Sample', due: '2026-12-15', due_words: 'next week', kind: 'call' },
      ],
      next_step: 'Proposal by Friday',
    })
    expect(server.bookings().find((booking) => booking.id === PAST_BOOKING_ID)?.follow_up).toBe(
      'done',
    )
  })

  it('sends nothing after Undo, and Enter on the card starts the send', async () => {
    const { box, user } = await sorted()
    // A double press sends once: the second one lands on Undo and changes nothing.
    fireEvent.click(within(box).getByRole('button', { name: 'Send to HubSpot' }))
    fireEvent.click(within(box).getByRole('button', { name: 'Undo' }))
    expect(within(box).getByRole('button', { name: 'Undo' })).toBeVisible()
    await pass(UNDO_GUARD_MS)
    await user.click(within(box).getByRole('button', { name: 'Undo' }))
    await pass(6000)
    expect(server.wrote('follow-up/send')).toEqual([])
    // The focus is back on Send. Off any box or button, Enter sends.
    const card = box.querySelector<HTMLElement>('[data-slot="follow-up-card"]')
    if (!card) throw new Error('No card')
    await waitFor(() => {
      expect(within(box).getByRole('button', { name: 'Send to HubSpot' })).toHaveFocus()
    })
    act(() => {
      within(box).getByRole('heading', { level: 3, name: 'How it went' }).click()
    })
    fireEvent.keyDown(card, { key: 'Enter' })
    expect(await within(box).findByRole('button', { name: 'Undo' })).toBeVisible()
    await pass(5000)
    await screen.findByText('Follow-up sent to HubSpot.')
    expect(server.wrote('follow-up/send')).toHaveLength(1)
  })

  it('"Don’t ask again" closes the question and sends nothing to HubSpot', async () => {
    const { user } = renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
    const box = await panel()
    await user.click(await within(box).findByRole('button', { name: "Don't ask again" }))
    expect(await screen.findByText('Closed. Nothing was sent to HubSpot.')).toBeVisible()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(server.wrote('follow-up/skip')).toHaveLength(1)
    expect(server.wrote('follow-up/send')).toEqual([])
    expect(server.wrote('follow-up/sort')).toEqual([])
  })

  it('asks for an answer before it sorts', async () => {
    const { user } = renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
    const box = await panel()
    const answer = await within(box).findByLabelText('What happened, in your own words')
    await user.click(within(box).getByRole('button', { name: 'Sort it' }))
    expect(within(box).getByText('Say or type what happened first.')).toBeVisible()
    expect(answer).toHaveAttribute('aria-invalid', 'true')
    expect(answer).toHaveFocus()
    expect(server.wrote('follow-up/sort')).toEqual([])
  })

  it('says when AI is off and the card is the rep’s own words', async () => {
    server.set({
      sort: followUpCard({ sorted_by: 'person', notes: ANSWER, tasks: [], next_step: null }),
    })
    const { box } = await sorted()
    expect(box.querySelector('[data-slot="sorted-by-you"]')).toHaveTextContent(
      'AI is off, so these are your own words. Add the rest by hand.',
    )
    expect(box.querySelector('[data-slot="follow-up-unsure"]')).toBeNull()
    expect(within(box).getByLabelText('Notes')).toHaveValue(ANSWER)
  })

  it.each([
    ['a laptop', asLaptop],
    ['a phone', asPhone],
  ])('says only that Claude couldn’t sort it, and never that AI is off, on %s', async (_, on) => {
    on()
    const why = "Claude couldn't sort this. Check the notes and add any follow-ups by hand."
    server.set({
      sort: followUpCard({
        sorted_by: 'person',
        unsure: why,
        notes: ANSWER,
        tasks: [],
        next_step: null,
      }),
    })
    const { box } = await sorted()
    expect(box.querySelector('[data-slot="follow-up-unsure"]')?.textContent).toBe(why)
    expect(within(box).queryByText(/AI is off/)).toBeNull()
    expect(within(box).getByLabelText('Notes')).toHaveValue(ANSWER)
    expect(within(box).getByRole('button', { name: 'Start again' })).toBeEnabled()
  })

  it('says what AI was unsure of, and what HubSpot did not take', async () => {
    server.set({
      sort: followUpCard({ unsure: 'The day for the proposal was not clear.' }),
      sendFollowUp: {
        status: 'partial',
        detail: 'HubSpot took the note but not the tasks. Send it again: nothing lands twice.',
        booking: PAST_BOOKING,
      },
    })
    const { box, user } = await sorted()
    expect(within(box).getByText('The day for the proposal was not clear.')).toBeVisible()
    await user.click(within(box).getByRole('button', { name: 'Send to HubSpot' }))
    await pass(5000)
    await waitFor(() => {
      expect(box.querySelector('[data-slot="follow-up-trouble"]')).toHaveTextContent(
        'HubSpot took the note but not the tasks. Send it again: nothing lands twice.',
      )
    })
    // The card stays, to send again.
    expect(within(box).getByRole('button', { name: 'Send to HubSpot' })).toBeEnabled()
    expect(screen.queryByText('Follow-up sent to HubSpot.')).not.toBeInTheDocument()
  })

  it('says a refusal in the server’s own sentence, and a sort that failed with Try again', async () => {
    server.set({
      sort: () =>
        refused(
          503,
          'ai_unavailable',
          'AI is busy',
          'AI is busy right now. Try again in a minute.',
        ),
    })
    const { user } = renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
    const box = await panel()
    await user.type(await within(box).findByLabelText('What happened, in your own words'), ANSWER)
    await user.click(within(box).getByRole('button', { name: 'Sort it' }))
    expect(
      await within(box).findByText("Your answer wasn't sorted. Nothing was sent."),
    ).toBeVisible()
    // The answer is still there.
    expect(within(box).getByLabelText('What happened, in your own words')).toHaveValue(ANSWER)
    server.set({ sort: followUpCard() })
    await user.click(within(box).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(box.querySelector('[data-slot="follow-up-card"]')).not.toBeNull()
    })
  })

  it('holds Send while someone with no HubSpot user has follow-up tasks on the card', async () => {
    server.set({ hubspot: 'none' })
    const { box, user } = await sorted()
    const why = box.querySelector('[data-slot="follow-up-no-user"]')
    expect(why).toHaveTextContent(
      "You don't have a HubSpot user, so follow-up tasks from you can't go to HubSpot. Take them off and send the rest, then ask a teammate to add them.",
    )
    const send = within(box).getByRole('button', { name: 'Send to HubSpot' })
    expect(send).toBeDisabled()
    expect(send).toHaveAccessibleDescription(why?.textContent ?? 'none')
    // With the tasks off, the outcome and the notes go.
    await user.click(within(box).getByRole('button', { name: /^Remove .*: Send the proposal$/ }))
    await user.click(within(box).getByRole('button', { name: /^Remove .*: Call Jo Sample$/ }))
    expect(box.querySelector('[data-slot="follow-up-no-user"]')).toBeNull()
    await user.click(within(box).getByRole('button', { name: 'Send to HubSpot' }))
    await pass(5000)
    await waitFor(() => {
      expect(server.wrote('follow-up/send').map((call) => call.body)).toEqual([
        expect.objectContaining({ went: 'held', tasks: [] }),
      ])
    })
  })

  it('says the server’s refusal of tasks from someone with no HubSpot user, and keeps the card', async () => {
    // This browser still thinks the person has a HubSpot user: the server knows better.
    server.set({
      sendFollowUp: () =>
        refused(
          409,
          'no_hubspot_user',
          "You don't have a HubSpot user",
          "Follow-up tasks from you can't go to HubSpot. Take them off and send the rest, then ask a teammate to add them.",
        ),
    })
    const { box, user } = await sorted()
    await user.click(within(box).getByRole('button', { name: 'Send to HubSpot' }))
    await pass(5000)
    await waitFor(() => {
      expect(box.querySelector('[data-slot="follow-up-refused"]')).toHaveTextContent(
        "You don't have a HubSpot user. Follow-up tasks from you can't go to HubSpot. Take them off and send the rest, then ask a teammate to add them.",
      )
    })
    expect(within(box).getByDisplayValue('Send the proposal')).toBeVisible()
    expect(within(box).getByRole('button', { name: 'Send to HubSpot' })).toBeEnabled()
  })

  it.each([
    ['done', { follow_up: 'done' as const }, 'This follow-up is done.'],
    ['skipped', { follow_up: 'skipped' as const }, 'This follow-up was closed without sending.'],
    ['cancelled', { status: 'cancelled' as const }, 'This meeting was cancelled.'],
  ])('says so, with nothing to send, when it is %s', async (_name, change, words) => {
    server = bookingServer({ bookings: [{ ...PAST_BOOKING, ...change }] })
    renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
    const box = await panel()
    expect(await within(box).findByText(words)).toBeVisible()
    expect(within(box).queryByRole('button', { name: 'Sort it' })).toBeNull()
    expect(within(box).queryByRole('textbox')).toBeNull()
  })

  it('says a meeting has not ended yet', async () => {
    renderCalendar(`/calendar?follow_up=${BOOKING_ID}`)
    const box = await panel()
    expect(await within(box).findByText("This meeting hasn't ended yet.")).toBeVisible()
    expect(within(box).queryByRole('button', { name: 'Sort it' })).toBeNull()
  })

  it('lets a Viewer read the question and send nothing', async () => {
    server.set({ role: 'viewer' })
    renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
    const box = await panel()
    expect(await within(box).findByLabelText('What happened, in your own words')).toBeDisabled()
    expect(within(box).queryByRole('button', { name: 'Sort it' })).toBeNull()
    expect(within(box).queryByRole('button', { name: "Don't ask again" })).toBeNull()
  })

  it('is a sheet from the bottom on a phone', async () => {
    asPhone()
    renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
    const box = await panel()
    expect(box).toHaveAttribute('data-slot', 'bottom-sheet')
    expect(await within(box).findByRole('button', { name: 'Sort it' })).toBeVisible()
  })

  describe('by the keyboard (PLAN-V41 T3-9)', () => {
    const sendIn = (box: HTMLElement): HTMLElement =>
      within(box).getByRole('button', { name: 'Send to HubSpot' })

    /** A sort that waits for the test. */
    function slowSort(): { done: () => Promise<void> } {
      let release: (() => void) | undefined
      server.set({
        sort: () =>
          new Promise((resolve) => {
            release = () => {
              resolve(followUpCard())
            }
          }),
      })
      return {
        done: () =>
          act(async () => {
            release?.()
            await vi.advanceTimersByTimeAsync(0)
          }),
      }
    }

    async function asked(): Promise<{
      box: HTMLElement
      answer: HTMLElement
      user: ReturnType<typeof renderCalendar>['user']
    }> {
      const { user } = renderCalendar(`/calendar?follow_up=${PAST_BOOKING_ID}`)
      const box = await panel()
      const answer = await within(box).findByLabelText('What happened, in your own words')
      await user.type(answer, ANSWER)
      return { box, answer, user }
    }

    it.each([
      ['Ctrl', '{Control>}{Enter}{/Control}'],
      ['Cmd', '{Meta>}{Enter}{/Meta}'],
    ])('sorts with %s+Enter in the box, then sends with Enter', async (_name, keys) => {
      const { box, answer, user } = await asked()
      await user.keyboard(keys)
      await waitFor(() => {
        expect(sendIn(box)).toHaveFocus()
      })
      expect(server.wrote('follow-up/sort').map((call) => call.body)).toEqual([
        { text: ANSWER, source: 'typed' },
      ])
      expect(answer).not.toBeInTheDocument()

      await pass(UNDO_GUARD_MS)
      await user.keyboard('{Enter}')
      await waitFor(() => {
        expect(within(box).getByRole('button', { name: 'Undo' })).toHaveFocus()
      })
      await pass(5000)
      await screen.findByText('Follow-up sent to HubSpot.')
      expect(server.wrote('follow-up/send')).toHaveLength(1)
    })

    it('leaves a plain Enter in the box a new line, and says the keys on the button', async () => {
      const { box, answer, user } = await asked()
      await user.keyboard('{Enter}{Shift>}{Control>}{Enter}{/Control}{/Shift}')
      expect(server.wrote('follow-up/sort')).toEqual([])
      expect(answer).toHaveFocus()
      const sort = within(box).getByRole('button', { name: 'Sort it' })
      expect(sort).toHaveTextContent('Sort itCtrlEnter')
      expect(sort).toHaveAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter')
    })

    it('keeps the focus in the panel while AI sorts, and a double press never sends', async () => {
      const sort = slowSort()
      const { box, user } = await asked()
      await user.tab()
      await user.tab()
      expect(within(box).getByRole('button', { name: 'Sort it' })).toHaveFocus()
      await user.keyboard('{Enter}')
      await waitFor(() => {
        expect(box.querySelector('[data-slot="follow-up-sorting"]')).not.toBeNull()
      })
      expect(box).toContainElement(document.activeElement as HTMLElement)
      await sort.done()
      await waitFor(() => {
        expect(sendIn(box)).toHaveFocus()
      })
      // The second press of a double one, and a key still down since the first.
      await user.keyboard('{Enter}')
      expect(within(box).queryByRole('button', { name: 'Undo' })).toBeNull()
      await pass(UNDO_GUARD_MS)
      const held = new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat: true,
        bubbles: true,
        cancelable: true,
      })
      act(() => {
        sendIn(box).dispatchEvent(held)
      })
      expect(held.defaultPrevented).toBe(true)
      await pass(6000)
      expect(server.wrote('follow-up/send')).toEqual([])
    })

    it('leaves the focus with someone at work beside the panel', async () => {
      const sort = slowSort()
      const { box, user } = await asked()
      await user.click(within(box).getByRole('button', { name: 'Sort it' }))
      const beside = screen.getByRole('button', { name: 'Book a meeting' })
      act(() => {
        beside.focus()
      })
      await sort.done()
      await waitFor(() => {
        expect(sendIn(box)).toBeVisible()
      })
      expect(beside).toHaveFocus()
    })

    it('goes back to the box with "Start again", and to what was pressed when a sort failed', async () => {
      const { box, user } = await sorted()
      await user.click(within(box).getByRole('button', { name: 'Start again' }))
      const question = (): HTMLElement =>
        within(box).getByLabelText('What happened, in your own words')
      expect(question()).toHaveFocus()

      server.set({
        sort: () => refused(503, 'ai_unavailable', 'AI is busy', 'Try again in a minute.'),
      })
      await user.keyboard('{Control>}{Enter}{/Control}')
      await within(box).findByText("Your answer wasn't sorted. Nothing was sent.")
      expect(question()).toHaveFocus()
      await user.click(within(box).getByRole('button', { name: 'Sort it' }))
      await waitFor(() => {
        expect(server.wrote('follow-up/sort')).toHaveLength(3)
      })
      await waitFor(() => {
        expect(within(box).getByRole('button', { name: 'Sort it' })).toHaveFocus()
      })
    })

    it('has the focus on Send while it sends, and after HubSpot refused it', async () => {
      let answer: (() => void) | undefined
      server.set({
        sendFollowUp: () =>
          new Promise((resolve) => {
            answer = () => {
              resolve(refused(502, 'hubspot_down', 'HubSpot is down', 'Try again in a minute.'))
            }
          }),
      })
      const { box, user } = await sorted()
      await user.keyboard('{Enter}')
      await pass(5000)
      const sending = await within(box).findByRole('button', { name: 'Sending to HubSpot.' })
      expect(sending).toHaveFocus()
      expect(sending).toHaveAttribute('aria-disabled', 'true')
      await user.keyboard('{Enter}')
      await act(async () => {
        answer?.()
        await vi.advanceTimersByTimeAsync(0)
      })
      await within(box).findByRole('alert')
      expect(sendIn(box)).toHaveFocus()
      expect(server.wrote('follow-up/send')).toHaveLength(1)
    })

    it('has the focus on the card, not on the page, when Send is off', async () => {
      server.set({ hubspot: 'none' })
      const { box } = await sorted()
      expect(sendIn(box)).toBeDisabled()
      expect(box).toContainElement(document.activeElement as HTMLElement)
      expect(document.activeElement).not.toBe(box)
    })
  })

  const footOf = (box: HTMLElement): HTMLElement => {
    const foot = box.querySelector<HTMLElement>('[data-slot="follow-up-actions"]')
    if (!foot) throw new Error('No row of buttons')
    return foot
  }
  const namesIn = (row: HTMLElement): (string | null)[] =>
    within(row)
      .getAllByRole('button')
      .map((button) => button.textContent)

  it('keeps the card’s buttons to one row on a phone, with "Start again" at the top of the card', async () => {
    // Three buttons one under the other took a fifth of the screen, over the card.
    asPhone()
    const { box, user } = await sorted()
    const foot = footOf(box)
    // (The "Enter" hint is in the page and hidden on touch by its style.)
    expect(namesIn(foot)).toEqual(["Don't ask again", 'Send to HubSpotEnter'])
    expect(foot).toHaveClass('max-sm:flex-nowrap')
    expect(foot).not.toHaveClass('max-sm:flex-col-reverse')
    // "Start again" is still one tap away, above the card's fields, and keeps the answer.
    const again = within(box).getByRole('button', { name: 'Start again' })
    expect(foot.contains(again)).toBe(false)
    await user.click(again)
    expect(await within(box).findByLabelText('What happened, in your own words')).toHaveValue(
      ANSWER,
    )
    // The answer's own two buttons share a row too.
    const first = within(box).getByRole('button', { name: 'Sort it' }).parentElement
    expect(first).toHaveClass('max-sm:flex-nowrap')
    expect(first).not.toHaveClass('max-sm:flex-col-reverse')
  })

  it('keeps all three buttons in the card’s foot on a laptop', async () => {
    const { box } = await sorted()
    expect(namesIn(footOf(box))).toEqual(['Start again', "Don't ask again", 'Send to HubSpotEnter'])
  })
})
