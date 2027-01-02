/**
 * A meeting agreed on a call, on the call's note card (PLAN-V35 T6-6), against the fake backend
 * (`fake-server.ts`): the card shows it, "Book it" opens the booking card filled from the note,
 * the booking carries the note, and there is no part when no meeting was agreed. One meeting is one
 * booking (PLAN-V41 T1-2): while it is on its way the button is off, here and in another tab.
 *
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallNoteOut } from '@/api/types'
import { JO, note, NOTE_ID, options, SAMPLE } from '@/apps/assistant/card/fixtures'
import { NoteCard } from '@/apps/companies/call-logs/note-card'
import { SAMPLE_USER } from '@/test/fake-auth'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { MELBOURNE } from '../fixtures'
import { connectingDone } from '../use-connect'
import { BOOKINGS_PATH, bookingServer, forgetBookings, type BookingServer } from './fake-server'
import { bookingOut, draftOut, NEW_BOOKING_ID } from './fixtures'
import { UNDO_GUARD_MS } from './hold-undo'
import { InFrame } from './in-frame'
import type * as Notes from './note-bookings'
import { rememberNoteBooking } from './note-bookings'
import { fieldsFrom } from './start'
import type * as Kept from './unsent'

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
    <InFrame>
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
      />
    </InFrame>,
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

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

let server: BookingServer

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  asLaptop()
  connectingDone()
  forgetBookings()
  server = bookingServer({ features: ['companies.call_logs', 'calendar.book'] })
})

afterEach(() => {
  forgetBookings()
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
    await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await pass(5000)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({ source: 'call_note', source_ref: NOTE_ID })

    // The part now says it is booked, with the time and its brief, and offers no second booking.
    await waitFor(() => {
      expect(within(meeting).getByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
    })
    expect(meeting).toHaveTextContent('Wed 9 Dec, 10:00 am')
    expect(within(meeting).getByRole('link', { name: 'Open the brief' })).toHaveAttribute(
      'href',
      `/calendar?booking=${NEW_BOOKING_ID}`,
    )
    expect(within(meeting).queryByRole('button', { name: /^Book it/ })).toBeNull()
    // The button it came from is gone, and the focus stayed in the part.
    await waitFor(() => {
      expect(meeting.contains(document.activeElement)).toBe(true)
    })
  })

  it('books once when "Book it" on the note is pressed again meanwhile', async () => {
    const { user } = renderCard()
    const meeting = await shown()
    const ownButton = (): HTMLElement =>
      within(meeting).getByRole('button', { name: /: the meeting with / })
    await user.click(ownButton())
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    await user.click(within(dialog).getByRole('button', { name: 'Book it' }))

    // It is off, and says what goes on, from the press on.
    expect(ownButton()).toHaveAccessibleName(`Booking…: the meeting with ${SAMPLE.name}`)
    expect(ownButton()).toHaveAttribute('aria-disabled', 'true')
    await pass(UNDO_GUARD_MS)
    await user.click(ownButton())
    fireEvent.click(ownButton())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // And while the server answers.
    let answer: (booking: ReturnType<typeof bookingOut>) => void = () => undefined
    server.set({
      book: () =>
        new Promise((resolve) => {
          answer = resolve
        }),
    })
    await pass(5000)
    expect(server.booked()).toHaveLength(1)
    await user.click(ownButton())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    answer(bookingOut({ source: 'call_note', source_ref: NOTE_ID }))
    expect(await within(meeting).findByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
    expect(server.booked()).toHaveLength(1)
  })

  it('stays off while nobody knows if it is booked: only the same booking can be tried again', async () => {
    server.set({ lost: ({ method, path }) => method === 'POST' && path === BOOKINGS_PATH })
    const { user } = renderCard()
    const meeting = await shown()
    await user.click(within(meeting).getByRole('button', { name: /^Book it/ }))
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
    await pass(5000)
    await screen.findByText('Not confirmed yet.')
    const off = within(meeting).getByRole('button', { name: /^Not confirmed yet: the meeting/ })
    expect(off).toHaveAttribute('aria-disabled', 'true')
    await user.click(off)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    server.set({ lost: () => false })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await within(meeting).findByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
    expect(new Set(server.booked().map((body) => body.send_key)).size).toBe(1)
    expect(server.bookings()).toHaveLength(1)
  })

  it('remembers a booked note in this browser', async () => {
    const { user, unmount } = renderCard()
    await user.click(within(await shown()).getByRole('button', { name: /^Book it/ }))
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
    await pass(5000)
    await screen.findByText('Booked. The invite is on its way.')
    unmount()

    renderCard()
    const again = await shown()
    expect(within(again).getByRole('heading', { level: 3, name: 'Booked' })).toBeVisible()
    expect(within(again).queryByRole('button', { name: /^Book it/ })).toBeNull()
  })

  describe('open in two tabs', () => {
    /** The other tab of this browser: its own copy of the code, and the same storage. */
    async function otherTab(): Promise<{ notes: typeof Notes; kept: typeof Kept }> {
      vi.resetModules()
      return { notes: await import('./note-bookings'), kept: await import('./unsent') }
    }

    /** The browser tells every other tab of a change, and never the one that made it. */
    function heard(key: string): void {
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key }))
      })
    }

    it('shows "Booked" the moment the other tab has booked it', async () => {
      renderCard()
      const meeting = await shown()
      expect(within(meeting).getByRole('button', { name: /^Book it/ })).toBeVisible()
      const other = await otherTab()
      other.notes.rememberNoteBooking(NOTE_ID, { id: NEW_BOOKING_ID, when: 'Wed 9 Dec, 10:00 am' })
      heard('calendar.note-bookings')
      expect(
        await within(meeting).findByRole('heading', { level: 3, name: 'Booked' }),
      ).toBeVisible()
      expect(within(meeting).queryByRole('button', { name: /^Book it/ })).toBeNull()
    })

    it('books nothing from a card that was open before the other tab booked it', async () => {
      const { user } = renderCard()
      await user.click(within(await shown()).getByRole('button', { name: /^Book it/ }))
      const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
      const other = await otherTab()
      other.notes.rememberNoteBooking(NOTE_ID, { id: NEW_BOOKING_ID, when: 'Wed 9 Dec, 10:00 am' })
      heard('calendar.note-bookings')
      await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        /^This meeting is booked already: Wed 9 Dec, 10:00 am\.$/,
      )
      await pass(20_000)
      expect(server.booked()).toEqual([])
    })

    it('books nothing while the other tab is booking it', async () => {
      const { user } = renderCard()
      await user.click(within(await shown()).getByRole('button', { name: /^Book it/ }))
      const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
      const other = await otherTab()
      other.kept.keepUnsent(SAMPLE_USER.id, {
        key: 'the-other-card',
        start: { source: 'call_note', sourceRef: NOTE_ID },
        fields: fieldsFrom({ source: 'call_note' }),
        name: SAMPLE.name,
        when: null,
        meeting: { booking: null, note: NOTE_ID, guest: null, at: null },
        state: 'going',
        at: Date.now(),
        until: Date.now() + 5000,
        sent: null,
      })
      await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        'Not booked yet. This meeting is being booked in another tab.',
      )
      await pass(6000)
      expect(server.booked()).toEqual([])
    })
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
    expect(meeting).toHaveTextContent('Wed 9 Dec, 10:00 am')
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
    rememberNoteBooking(NOTE_ID, { id: NEW_BOOKING_ID, when: 'Wed 9 Dec, 10:00 am' })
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
    expect(meeting).toHaveTextContent('Wed 9 Dec, 10:00 am')
    expect(within(meeting).getByRole('link', { name: 'Finish it in Calendar' })).toHaveAttribute(
      'href',
      '/calendar',
    )
    expect(within(meeting).queryByRole('button', { name: /^Book it/ })).toBeNull()
  })

  it('keeps this browser’s memory while the server’s list has no booking for the note', async () => {
    rememberNoteBooking(NOTE_ID, { id: NEW_BOOKING_ID, when: 'Wed 9 Dec, 10:00 am' })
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
