/**
 * One meeting is booked once, whatever the card (PLAN-V41 T1-6): the client never gets two invites.
 * Each card has a key of its own, and one meeting can be open in several: a free time in call prep
 * in two tabs, a card whose tab was closed in its 5 seconds and a new one, or a call note whose
 * first booking Outlook refused. With the real buttons and cards, and the fake backend, which has
 * the server's own rule. The clock moves only when a test says so: it is Tuesday 8 December 2026,
 * 10:15 am in Melbourne.
 *
 * Made-up names only: Northwind, Jo Sample and Sam Sample.
 */
import { act, fireEvent, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallNoteOut } from '@/api/types'
import { note, NOTE_ID } from '@/apps/assistant/card/fixtures'
import { HOLD_MS } from '@/lib/hold'
import { SAMPLE_USER } from '@/test/fake-auth'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { refused } from '../fake-server'
import { MELBOURNE, NOW } from '../fixtures'
import { bookingServer, forgetBookings, type BookingServer } from './fake-server'
import {
  BOOKING_WORDS,
  bookingOut,
  COMPANY,
  draftFor,
  JO,
  NEW_BOOKING_ID,
  SAM,
  THU_2,
  THU_3,
  THU_LABEL,
  WED_10,
  WED_11,
  WED_LABEL,
  whenLabel,
} from './fixtures'
import { FreeTimesBox } from './free-times-box'
import { UNDO_GUARD_MS } from './hold-undo'
import { InFrame, Opener } from './in-frame'
import { NoteMeeting } from './note-meeting'
import type * as Store from './on-its-way'
import { forgetOnItsWay } from './on-its-way'
import { pass } from './pass'
import type { Meeting } from './same-meeting'
import { fieldsFrom, type BookingStart } from './start'
import type * as Kept from './unsent'
import { unsentOf, type Unsent } from './unsent'

const ME = SAMPLE_USER.id
const ALREADY = `Already booked. | Northwind | You have a meeting with Jo Sample at that time already: ${WED_LABEL}.`
/** Wednesday at 10 with Jo, as the call note has it too. */
const WED_WITH_JO: Meeting = {
  booking: null,
  note: NOTE_ID,
  guest: JO.id,
  at: Date.parse(WED_10),
}
const AGREED: NonNullable<CallNoteOut['meeting']> = {
  day: '2026-12-09',
  day_words: 'Wednesday',
  time: '10:00',
  time_words: 'at 10',
  starts_at: WED_10,
  time_zone: MELBOURNE,
  minutes: 60,
  place_kind: 'their_office',
  why: null,
}
const FROM_CALENDAR: BookingStart = {
  source: 'calendar',
  companyId: COMPANY.id,
  companyName: COMPANY.name,
  contactId: JO.id,
  startsAt: WED_10,
}

const callPrep = <FreeTimesBox companyKey={COMPANY.id} companyName={COMPANY.name} person={JO} />
const callNote = (
  <NoteMeeting
    note={note({
      company_key: COMPANY.id,
      company_name: COMPANY.name,
      person: { id: JO.id, name: JO.name, title: JO.job_title },
      meeting: AGREED,
    })}
  />
)
const fromCalendar = <Opener name="From Calendar" start={FROM_CALENDAR} />

let server: BookingServer

/** The page is there: who is signed in, what this browser kept, and the times are known. */
async function open(children: ReactNode, path = '/companies') {
  const app = renderWithProviders(<InFrame>{children}</InFrame>, { route: path })
  await pass(300)
  return app
}
type User = Awaited<ReturnType<typeof open>>['user']

const PREP = /Wed 9 Dec, 10:00 am$/
const NOTE = /the meeting with Northwind$/

/** The button of this meeting opens a card, and its first check is here. */
async function press(user: User, name: string | RegExp): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name }))
  await pass(1000)
  return screen.getByRole('dialog')
}

async function bookIt(user: User): Promise<void> {
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Book it' }))
}

/** To the end of the 5 seconds, and its answer. */
async function ended(): Promise<void> {
  await pass(HOLD_MS)
  await pass(0)
}

/** Each message on the screen, as it reads, without its button. */
function messages(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')]
    .filter((one) => one.dataset.removed !== 'true')
    .map((one) =>
      [
        one.querySelector('[data-title]')?.textContent,
        ...[...one.querySelectorAll('[data-slot="booking-message"] > span:not(.sr-only)')].map(
          (line) => line.textContent,
        ),
      ]
        .filter(Boolean)
        .join(' | ')
        .replaceAll('\u00a0', ' '),
    )
}

