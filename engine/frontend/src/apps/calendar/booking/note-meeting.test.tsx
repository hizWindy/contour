/**
 * A meeting agreed on a call, on the call's note card (PLAN-V35 T6-6), against the fake backend
 * (`fake-server.ts`): the card shows it, "Book it" opens the booking card filled from the note,
 * the booking carries the note, and there is no part when no meeting was agreed.
 *
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallNoteOut } from '@/api/types'
import { JO, note, NOTE_ID, options, SAMPLE } from '@/apps/assistant/card/fixtures'
import { NoteCard } from '@/apps/companies/call-logs/note-card'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { MELBOURNE } from '../fixtures'
import { connectingDone } from '../use-connect'
import { BOOKINGS_PATH, bookingServer, type BookingServer } from './fake-server'
import { bookingOut, draftOut, NEW_BOOKING_ID } from './fixtures'
import { forgetNoteBookings, rememberNoteBooking } from './note-bookings'

const LAZY = 5000
const OTHER_BOOKING_ID = '0d0d0d0d-1111-2222-3333-444444444444'
/** The person on the call, with HubSpot's own id (digits). */
const PERSON = { ...JO, id: '7001' }
type NoteMeetingData = NonNullable<CallNoteOut['meeting']>

/** "They agreed to meet Tuesday at 10": Tuesday 24 November 2026, 10:00 am in Melbourne. */
function agreed(change: Partial<NoteMeetingData> = {}): NoteMeetingData {
  return {
    day: '2026-11-24',
    day_words: 'Tuesday',
    time: '10:00',
    time_words: 'at 10',
    starts_at: '2026-11-23T23:00:00Z',
    time_zone: MELBOURNE,
    minutes: 60,
    place_kind: 'their_office',
    why: null,
    ...change,
  }
}

function renderCard(change: Partial<CallNoteOut> = {}, readOnly = false) {
  return renderWithProviders(
    <NoteCard
      note={note({ person: PERSON, meeting: agreed(), ...change })}
      options={options()}
      today="2026-11-19"
      active={false}
      editing={false}
      readOnly={readOnly}
      landing={null}
      onActivate={() => undefined}
      onEditing={() => undefined}
      onToggleLeftOut={() => undefined}
      onRemove={() => undefined}
      edit={() => undefined}
    />,
  )
}

const part = (): HTMLElement | null => document.querySelector('[data-slot="note-meeting"]')

async function shown(): Promise<HTMLElement> {
  return waitFor(() => {
    const found = part()
    if (!found) throw new Error('No meeting part yet')
    return found
  })
}

let server: BookingServer

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  asLaptop()
  connectingDone()
  forgetNoteBookings()
  server = bookingServer({ features: ['companies.call_logs', 'calendar.book'] })
})

afterEach(() => {
  forgetNoteBookings()
  toast.dismiss()
})