/** The same once they are drawn. */
async function shown(): Promise<string[]> {
  await pass(50)
  return messages()
}

/** The tab closes in the 5 seconds, and the same page is opened again 20 seconds later. */
async function closedInTheHold(children: ReactNode, name: RegExp) {
  const app = await open(children)
  const card = await press(app.user, name)
  fireEvent.change(within(card).getByLabelText('Title'), { target: { value: 'Floor plans' } })
  await pass(500)
  await bookIt(app.user)
  await pass(2000)
  act(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))
  })
  app.unmount()
  forgetOnItsWay()
  await pass(20_000)
  expect(server.booked()).toEqual([])
  const next = await open(children)
  expect(await shown()).toEqual(["Your booking with Northwind wasn't sent."])
  return next
}

/** Another tab of this browser: its own copy of the code, and the same storage. */
async function otherTab(): Promise<{ kept: typeof Kept; store: typeof Store }> {
  vi.resetModules()
  return { kept: await import('./unsent'), store: await import('./on-its-way') }
}

/** The browser tells every other tab of a change, and never the one that made it. */
async function heard(): Promise<void> {
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: `calendar.unsent-bookings.${ME}` }))
  })
  await pass(0)
}

/** The same meeting's card in another tab, in its 5 seconds. */
function theOther(changes: Partial<Unsent> = {}): Omit<Unsent, 'tab'> {
  return {
    key: 'the-other-card',
    start: FROM_CALENDAR,
    fields: fieldsFrom(FROM_CALENDAR),
    name: 'Northwind',
    when: null,
    meeting: WED_WITH_JO,
    state: 'going',
    at: Date.now(),
    until: Date.now() + HOLD_MS,
    sent: null,
    ...changes,
  }
}

beforeEach(() => {
  startManualClock()
  vi.setSystemTime(new Date(NOW))
  asLaptop()
  forgetBookings()
  let made = 0
  server = bookingServer({
    draft: (body) => draftFor(body),
    book: (body) => {
      made += 1
      return bookingOut({
        id: `${NEW_BOOKING_ID.slice(0, -1)}${String(made)}`,
        starts_at: body.starts_at,
        ends_at: body.ends_at,
        when_label: whenLabel(body.starts_at),
        contact: body.contact_id === SAM.id ? { id: SAM.id, name: SAM.name } : JO,
        source: body.source,
        source_ref: body.source_ref ?? null,
      })
    },
  })
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

describe('a card that a closed tab didn’t send', () => {
  it.each<[string, ReactNode, RegExp]>([
    ['a free time in call prep', callPrep, PREP],
    ['a call note’s meeting', callNote, NOTE],
  ])('is what the button of %s opens: one card, one key', async (_name, children, name) => {
    const { user } = await closedInTheHold(children, name)
    const card = await press(user, name)
    expect(within(card).getByLabelText('Title')).toHaveValue('Floor plans')
    expect(within(card).queryByRole('alert')).toBeNull()
    // Its message is gone with it, so there is no second way to the same card.
    expect(await shown()).toEqual([])
    await bookIt(user)
    await ended()
    expect(await shown()).toEqual([`Booked. The invite is on its way. | Northwind, ${WED_LABEL}`])
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({ title: 'Floor plans' })
    await pass(60_000)
    expect(await shown()).toEqual([])
    expect(unsentOf(ME)).toEqual([])
  })

  it('isn’t offered any more once another card has booked the meeting', async () => {
    const { user } = await closedInTheHold(
      <>
        {callPrep}
        {fromCalendar}
      </>,
      PREP,
    )
    await press(user, 'From Calendar')
    await bookIt(user)
    // Until it is booked, the older one is still there: this one may yet be undone.
    expect(await shown()).toContain("Your booking with Northwind wasn't sent.")
    await ended()
    expect(await shown()).toEqual([`Booked. The invite is on its way. | Northwind, ${WED_LABEL}`])
    expect(server.booked()).toHaveLength(1)
  })

  it('stays when what was booked is another meeting', async () => {
    const { user } = await closedInTheHold(
      <>
        {callPrep}
        <Opener name="Thursday" start={{ ...FROM_CALENDAR, startsAt: THU_2 }} />
      </>,
      PREP,
    )
    await press(user, 'Thursday')
    await bookIt(user)
    await ended()
    expect(await shown()).toContain("Your booking with Northwind wasn't sent.")
  })

  it('keeps the button off while a newer card for the note is on its way', async () => {
    // The card was open before the closed tab's booking was offered in this tab.
    const other = await otherTab()
    const { user } = await open(callNote)
    await press(user, NOTE)
    other.kept.keepUnsent(ME, theOther({ until: Date.now() - 3000 }))
    await heard()
    expect(await shown()).toEqual(["Your booking with Northwind wasn't sent."])
    await bookIt(user)
    expect(screen.getByRole('button', { name: NOTE })).toHaveAccessibleName(/^Booking…/)
    await ended()
    expect(await shown()).toEqual([`Booked. The invite is on its way. | Northwind, ${WED_LABEL}`])
    expect(server.booked()).toHaveLength(1)
  })
})

describe('two open tabs', () => {
  it.each<[string, ReactNode, RegExp]>([
    ['call prep', callPrep, PREP],
    ['a call note', callNote, NOTE],
  ])('on %s: the second one books nothing while the first does', async (_n, children, name) => {
    const other = await otherTab()
    const { user } = await open(children)
    await press(user, name)
    other.kept.keepUnsent(ME, theOther())
    await bookIt(user)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not booked yet. This meeting is being booked in another tab.',
    )
    await pass(HOLD_MS * 4)
    expect(server.booked()).toEqual([])
  })

  it('a card for another time isn’t held back', async () => {
    const other = await otherTab()
    const { user } = await open(callPrep)
    await press(user, PREP)
    other.kept.keepUnsent(
      ME,
      theOther({ meeting: { ...WED_WITH_JO, note: null, at: Date.parse(THU_2) } }),
    )
    await bookIt(user)
    await ended()
    expect(server.booked()).toHaveLength(1)
  })

  it('a card that wasn’t sent goes from the first tab once the second has booked the meeting', async () => {
    await closedInTheHold(callPrep, PREP)
    const other = await otherTab()
    other.kept.endOffers(ME, 'the-other-card', WED_WITH_JO)
    // This tab may be in the background by then.
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await heard()
    expect(await shown()).toEqual([])
    visible.mockRestore()
  })

  it('a card that waits to be fixed goes the same way', async () => {
    const { user } = await open(
      <>
        <label>
          Notes <textarea />
        </label>
        {callPrep}
      </>,
    )
    await press(user, PREP)
    server.set({
      book: () => refused(409, 'guest_no_email', 'No email for the guest', BOOKING_WORDS.noEmail),
    })
    await bookIt(user)
    await pass(UNDO_GUARD_MS)
    // The rep types on the call, so a card would cover their words.
    await user.type(screen.getByLabelText(/^Notes/), 'They like Wednesday')
    await ended()
    expect((await shown())[0]).toMatch(/^Not booked yet\./)
    const other = await otherTab()
    other.kept.endOffers(ME, 'the-other-card', WED_WITH_JO)
    await heard()
    expect(await shown()).toEqual([])
  })
})

describe('a booking that the server keeps', () => {
  const KEPT = (): Response =>
    Response.json(
      {
        title: "Outlook didn't accept it",
        status: 503,
        detail: "Outlook didn't accept the request.",
        code: 'outlook_unavailable',
        booking_id: NEW_BOOKING_ID,
      },
      { status: 503, headers: { 'content-type': 'application/problem+json' } },
    )

  async function refusedByOutlook() {
    const app = await open(callNote)
    await press(app.user, NOTE)
    server.set({ book: KEPT })
    await bookIt(app.user)
    await ended()
    expect((await shown())[0]).toMatch(/^Not confirmed yet\..*It waits in Calendar\.$/)
    return app
  }

  it('holds back another tab’s card for the same note, which says where it waits', async () => {
    await refusedByOutlook()
    // Nothing that was typed is kept for it: the server has it.
    expect(unsentOf(ME)).toEqual([])
    const { store } = await otherTab()
    const { queryClient } = renderWithProviders(<p>Another tab</p>)
    const start: BookingStart = { source: 'call_note', sourceRef: NOTE_ID }
    const card = { start, fields: fieldsFrom(start), check: null }
    queryClient.setQueryData(['auth', 'me'], { state: 'signed_in', user: SAMPLE_USER })
    expect(store.takenBy(queryClient, card, 'the-other-card', null)).toEqual({
      words: 'It waits in Calendar.',
      booked: false,
    })
  })

  it.each<[string, (app: Awaited<ReturnType<typeof open>>) => void]>([
    [
      'its message is gone',
      () => {
        forgetOnItsWay()
      },
    ],
    [
      'its tab is closed',
      () => {
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))
      },
    ],
    [
      'somebody else signs in',
      ({ queryClient }) => {
        queryClient.setQueryData(['auth', 'me'], { state: 'signed_out', reason: null })
      },
    ],
  ])('holds nobody back once %s: the server has the last word', async (_name, happens) => {
    const app = await refusedByOutlook()
    const { kept } = await otherTab()
    expect(kept.heldBy(ME, 'the-other-card', WED_WITH_JO)).not.toBeNull()
    act(() => {
      happens(app)
    })
    await pass(0)
    expect(kept.heldBy(ME, 'the-other-card', WED_WITH_JO)).toBeNull()
  })
})