describe('a meeting agreed on a call', () => {
  it('shows next to the call, with the day and the time as code read them', async () => {
    renderCard()
    const meeting = await shown()
    expect(within(meeting).getByRole('heading', { level: 3, name: 'Meeting agreed' })).toBeVisible()
    expect(meeting).toHaveTextContent(/Tue 24 Nov, 10:00 am/)
    expect(meeting).toHaveTextContent(/1 hour · Their office/)
    expect(
      within(meeting).getByRole('button', {
        name: `Book it: the meeting with ${SAMPLE.name}`,
      }),
    ).toHaveAttribute('aria-haspopup', 'dialog')
    // It sits in the card, under the call's summary.
    expect(meeting.closest('article')).toHaveAttribute('data-note', NOTE_ID)
  })

  it('opens the booking card filled from the note, and the booking carries the note', async () => {
    server.set({ book: bookingOut({ source: 'call_note' }) })
    const { user } = renderCard()
    const meeting = await shown()
    await user.click(within(meeting).getByRole('button', { name: /^Book it/ }))

    const dialog = await screen.findByRole(
      'dialog',
      { name: `Book a meeting: ${SAMPLE.name}` },
      { timeout: LAZY },
    )
    await waitFor(() => {
      expect(server.drafts()[0]).toEqual({
        company_id: SAMPLE.key,
        contact_id: PERSON.id,
        starts_at: '2026-11-23T23:00:00Z',
        minutes: 60,
        place_kind: 'their_office',
      })
    })
    const bookIt = within(dialog).getByRole('button', { name: 'Book it' })
    await waitFor(() => {
      expect(bookIt).toBeEnabled()
    })
    await user.click(bookIt)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({ source: 'call_note', source_ref: NOTE_ID })

    // The part now says it is booked, with the time and its brief, and offers no second booking.
    await waitFor(() => {
      expect(within(meeting).getByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
    })
    expect(meeting).toHaveTextContent('Wed 9 Dec, 10:00 am to 11:00 am')
    expect(within(meeting).getByRole('link', { name: 'Open the brief' })).toHaveAttribute(
      'href',
      `/calendar?booking=${NEW_BOOKING_ID}`,
    )
    expect(within(meeting).queryByRole('button', { name: /^Book it/ })).toBeNull()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(meeting.contains(document.activeElement)).toBe(true)
    })
  })

  it('remembers a booked note in this browser', async () => {
    const { user, unmount } = renderCard()
    await user.click(within(await shown()).getByRole('button', { name: /^Book it/ }))
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    const bookIt = within(dialog).getByRole('button', { name: 'Book it' })
    await waitFor(() => {
      expect(bookIt).toBeEnabled()
    })
    await user.click(bookIt)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    await screen.findByText('Meeting booked.')
    unmount()

    renderCard()
    const again = await shown()
    expect(within(again).getByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
    expect(within(again).queryByRole('button', { name: /^Book it/ })).toBeNull()
  })

  it('shows a note booked on another device as booked: the server says which note', async () => {
    // Nothing is remembered in this browser. The booking itself carries the note's id.
    server = bookingServer({
      features: ['companies.call_logs', 'calendar.book'],
      bookings: [bookingOut({ source: 'call_note', source_ref: NOTE_ID, status: 'moved' })],
    })
    renderCard()
    const meeting = await shown()
    expect(await within(meeting).findByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
    expect(meeting).toHaveTextContent('Wed 9 Dec, 10:00 am to 11:00 am')
    expect(within(meeting).getByRole('link', { name: 'Open the brief' })).toHaveAttribute(
      'href',
      `/calendar?booking=${NEW_BOOKING_ID}`,
    )
    expect(within(meeting).queryByRole('button', { name: /^Book it/ })).toBeNull()
    // Another note's booking, or one from the Calendar tab, isn't this note's.
    expect(server.sent.filter((call) => call.path === BOOKINGS_PATH)).toHaveLength(1)
    expect(server.sent.find((call) => call.path === BOOKINGS_PATH)?.search.get('when')).toBe('all')
  })

  it('believes the server over this browser: a cancelled meeting can be booked again', async () => {
    rememberNoteBooking(NOTE_ID, { id: NEW_BOOKING_ID, when: 'Wed 9 Dec, 10:00 am to 11:00 am' })
    server = bookingServer({
      features: ['companies.call_logs', 'calendar.book'],
      bookings: [
        bookingOut({
          source: 'call_note',
          source_ref: NOTE_ID,
          status: 'cancelled',
          cancelled_at: '2026-12-07T23:20:00Z',
        }),
        // Someone else's note, and a booking from the Calendar tab: neither is this note's.
        bookingOut({ id: OTHER_BOOKING_ID, source: 'call_note', source_ref: 'another-note' }),
      ],
    })
    renderCard()
    const meeting = await shown()
    expect(
      await within(meeting).findByRole('button', { name: /^Book it/ }, { timeout: LAZY }),
    ).toBeVisible()
    expect(within(meeting).getByRole('heading', { level: 3, name: 'Meeting agreed' })).toBeVisible()
    expect(within(meeting).queryByRole('link', { name: 'Open the brief' })).toBeNull()
  })

  it('says a booking that is not finished, and offers no second one', async () => {
    server = bookingServer({
      features: ['companies.call_logs', 'calendar.book'],
      bookings: [
        bookingOut({
          source: 'call_note',
          source_ref: NOTE_ID,
          status: 'sending',
          needs_finish: true,
          hubspot_state: 'waiting',
        }),
      ],
    })
    renderCard()
    const meeting = await shown()
    expect(
      await within(meeting).findByRole('heading', { level: 3, name: 'Booking not finished' }),
    ).toBeVisible()
    expect(meeting).toHaveTextContent('Wed 9 Dec, 10:00 am to 11:00 am')
    expect(within(meeting).getByRole('link', { name: 'Finish it in Calendar' })).toHaveAttribute(
      'href',
      '/calendar',
    )
    expect(within(meeting).queryByRole('button', { name: /^Book it/ })).toBeNull()
  })

  it('keeps this browser’s memory while the server’s list has no booking for the note', async () => {
    rememberNoteBooking(NOTE_ID, { id: NEW_BOOKING_ID, when: 'Wed 9 Dec, 10:00 am to 11:00 am' })
    renderCard()
    const meeting = await shown()
    expect(within(meeting).getByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
    await waitFor(() => {
      expect(server.sent.some((call) => call.path === BOOKINGS_PATH)).toBe(true)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(within(meeting).getByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
  })

  it('names what was not said, and sends the rep’s own words for the server to read', async () => {
    server.set({
      draft: draftOut({
        ready: false,
        starts_at: null,
        ends_at: null,
        when_label: null,
        problems: [{ code: 'day_unreadable', words: 'Pick the day.' }],
      }),
    })
    const { user } = renderCard({
      meeting: agreed({
        day: null,
        day_words: 'early next week',
        starts_at: null,
        minutes: null,
        place_kind: null,
        why: 'Pick the day: "early next week" is not one day.',
      }),
    })
    const meeting = await shown()
    expect(meeting).toHaveTextContent('early next week, 10:00 am')
    expect(
      within(meeting).getByText('Pick the day: "early next week" is not one day.'),
    ).toBeVisible()
    await user.click(within(meeting).getByRole('button', { name: /^Book it/ }))
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    expect(await within(dialog).findByText('Pick the day.')).toBeVisible()
    expect(server.drafts()[0]).toEqual({
      company_id: SAMPLE.key,
      contact_id: PERSON.id,
      day: 'early next week',
      time: '10:00',
      said_at: '2026-11-19T01:00:00Z',
    })
    expect(within(dialog).getByRole('button', { name: 'Book it' })).toBeDisabled()

    // A day with no time: the time is named as missing. Code never picks one.
    renderCard({
      meeting: agreed({ time: null, time_words: '', starts_at: null }),
    })
    await waitFor(() => {
      expect(document.querySelectorAll('[data-slot="note-meeting"]')).toHaveLength(2)
    })
    expect(document.querySelectorAll('[data-slot="note-meeting"]')[1]).toHaveTextContent(
      'Tue 24 Nov, no time said',
    )
  })

  it('has no part when no meeting was agreed', async () => {
    renderCard({ meeting: null })
    await screen.findByRole('heading', { level: 2, name: SAMPLE.name })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(part()).toBeNull()
    expect(screen.queryByText('Meeting agreed')).not.toBeInTheDocument()
  })

  it('has no part without the Calendar tick', async () => {
    server.set({ features: ['companies.call_logs'] })
    renderCard()
    await screen.findByRole('heading', { level: 2, name: SAMPLE.name })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(part()).toBeNull()
  })

  it('shows a Viewer the meeting, with nothing to press', async () => {
    server.set({ role: 'viewer' })
    renderCard({}, true)
    const meeting = await shown()
    expect(meeting).toHaveTextContent(/Tue 24 Nov, 10:00 am/)
    expect(within(meeting).queryByRole('button')).toBeNull()
  })
})