describe('the same meeting from two cards in one tab', () => {
  it('books nothing while the first is on its way', async () => {
    const { user } = await open(
      <>
        {callPrep}
        {fromCalendar}
      </>,
    )
    await press(user, PREP)
    await bookIt(user)
    await pass(UNDO_GUARD_MS)
    await press(user, 'From Calendar')
    await bookIt(user)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not booked yet. This meeting is being booked already.',
    )
    await ended()
    expect(server.booked()).toHaveLength(1)
  })

  it('knows a time that was only typed, once the server has read it', async () => {
    const { user } = await open(
      <>
        {callPrep}
        <Opener
          name="Typed"
          start={{ ...FROM_CALENDAR, startsAt: null, day: '2026-12-09', time: '10:00' }}
        />
      </>,
    )
    await press(user, 'Typed')
    await bookIt(user)
    // So its free time in call prep is off too.
    expect(screen.getByRole('button', { name: PREP })).toHaveAccessibleName(`Booking… ${WED_LABEL}`)
    await ended()
    expect(server.booked()).toHaveLength(1)
  })
})

describe('the server has the last word', () => {
  const STANDS = bookingOut({
    id: '0e0e0e0e-1111-2222-3333-444444444444',
    starts_at: WED_10,
    ends_at: WED_11,
    when_label: WED_LABEL,
    source: 'call_prep',
  })

  /** Booked from another computer meanwhile: nothing here knows of it. */
  async function bookedElsewhere(children: ReactNode, name: string | RegExp, path?: string) {
    const app = await open(children, path)
    await press(app.user, name)
    server.set({ book: undefined })
    server.add(STANDS)
    await bookIt(app.user)
    await ended()
    return app
  }

  it('"Already booked." with its own sentence, the way to Calendar, and no Try again', async () => {
    const { user } = await bookedElsewhere(callPrep, PREP)
    expect(await shown()).toEqual([ALREADY])
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    // Nothing of it is kept, and the time can be looked at again.
    expect(unsentOf(ME)).toEqual([])
    expect(screen.getByRole('button', { name: PREP })).not.toHaveAttribute('aria-disabled')
    expect(server.bookings()).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Open Calendar' }))
    expect(await shown()).toEqual([])
  })

  it('goes by itself after 10 seconds, and on Calendar it needs no way there', async () => {
    await bookedElsewhere(fromCalendar, 'From Calendar', '/calendar')
    expect(await shown()).toEqual([ALREADY])
    expect(screen.queryByRole('button', { name: 'Open Calendar' })).toBeNull()
    await pass(9000)
    expect(messages()).toEqual([ALREADY])
    await pass(1500)
    expect(await shown()).toEqual([])
  })

  it('ends an older card for that meeting too', async () => {
    const { user } = await closedInTheHold(
      <>
        {callPrep}
        {fromCalendar}
      </>,
      PREP,
    )
    await press(user, 'From Calendar')
    server.add(STANDS)
    await bookIt(user)
    await ended()
    expect(await shown()).toEqual([ALREADY])
  })

  it('says it for a call note’s meeting at another time, which can be moved there', async () => {
    const { user } = await open(callNote)
    await press(user, NOTE)
    server.add({
      ...STANDS,
      starts_at: THU_2,
      ends_at: THU_3,
      when_label: THU_LABEL,
      source: 'call_note',
      source_ref: NOTE_ID,
    })
    await bookIt(user)
    await ended()
    expect(await shown()).toEqual([
      `Already booked. | Northwind | This call note's meeting is booked for ${THU_LABEL}. Move it in Calendar.`,
    ])
  })
})
