/**
 * The Assistant's meeting card (PLAN-V35 T6-4), with the fake backend, a fake mic and a fake
 * clock, at a laptop's width (1440px) and a phone's (390px):
 *
 * - book: the card opens with what the words gave, the draft is asked with ids only, a clash shows
 *   and never blocks. Enter or "Book it" closes it at once (PLAN-V41 T1-2), the message at the foot
 *   of the page counts the 5 seconds, Undo sends nothing and brings Calendar's card, and then
 *   Calendar's own route books once (`source: assistant`);
 * - a double press, and "send it" said twice, book once;
 * - the platform and what it's about, as said (PLAN-V41 T2-9), in the command and in a change;
 * - move: the booking the words named, with only the day or the time that was said;
 * - cancel: "Keep it" has the focus, the hold, Undo, and one cancel;
 * - several choices: the card asks which one and sends nothing until one is picked;
 * - each `state` that can't book: the server's words, no Send;
 * - by voice: "send it" after a spoken command, and in a conversation "make it 3 pm", "send it"
 *   and "cancel", with the card's boxes in the command request, and how the booking ended;
 * - the hand-over opens the card for all three actions.
 *
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { AssistantCommand, Schemas } from '@/api/types'
import { refused, type Sent } from '@/apps/calendar/fake-server'
import { MELBOURNE, NOW } from '@/apps/calendar/fixtures'
import {
  bookingServer,
  forgetBookings,
  type BookingServer,
} from '@/apps/calendar/booking/fake-server'
import {
  BOOKING_ID,
  bookingOut,
  clashOut,
  COMPANY,
  draftFor,
  draftOut,
  FRI_1030,
  FRI_930,
  JO,
  NO_TEAMS_LINK,
  NORTHWIND_BOOKING,
  PAST_BOOKING_ID,
  REVIEW_CLASH,
  THU_2,
  THU_3,
  WED_10,
  WED_11,
} from '@/apps/calendar/booking/fixtures'
import { UNDO_GUARD_MS } from '@/apps/calendar/booking/hold-undo'
import { InFrame } from '@/apps/calendar/booking/in-frame'
import { FakeMic } from '@/apps/companies/call-notes/mic/fake-mic'
import { HOLD_MS } from '@/lib/hold'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import VoiceBar from '../voice/bar'
import type { Times } from '../voice/bar-session'
import { handOver } from '../voice/hand-over'
import { setKeepListening } from '../voice/keep-listening'
import { closeVoiceBar, openVoiceBar } from '../voice/store'
import { minutesSaid, placeSaid, platformSaid } from './booking-said'
import { cardCan, doneWords } from './booking-words'
import { API, CLOCK, command, options } from './fixtures'
import { CardHost } from './host'
import { closeCard, openCard, openedCard } from './store'

type AssistantBooking = Schemas['AssistantBooking']
type Hit = Schemas['AssistantBookingHit']

const LAZY = 5000
const BOOK_WORDS = 'Book a meeting with Jo Sample at Northwind on Wed 9 Dec at 10:00 am.'
const MOVE_WORDS = 'Move Contour and Northwind, Tue 8 Dec, 10:00 am, to Thu 10 Dec at 2:00 pm.'
const CANCEL_WORDS = 'Cancel Contour and Northwind, Tue 8 Dec, 10:00 am.'
const NOT_CONNECTED_WORDS = 'Connect your Outlook calendar first, on the Calendar tab.'

const NORTHWIND_HIT: Hit = {
  id: BOOKING_ID,
  title: 'Contour and Northwind',
  when_label: 'Tue 8 Dec, 10:00 am',
  starts_at: NORTHWIND_BOOKING.starts_at,
  ends_at: NORTHWIND_BOOKING.ends_at,
  time_zone: MELBOURNE,
  company_id: COMPANY.id,
  company_name: COMPANY.name,
  contact_id: JO.id,
  contact_name: JO.name,
  place: 'Level 3, 1 Sample Street',
  place_kind: 'their_office',
}
const SAMPLE_HIT: Hit = {
  ...NORTHWIND_HIT,
  id: PAST_BOOKING_ID,
  title: 'Contour and Sample Logistics Pty Ltd',
  when_label: 'Fri 11 Dec, 9:30 am',
  company_id: '9002',
  company_name: 'Sample Logistics Pty Ltd',
  contact_id: null,
  contact_name: 'Pat Sample',
  place: null,
  place_kind: 'online',
}
const SAMPLE_BOOKING = bookingOut({
  id: PAST_BOOKING_ID,
  title: SAMPLE_HIT.title,
  starts_at: FRI_930,
  ends_at: FRI_1030,
  when_label: 'Fri 11 Dec, 9:30 am to 10:30 am',
})

function part(change: Partial<AssistantBooking> = {}): AssistantBooking {
  return {
    state: 'connected',
    company_id: null,
    contact_id: null,
    who: null,
    day: null,
    day_words: '',
    time: null,
    time_words: '',
    starts_at: null,
    time_zone: MELBOURNE,
    minutes: null,
    place_kind: null,
    place: null,
    found: null,
    choices: [],
    ...change,
  }
}

/** "Meeting with Jo at Northwind, Wednesday 10, at their office". */
function bookCommand(
  booking: Partial<AssistantBooking> = {},
  change: Partial<AssistantCommand> = {},
): AssistantCommand {
  return command({
    action: 'book_meeting',
    read_back: BOOK_WORDS,
    company: {
      found: {
        key: COMPANY.id,
        name: COMPANY.name,
        city: 'Melbourne',
        industry: null,
        source: 'hubspot',
      },
      choices: [],
      from_page: false,
      heard: 'Northwind',
    },
    booking: part({
      company_id: COMPANY.id,
      contact_id: JO.id,
      day: '2026-12-09',
      day_words: 'Wednesday',
      time: '10:00',
      time_words: '10',
      starts_at: WED_10,
      place_kind: 'their_office',
      ...booking,
    }),
    ...change,
  })
}

function moveCommand(
  booking: Partial<AssistantBooking> = {},
  change: Partial<AssistantCommand> = {},
): AssistantCommand {
  return command({
    action: 'move_meeting',
    read_back: MOVE_WORDS,
    booking: part({
      company_id: COMPANY.id,
      day: '2026-12-10',
      day_words: 'Thursday',
      time: '14:00',
      time_words: 'at 2',
      starts_at: THU_2,
      found: NORTHWIND_HIT,
      ...booking,
    }),
    ...change,
  })
}

function cancelCommand(
  booking: Partial<AssistantBooking> = {},
  change: Partial<AssistantCommand> = {},
): AssistantCommand {
  return command({
    action: 'cancel_meeting',
    read_back: CANCEL_WORDS,
    booking: part({ company_id: COMPANY.id, found: NORTHWIND_HIT, ...booking }),
    ...change,
  })
}

/** The Assistant's own routes beside Calendar's: the options, and the command step. */
function assistantRoutes(answers: AssistantCommand[] = []) {
  const asked: Sent[] = []
  const routes = (call: Sent): Response | undefined => {
    if (call.path === API.options) return Response.json(options())
    if (call.path === API.summary) {
      return Response.json({ to_confirm: 0, needs_look: 0, logged_today: 0 })
    }
    if (call.path === API.command && call.method === 'POST') {
      asked.push(call)
      const next = answers[asked.length - 1] ?? command({ action: 'unknown', read_back: '?' })
      return Response.json(next)
    }
    return undefined
  }
  return { asked, routes }
}

/** A booking server that also answers the Assistant's routes. */
function serverWith(
  bookings = [NORTHWIND_BOOKING, SAMPLE_BOOKING],
  answers: AssistantCommand[] = [],
): { server: BookingServer; asked: Sent[] } {
  const { asked, routes: more } = assistantRoutes(answers)
  const server = bookingServer({ bookings, role: null })
  const fetchNow = globalThis.fetch
  // The Assistant's routes first, then the booking server's own.
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const call: Sent = { method: request.method, path: url.pathname, search: url.searchParams }
      if (request.method !== 'GET') {
        call.body = await request
          .clone()
          .json()
          .catch(() => undefined)
      }
      return more(call) ?? fetchNow(request)
    }),
  )
  return { server, asked }
}

function show(made: AssistantCommand, source: 'mic' | 'typed' = 'typed') {
  const mic = new FakeMic()
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
  const view = renderWithProviders(
    <InFrame>
      <CardHost env={mic.env()} makeTool={mic.tool} times={{ guard: 0 }} />
    </InFrame>,
    { queryClient },
  )
  act(() => {
    openCard({ kind: 'command', command: made, words: 'a meeting', source })
  })
  return { mic, ...view }
}

async function card(name?: string): Promise<HTMLElement> {
  return screen.findByRole('dialog', name ? { name } : undefined, { timeout: LAZY })
}

/** The card with its draft back: the button is on. */
async function ready(found: HTMLElement, button = 'Book it'): Promise<HTMLElement> {
  const main = await within(found).findByRole('button', { name: button }, { timeout: LAZY })
  await waitFor(() => {
    expect(main).toBeEnabled()
  })
  return main
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function gone(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
}

/** Calendar's own booking card, which an Undo brings back. */
async function cameBack(title = 'Book a meeting: Northwind'): Promise<HTMLElement> {
  return screen.findByRole('dialog', { name: title }, { timeout: LAZY })
}

const undoButton = (): Promise<HTMLElement> => screen.findByRole('button', { name: 'Undo' })

beforeEach(() => {
  vi.useFakeTimers({ ...CLOCK, now: new Date(NOW) })
  asLaptop()
  forgetBookings()
})

afterEach(() => {
  act(() => {
    closeVoiceBar()
    closeCard()
    forgetBookings()
    toast.dismiss()
  })
  window.localStorage.clear()
  setKeepListening(true)
})

// --- Book -----------------------------------------------------------------------------------------

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('book a meeting in the Assistant, on %s', (_width, size) => {
  it('opens with what the words gave, and books once after the 5 seconds', async () => {
    size()
    const { server } = serverWith()
    const { user } = show(bookCommand())
    const found = await card(BOOK_WORDS)
    expect(found.querySelector('[data-slot=review-card]')).toHaveAttribute(
      'data-action',
      'book_meeting',
    )
    await ready(found)
    // Who and when, as the draft checked them. Only ids went up: never a name or an email.
    expect(within(found).getByText('Jo Sample')).toBeInTheDocument()
    expect(within(found).getByLabelText('Day')).toHaveValue('2026-12-09')
    expect(within(found).getByLabelText('Time')).toHaveValue('10:00')
    expect(server.drafts()).toEqual([
      { company_id: COMPANY.id, contact_id: JO.id, starts_at: WED_10, place_kind: 'their_office' },
    ])
    expect(JSON.stringify(server.drafts())).not.toContain('@')

    await user.click(within(found).getByRole('button', { name: 'Book it' }))
    // The card closes at once. The message counts, with Undo, and nothing has gone.
    expect(openedCard()).toBeNull()
    await gone()
    expect(await screen.findByText('Booking Northwind, Wed 9 Dec, 10:00 am')).toBeVisible()
    expect(await undoButton()).toBeVisible()
    expect(server.booked()).toEqual([])
    await wait(HOLD_MS)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    const [sent, ...more] = server.booked()
    expect(more).toEqual([])
    expect(Date.parse(sent?.ends_at ?? '')).toBe(Date.parse(WED_11))
    expect(sent).toMatchObject({
      source: 'assistant',
      starts_at: WED_10,
      company_id: COMPANY.id,
      contact_id: JO.id,
      place_kind: 'their_office',
    })
  })
})

describe('book a meeting in the Assistant', () => {
  it('Enter on the card books, and Undo, Esc or closing in the 5 seconds sends nothing', async () => {
    const { server } = serverWith()
    const { user } = show(bookCommand())
    const found = await card()
    await ready(found)
    await waitFor(() => {
      expect(found.querySelector('[data-slot="booking-flow"]')).toHaveFocus()
    })
    // The press that opened the card isn't the one that books.
    await wait(UNDO_GUARD_MS)
    await user.keyboard('{Enter}')
    const undo = await undoButton()
    await wait(UNDO_GUARD_MS)
    await user.click(undo)
    // Calendar's own card is back, with everything the words gave.
    const back = await cameBack()
    await waitFor(() => {
      expect(within(back).getByLabelText('Time')).toHaveValue('10:00')
    })
    expect(within(back).getByText('Jo Sample')).toBeInTheDocument()
    await wait(HOLD_MS + 1000)
    expect(server.booked()).toEqual([])

    // Esc in the 5 seconds is Undo too.
    await user.click(within(back).getByRole('button', { name: 'Book it' }))
    await undoButton()
    await wait(UNDO_GUARD_MS)
    await user.keyboard('{Escape}')
    await cameBack()
    await wait(HOLD_MS + 1000)
    expect(server.booked()).toEqual([])
    // Esc once more closes it, and nothing goes.
    await user.keyboard('{Escape}')
    await gone()
    await wait(HOLD_MS + 1000)
    expect(server.booked()).toEqual([])
  })

  it('the card’s own Cancel closes it, and nothing goes', async () => {
    const { server } = serverWith()
    const { user } = show(bookCommand())
    const found = await card()
    await ready(found)
    await user.click(within(found).getByRole('button', { name: 'Cancel' }))
    await gone()
    await wait(HOLD_MS + 1000)
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(server.booked()).toEqual([])
  })

  it('books once on a double press, and nothing while Enter is held down', async () => {
    const { server } = serverWith()
    show(bookCommand())
    const found = await card()
    const main = await ready(found)
    const flow = found.querySelector<HTMLElement>('[data-slot="booking-flow"]')
    if (!flow) throw new Error('No card')
    await wait(UNDO_GUARD_MS)
    fireEvent.keyDown(flow, { key: 'Enter', repeat: true })
    expect(openedCard()).not.toBeNull()
    // A double press: the second one lands on the card as it fades, or on the message's Undo.
    fireEvent.click(main)
    fireEvent.click(main)
    await wait(50)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await wait(HOLD_MS)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    await wait(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
  })

  it('Enter does nothing for the first half second after the card opens', async () => {
    const { server } = serverWith()
    const mic = new FakeMic()
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    renderWithProviders(
      <CardHost env={mic.env()} makeTool={mic.tool} times={{ guard: 60_000 }} />,
      {
        queryClient,
      },
    )
    act(() => {
      openCard({ kind: 'command', command: bookCommand(), words: 'a meeting', source: 'typed' })
    })
    const found = await card()
    await ready(found)
    const flow = found.querySelector<HTMLElement>('[data-slot="booking-flow"]')
    if (!flow) throw new Error('No card')
    fireEvent.keyDown(flow, { key: 'Enter' })
    expect(openedCard()).not.toBeNull()
    await wait(HOLD_MS + 1000)
    expect(server.booked()).toEqual([])
  })

  it('shows a clash and what it clashes with, and still books', async () => {
    const { server } = serverWith()
    server.set({ clash: clashOut([REVIEW_CLASH]) })
    const { user } = show(bookCommand())
    const found = await card()
    await ready(found)
    const clash = await within(found).findByText('You have another meeting at 10:30 am.')
    expect(clash.parentElement).toHaveTextContent(
      'You have another meeting at 10:30 am. Design review. You can still book it.',
    )
    await user.click(within(found).getByRole('button', { name: 'Book it' }))
    await wait(HOLD_MS)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
  })

  it('says what is missing in the server’s words, and keeps the button off until it is fixed', async () => {
    const { server } = serverWith()
    server.set({
      draft: (body) =>
        body.starts_at || body.time
          ? draftOut()
          : draftOut({
              ready: false,
              starts_at: null,
              ends_at: null,
              when_label: null,
              problems: [{ code: 'time_missing', words: 'Pick a time.' }],
            }),
    })
    show(
      bookCommand(
        { starts_at: null, time: null, time_words: 'morning' },
        { unsure: "'Morning' isn't a time. Pick one." },
      ),
    )
    const found = await card()
    expect(await within(found).findByText('Pick a time.')).toBeInTheDocument()
    expect(within(found).getByText("'Morning' isn't a time. Pick one.")).toBeInTheDocument()
    expect(within(found).getByRole('button', { name: 'Book it' })).toBeDisabled()
    // Code never picks a time: only the day that was said goes up.
    expect(server.drafts()).toEqual([
      { company_id: COMPANY.id, contact_id: JO.id, day: '2026-12-09', place_kind: 'their_office' },
    ])
    expect(server.booked()).toEqual([])
  })

  it('says so when Outlook does not confirm, and never books twice', async () => {
    const { server } = serverWith()
    // No answer at all: nobody knows whether Outlook has it.
    server.set({ book: () => Promise.reject(new TypeError('Failed to fetch')) })
    const { user } = show(bookCommand())
    const found = await card()
    await user.click(await ready(found))
    await wait(HOLD_MS)
    // The card has closed: the message says it, with Try again under the same key.
    const title = await screen.findByText('Not confirmed yet.')
    expect(title.closest('[data-sonner-toast]')).toHaveTextContent("Contour didn't hear back.")
    await gone()
    server.set({ book: undefined })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    const keys = server.booked().map((sent) => sent.send_key)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(1)
  })

  it('brings the card back with the reason when Outlook says no, and books once', async () => {
    const { server } = serverWith()
    server.set({
      book: () =>
        refused(503, 'outlook_unavailable', "Outlook can't be reached", 'Try again soon.'),
    })
    const { user } = show(bookCommand())
    await user.click(await ready(await card()))
    await wait(HOLD_MS)
    const back = await cameBack()
    expect(within(back).getByRole('alert')).toHaveTextContent(
      "Not booked yet. Outlook can't be reached. Try again soon.",
    )
    server.set({ book: undefined })
    await wait(UNDO_GUARD_MS)
    await user.click(await ready(back))
    await wait(HOLD_MS)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    const keys = server.booked().map((sent) => sent.send_key)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(1)
  })

  it('lists the companies the words could mean, and a pick fills the card', async () => {
    const { server } = serverWith()
    server.set({
      draft: (body) =>
        body.company_id
          ? draftOut()
          : draftOut({
              ready: false,
              company: null,
              contact: null,
              problems: [{ code: 'contact_not_found', words: "We couldn't find Jo." }],
            }),
    })
    const { user } = show(
      bookCommand(
        { company_id: null, contact_id: null, who: 'Jo' },
        {
          company: {
            found: null,
            choices: [
              {
                key: COMPANY.id,
                name: 'Northwind',
                city: 'Melbourne',
                industry: null,
                source: 'hubspot',
              },
              {
                key: '9002',
                name: 'Northwind Pty Ltd',
                city: 'Perth',
                industry: null,
                source: 'hubspot',
              },
              // A lead that isn't in HubSpot can't be linked to a meeting: it isn't offered.
              {
                key: 'lead:1',
                name: 'Northwind Sample',
                city: null,
                industry: null,
                source: 'lead',
              },
            ],
            from_page: false,
            heard: 'Northwind',
          },
        },
      ),
    )
    const found = await card()
    const list = await within(found).findByRole('group', { name: 'Which Northwind?' })
    expect(within(list).getAllByRole('button')).toHaveLength(2)
    // A double Enter is one press: the card has the focus after it, and nothing is booked.
    await wait(UNDO_GUARD_MS)
    within(list)
      .getByRole('button', { name: /^Northwind Pty Ltd/ })
      .focus()
    await user.keyboard('{Enter}{Enter}')
    await wait(HOLD_MS)
    await ready(found)
    expect(within(found).queryByRole('group', { name: 'Which Northwind?' })).toBeNull()
    expect(found.querySelector('[data-slot=booking-flow]')).toHaveFocus()
    expect(server.drafts().at(-1)).toMatchObject({ company_id: '9002', who: 'Jo' })
    expect(server.booked()).toEqual([])
  })
})

// --- Each state that can't book ---------------------------------------------------------------------

describe('when the Assistant can’t book', () => {
  it.each([
    ['not_connected', NOT_CONNECTED_WORDS, true],
    ['reconnect', 'Sign in to Outlook again, on the Calendar tab.', true],
    ['off', "Calendar isn't set up here yet.", false],
    ['no_access', "You don't have the “Book meetings in Outlook” tick. Ask Pat Sample.", false],
    ['failed', "Contour couldn't check your Outlook calendar just now. Try again.", false],
  ] as const)('%s: the server’s words, and no Send', async (state, words, canConnect) => {
    const { server } = serverWith()
    show(command({ action: 'book_meeting', read_back: words, booking: part({ state }) }))
    const found = await card(words)
    expect(found.querySelector('[data-slot=review-card]')).toHaveAttribute('data-state', state)
    const buttons = within(found)
      .getAllByRole('button')
      .map((button) => button.textContent)
    expect(buttons).toEqual(canConnect ? ['Close', 'Open Calendar'] : ['Close'])
    await waitFor(() => {
      expect(within(found).getByRole('button', { name: 'Close' })).toHaveFocus()
    })
    await wait(1000)
    // Nothing was asked of Calendar, and nothing can be sent.
    expect(server.drafts()).toEqual([])
    expect(server.booked()).toEqual([])
  })

  it.each([
    ['move_meeting', moveCommand],
    ['cancel_meeting', cancelCommand],
  ] as const)('%s with Outlook not connected shows the words too', async (_action, make) => {
    const { server } = serverWith()
    const { user } = show(
      make(
        { state: 'not_connected', found: null, starts_at: null },
        { read_back: NOT_CONNECTED_WORDS },
      ),
    )
    const found = await card(NOT_CONNECTED_WORDS)
    expect(within(found).queryByRole('button', { name: /Move it|Cancel the meeting/ })).toBeNull()
    await user.click(within(found).getByRole('button', { name: 'Close' }))
    await gone()
    expect(server.sent.filter((call) => call.method === 'POST')).toEqual([])
  })

  it('a command from a server with no booking part says its words, with Close', async () => {
    serverWith()
    show(command({ action: 'book_meeting', read_back: 'Book a meeting.' }))
    const found = await card('Book a meeting.')
    expect(within(found).getAllByRole('button')).toHaveLength(1)
  })
})

// --- Move -----------------------------------------------------------------------------------------

// --- The platform, and what it's about (PLAN-V41 T2-9) ---------------------------------------------

describe("the platform and what it's about, as said", () => {
  const platform = (found: HTMLElement): string | null | undefined =>
    within(found)
      .getByRole('radiogroup', { name: 'Platform' })
      .querySelector('[aria-checked="true"]')?.textContent
  const about = (found: HTMLElement): HTMLElement =>
    within(found).getByRole('textbox', { name: /^What it's about/ })

  it('fill the whole card, which books with them', async () => {
    const { server } = serverWith()
    server.set({ draft: (body) => draftFor(body) })
    const { user } = show(
      bookCommand({
        place_kind: 'online',
        online_with: 'teams',
        about: 'The test fit',
        unplaced: 'Bring the samples',
      }),
    )
    const found = await card()
    const main = await ready(found)
    expect(platform(found)).toContain('Microsoft Teams')
    // What was heard and has no box of its own is there too, so no word is lost.
    expect(about(found)).toHaveValue('The test fit\nBring the samples')
    expect(within(found).getByText('Only your team sees this.')).toBeInTheDocument()
    // The card was spoken already: it has no second mic.
    expect(within(found).queryByRole('button', { name: 'Speak it' })).toBeNull()

    await user.click(main)
    await wait(HOLD_MS)
    await waitFor(() => {
      expect(server.booked()).toHaveLength(1)
    })
    expect(server.booked()[0]).toMatchObject({
      place_kind: 'online',
      online_with: 'teams',
      about: 'The test fit\nBring the samples',
      about_in_invite: false,
    })
  })

  it('a platform whose link is pasted asks for it, and books nothing before', async () => {
    const { server } = serverWith()
    server.set({ draft: (body) => draftFor(body) })
    show(bookCommand({ place_kind: 'online', online_with: 'zoom' }))
    const found = await card()
    expect(platform(found)).toContain('Zoom')
    expect(within(found).getByRole('textbox', { name: 'Zoom link' })).toHaveValue('')
    expect(within(found).getByRole('button', { name: 'Book it' })).toBeDisabled()
    expect(server.booked()).toEqual([])
  })

  it('a move takes the platform, and has no "What it\'s about"', async () => {
    const { server } = serverWith()
    server.set({ draft: (body) => draftFor(body) })
    show(moveCommand({ place_kind: 'online', online_with: 'meet' }))
    const found = await card(MOVE_WORDS)
    await waitFor(() => {
      expect(server.drafts()).toContainEqual({
        booking_id: BOOKING_ID,
        starts_at: THU_2,
        place_kind: 'online',
        online_with: 'meet',
      })
    })
    expect(platform(found)).toContain('Google Meet')
    expect(within(found).queryByRole('textbox', { name: /^What it's about/ })).toBeNull()
  })

  it('leaves out a person who could not be found, with one press', async () => {
    const { server } = serverWith()
    const problem = { code: 'contact_not_found', words: 'Nobody called Jo was found.' }
    server.set({
      draft: (body) =>
        body.who
          ? draftOut({ ready: false, contact: null, contact_choices: [JO], problems: [problem] })
          : draftOut({ contact: null }),
    })
    const { user } = show(bookCommand({ contact_id: null, who: 'Jo' }))
    const found = await card()
    await user.click(await within(found).findByRole('button', { name: 'Leave them out' }))
    await waitFor(() => {
      expect(server.drafts().at(-1)).not.toHaveProperty('who')
    })
    await ready(found)
    expect(within(found).getByText(/Nobody is invited yet/)).toBeInTheDocument()
  })

  it('says what the card can take, and how it ended when Outlook gave no link', () => {
    expect(cardCan('book_meeting')).toBe(
      "On this card you can change the day, the time, the length, the place, the platform or what it's about, send or cancel. Try 'make it 3 pm'.",
    )
    expect(cardCan('move_meeting')).toBe(
      "On this card you can change the day, the time, the length, the place or the platform, send or cancel. Try 'make it 3 pm'.",
    )
    const noLink = bookingOut(NO_TEAMS_LINK)
    expect(doneWords('book_meeting', noLink)).toBe('Booked, but Outlook gave no Teams link.')
    expect(doneWords('move_meeting', noLink)).toBe('Moved, but Outlook gave no Teams link.')
    expect(doneWords('book_meeting', bookingOut())).toMatch(/^Meeting booked\. /)
  })
})

describe('move a meeting in the Assistant', () => {
  it('moves the booking the words named, once, after the 5 seconds', async () => {
    const { server } = serverWith()
    server.set({ draft: (body) => draftFor(body) })
    const { user } = show(moveCommand())
    const found = await card(MOVE_WORDS)
    const main = await ready(found, 'Move it')
    expect(server.drafts()).toEqual([{ booking_id: BOOKING_ID, starts_at: THU_2 }])
    await user.click(main)
    await gone()
    expect(await screen.findByText('Moving Northwind to Thu 10 Dec, 2:00 pm')).toBeVisible()
    expect(await undoButton()).toBeInTheDocument()
    expect(server.wrote('move')).toEqual([])
    await wait(HOLD_MS)
    expect(await screen.findByText('Moved. Outlook told the guest.')).toBeVisible()
    const [moved, ...more] = server.wrote('move')
    expect(more).toEqual([])
    expect(moved?.path).toBe(`/api/v1/calendar/bookings/${BOOKING_ID}/move`)
    const body = moved?.body as { starts_at: string; ends_at: string; change_key: string }
    expect(body.starts_at).toBe(THU_2)
    expect(Date.parse(body.ends_at)).toBe(Date.parse(THU_3))
    expect(body.change_key).toMatch(/^[A-Za-z0-9_.:-]{8,80}$/)
    expect(server.booked()).toEqual([])
  })

  it('with only a day said, asks the draft for that day and keeps the booking’s own time', async () => {
    const { server } = serverWith()
    show(moveCommand({ starts_at: null, time: null, time_words: '' }))
    const found = await card()
    await ready(found, 'Move it')
    expect(server.drafts()).toEqual([{ booking_id: BOOKING_ID, day: '2026-12-10' }])
  })

  it('a double press moves once', async () => {
    const { server } = serverWith()
    show(moveCommand())
    const found = await card()
    fireEvent.click(await ready(found, 'Move it'))
    await wait(50)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await wait(HOLD_MS)
    expect(await screen.findByText('Moved. Outlook told the guest.')).toBeVisible()
    await wait(HOLD_MS)
    expect(server.wrote('move')).toHaveLength(1)
  })
})

// --- Cancel ---------------------------------------------------------------------------------------

describe('cancel a meeting in the Assistant', () => {
  it('"Keep it" has the focus, so a stray Enter cancels nothing', async () => {
    const { server } = serverWith()
    const { user } = show(cancelCommand())
    const found = await card(CANCEL_WORDS)
    const meeting = within(found).getByRole('region', { name: 'The meeting' })
    expect(meeting).toHaveTextContent('Contour and Northwind')
    expect(meeting).toHaveTextContent('Tue 8 Dec, 10:00 am · Jo Sample at Northwind · Their office')
    expect(within(found).getByText(/This can't be undone\./)).toBeInTheDocument()
    await waitFor(() => {
      expect(within(found).getByRole('button', { name: 'Keep it' })).toHaveFocus()
    })
    await user.keyboard('{Enter}')
    await gone()
    await wait(HOLD_MS + 1000)
    expect(server.wrote('cancel')).toEqual([])
  })

  it('cancels once after the 5 seconds, and Undo or Esc in them cancels nothing', async () => {
    const { server } = serverWith()
    const { user } = show(cancelCommand())
    const found = await card()
    await user.click(await within(found).findByRole('button', { name: 'Cancel the meeting' }))
    const undo = await within(found).findByRole('button', { name: 'Undo' })
    await waitFor(() => {
      expect(undo).toHaveFocus()
    })
    expect(found.querySelector('[data-slot="booking-hold"] [aria-hidden]')).toHaveTextContent(
      /^Cancelling in \d s\. Nothing has been sent yet\.$/,
    )
    await wait(UNDO_GUARD_MS)
    await user.click(undo)
    await wait(HOLD_MS + 1000)
    expect(server.wrote('cancel')).toEqual([])
    await waitFor(() => {
      expect(within(found).getByRole('button', { name: 'Keep it' })).toHaveFocus()
    })

    await user.click(within(found).getByRole('button', { name: 'Cancel the meeting' }))
    await within(found).findByRole('button', { name: 'Undo' })
    await user.keyboard('{Escape}')
    await wait(HOLD_MS + 1000)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(server.wrote('cancel')).toEqual([])

    // A double press: the second one lands on Undo and changes nothing.
    fireEvent.click(within(found).getByRole('button', { name: 'Cancel the meeting' }))
    fireEvent.click(within(found).getByRole('button', { name: 'Undo' }))
    await wait(HOLD_MS)
    expect(await screen.findByText('Meeting cancelled.')).toBeVisible()
    await gone()
    await wait(HOLD_MS)
    const [cancelled, ...more] = server.wrote('cancel')
    expect(more).toEqual([])
    expect(cancelled?.path).toBe(`/api/v1/calendar/bookings/${BOOKING_ID}/cancel`)
    expect(server.bookings().find((one) => one.id === BOOKING_ID)?.status).toBe('cancelled')
  })

  it('a refused cancel says why on the card, and the card stays', async () => {
    const { server } = serverWith()
    server.set({
      cancel: () =>
        refused(409, 'booking_past', "This meeting can't be cancelled", 'It has started.'),
    })
    const { user } = show(cancelCommand())
    const found = await card()
    await user.click(await within(found).findByRole('button', { name: 'Cancel the meeting' }))
    await wait(HOLD_MS)
    expect(
      await within(found).findByText("This meeting can't be cancelled. It has started."),
    ).toBeInTheDocument()
    expect(within(found).getByRole('button', { name: 'Keep it' })).toBeEnabled()
  })
})

// --- Several choices --------------------------------------------------------------------------------

describe('a move or a cancel that named no single meeting', () => {
  it.each([
    ['move_meeting', moveCommand, 'Move it'],
    ['cancel_meeting', cancelCommand, 'Cancel the meeting'],
  ] as const)(
    '%s: asks which one, and sends nothing until one is picked',
    async (_a, make, button) => {
      const { server } = serverWith()
      const { user } = show(
        make(
          { found: null, choices: [NORTHWIND_HIT, SAMPLE_HIT] },
          { read_back: 'Which meeting?', unsure: 'You have 2 meetings booked. Pick one.' },
        ),
      )
      const found = await card('Which meeting?')
      const list = within(found).getByRole('group', {
        name: 'You have 2 meetings booked. Pick one.',
      })
      const picks = within(list).getAllByRole('button')
      expect(picks).toHaveLength(2)
      expect(picks[0]).toHaveTextContent(
        'Tue 8 Dec, 10:00 am · Jo Sample at Northwind · Their office',
      )
      expect(picks[1]).toHaveTextContent(
        'Fri 11 Dec, 9:30 am · Pat Sample at Sample Logistics Pty Ltd · Online',
      )
      // No Send, and nothing sent to Calendar: the card never guesses.
      expect(within(found).queryByRole('button', { name: button })).toBeNull()
      await waitFor(() => {
        expect(picks[0]).toHaveFocus()
      })
      await user.keyboard('{Enter}')
      await wait(HOLD_MS + 1000)
      // The draft and the clash check are reads: each saves and sends nothing.
      expect(
        server.sent.filter((call) => call.method === 'POST' && !/\/(draft|clash)$/.test(call.path)),
      ).toEqual([])

      // The first one had the focus, so Enter picked it: its own card, with its own button.
      expect(await within(found).findByRole('button', { name: button })).toBeInTheDocument()
      expect(within(found).queryByRole('group', { name: /Pick one/ })).toBeNull()
      expect(server.wrote('move')).toEqual([])
      expect(server.wrote('cancel')).toEqual([])
    },
  )

  it('the second one picked is the one that is moved', async () => {
    const { server } = serverWith()
    const { user } = show(moveCommand({ found: null, choices: [NORTHWIND_HIT, SAMPLE_HIT] }))
    const found = await card()
    await user.click(within(found).getByRole('button', { name: /Sample Logistics Pty Ltd/ }))
    await user.click(await ready(found, 'Move it'))
    await wait(HOLD_MS)
    expect(await screen.findByText('Moved. Outlook told the guest.')).toBeVisible()
    expect(server.wrote('move').map((call) => call.path)).toEqual([
      `/api/v1/calendar/bookings/${PAST_BOOKING_ID}/move`,
    ])
  })

  it('with no meeting to pick from, says so with Close and no Send', async () => {
    const { server } = serverWith()
    show(
      cancelCommand(
        { found: null, choices: [] },
        { read_back: 'Cancel a meeting with Northwind.', unsure: 'You have no meetings booked.' },
      ),
    )
    const found = await card('Cancel a meeting with Northwind.')
    expect(within(found).getByText('You have no meetings booked.')).toBeInTheDocument()
    expect(
      within(found)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(['Close'])
    expect(server.sent.filter((call) => call.method === 'POST')).toEqual([])
  })
})

// --- By voice ---------------------------------------------------------------------------------------

describe('by voice, after a spoken command', () => {
  async function micOn(mic: FakeMic) {
    await waitFor(() => {
      expect(mic.tools.at(-1)?.started).toBe(true)
    })
  }

  it('listens for "send it", which books once however often it is said', async () => {
    const { server } = serverWith()
    const { mic } = show(bookCommand(), 'mic')
    const found = await card()
    await ready(found)
    await waitFor(() => {
      expect(found.querySelector('[data-slot=card-listen]')).toHaveTextContent(
        "Listening. Say 'send it', or press Enter.",
      )
    })
    await micOn(mic)
    act(() => {
      mic.say('Looks right. Send it.')
    })
    // The card closes, and the 5 seconds start, as a spoken task or call does.
    await gone()
    expect(await undoButton()).toBeInTheDocument()
    // The card's own mic stops as it closes: a second "send it" has nothing to reach.
    await waitFor(() => {
      expect(mic.live()).toBe(0)
    })
    expect(server.booked()).toEqual([])
    await wait(HOLD_MS)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    await wait(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
  })

  it('"cancel" closes the card and books nothing; a typed command opens no mic', async () => {
    const { server } = serverWith()
    const { mic, unmount } = show(bookCommand(), 'mic')
    const found = await card()
    await ready(found)
    await micOn(mic)
    act(() => {
      mic.say('Cancel.')
    })
    await gone()
    await wait(HOLD_MS + 1000)
    expect(server.booked()).toEqual([])
    unmount()

    const typed = show(bookCommand())
    await ready(await card())
    await wait(1000)
    expect(typed.mic.tools).toHaveLength(0)
  })

  it('on a cancel, "cancel" alone does nothing, "send it" cancels and "keep it" keeps', async () => {
    const { server } = serverWith()
    const { mic } = show(cancelCommand(), 'mic')
    const found = await card()
    await waitFor(() => {
      expect(found.querySelector('[data-slot=card-listen]')).toHaveTextContent(
        "Listening. Say 'send it' to cancel the meeting, or 'keep it'.",
      )
    })
    await micOn(mic)
    act(() => {
      mic.say('Cancel.')
    })
    await wait(1000)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(found).queryByRole('button', { name: 'Undo' })).toBeNull()
    act(() => {
      mic.say('Send it.')
    })
    expect(await within(found).findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    await wait(HOLD_MS)
    expect(await screen.findByText('Meeting cancelled.')).toBeVisible()
    expect(server.wrote('cancel')).toHaveLength(1)
  })

  it('on a cancel, "keep it" closes the card and cancels nothing', async () => {
    const { server } = serverWith()
    const { mic } = show(cancelCommand(), 'mic')
    await card()
    await micOn(mic)
    act(() => {
      mic.say('Keep it.')
    })
    await gone()
    await wait(HOLD_MS + 1000)
    expect(server.wrote('cancel')).toEqual([])
  })
})

describe('in a conversation', () => {
  /** What the voice bar says. */
  const barSays = (): string | null | undefined =>
    document.querySelector('[data-slot="voice-bar"]')?.textContent

  const TALK: Partial<Times> = { pause: 50, longPause: 50, quiet: 600_000, turn: 600_000 }

  /** The voice bar in a long conversation: the first turn's answer opens the card. */
  async function talk(first: AssistantCommand, later: AssistantCommand[] = [], name?: string) {
    setKeepListening(true)
    const { server, asked } = serverWith(undefined, [first, ...later])
    const mic = new FakeMic()
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    renderWithProviders(
      <InFrame>
        <VoiceBar env={mic.env()} makeTool={mic.tool} times={TALK} />
      </InFrame>,
      { queryClient, route: '/assistant' },
    )
    const turn = async (words: string) => {
      act(() => {
        mic.say(words)
      })
      await wait(TALK.pause ?? 0)
    }
    act(() => {
      openVoiceBar()
    })
    await waitFor(() => {
      expect(mic.tools[0]?.started).toBe(true)
    })
    await turn('Meeting with Jo at Northwind Wednesday 10 at their office')
    const found = await card(name ?? first.read_back)
    await waitFor(() => {
      expect(found.querySelector('[data-slot=listening-pill]')).not.toBeNull()
    })
    return { server, asked, mic, turn, found }
  }

  it('"make it 3 pm" changes the time through the command step, then "send it" books once', async () => {
    const { server, asked, mic, turn, found } = await talk(bookCommand(), [
      command({
        action: 'change',
        read_back: 'Make it 3:00 pm.',
        change: { box: 'time', value: '3 pm', day: null, time: '15:00' },
      }),
    ])
    server.set({ draft: (body) => draftFor(body) })
    await ready(found)
    // The conversation's mic is the one mic, and its pill says what to say.
    expect(found.querySelector('[data-slot=listening-pill]')).toHaveTextContent(
      "Say 'send it' or press Enter",
    )
    expect(found.querySelector('[data-slot=card-listen]')).toBeNull()
    expect(mic.tools).toHaveLength(1)

    await turn('Make it 3 pm')
    await waitFor(() => {
      expect(asked).toHaveLength(2)
    })
    // The card's action and its boxes went with the turn.
    expect(asked[1]?.body).toMatchObject({
      text: 'Make it 3 pm',
      card: {
        action: 'book_meeting',
        boxes: ['day', 'time', 'length', 'place', 'platform', 'about'],
      },
    })
    // The new time, on the day the card had: the server reads them in the person's own zone.
    await waitFor(() => {
      expect(server.drafts().at(-1)).toMatchObject({ day: '2026-12-09', time: '15:00' })
    })
    expect(server.drafts().at(-1)).not.toHaveProperty('starts_at')
    await ready(found)

    // "Send it" is read by the card with no AI, and said twice it still books once.
    await turn('Send it')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: BOOK_WORDS })).toBeNull()
    })
    expect(await undoButton()).toBeInTheDocument()
    expect(barSays()).toContain('It goes in 5 seconds. Say cancel to stop it.')
    await turn('Send it')
    expect(asked).toHaveLength(2)
    expect(server.booked()).toEqual([])
    await wait(HOLD_MS)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    // The voice hears how it ended, from the store.
    await waitFor(() => {
      expect(barSays()).toContain(
        'Meeting booked. Wed 9 Dec, 3:00 pm. The invite went to Jo Sample.',
      )
    })
    await wait(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({ source: 'assistant' })
  })

  it('goes on after "send it": another command is read while the booking is on its way', async () => {
    const { server, asked, turn, found } = await talk(bookCommand(), [
      cancelCommand({}, { read_back: CANCEL_WORDS }),
    ])
    await ready(found)
    await turn('Send it')
    await undoButton()
    await turn('Cancel my meeting with Northwind on Tuesday')
    // It isn't "cancel": the booking goes on, and the new card opens.
    expect(await card(CANCEL_WORDS)).toBeInTheDocument()
    expect(asked).toHaveLength(2)
    await wait(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    expect(server.wrote('cancel')).toEqual([])
  })

  it('"cancel" once it has gone says that it is too late', async () => {
    const { server, turn, found } = await talk(bookCommand())
    server.set({ book: () => new Promise(() => undefined) })
    await ready(found)
    await turn('Send it')
    await undoButton()
    await wait(HOLD_MS)
    await turn('Cancel')
    await waitFor(() => {
      expect(barSays()).toContain("It's too late to stop it: it has been sent.")
    })
    expect(server.booked()).toHaveLength(1)
  })

  it('a day, a length and a place said change the card too', async () => {
    const { server, turn, found } = await talk(bookCommand(), [
      command({
        action: 'change',
        change: { box: 'day', value: 'Thursday', day: '2026-12-10', time: null },
      }),
      command({ action: 'change', change: { box: 'length', value: 'half an hour', day: null } }),
      command({ action: 'change', change: { box: 'place', value: 'online', day: null } }),
    ])
    await ready(found)
    await turn('Make it Thursday')
    await waitFor(() => {
      expect(server.drafts().at(-1)).toMatchObject({ day: '2026-12-10', time: '10:00' })
    })
    await ready(found)
    await turn('Make it half an hour')
    await waitFor(() => {
      expect(server.drafts().at(-1)).toMatchObject({ minutes: 30 })
    })
    await ready(found)
    await turn('Make it online')
    await waitFor(() => {
      expect(server.drafts().at(-1)).toMatchObject({ place_kind: 'online', minutes: 30 })
    })
    expect(server.booked()).toEqual([])
  })

  it("a platform and what it's about said change the card too", async () => {
    const { server, turn, found } = await talk(bookCommand({ about: 'The budget' }), [
      command({ action: 'change', change: { box: 'platform', value: 'Google Meet', day: null } }),
      // A day in the words is part of what it's about, and never the meeting's.
      command({
        action: 'change',
        change: { box: 'about', value: 'the lease on Thursday', day: '2026-12-10', time: null },
      }),
      command({ action: 'change', change: { box: 'platform', value: 'Webex', day: null } }),
    ])
    server.set({ draft: (body) => draftFor(body) })
    await ready(found)
    await turn('Make it Google Meet')
    await waitFor(() => {
      expect(server.drafts().at(-1)).toMatchObject({ place_kind: 'online', online_with: 'meet' })
    })
    expect(within(found).getByRole('textbox', { name: 'Google Meet link' })).toBeInTheDocument()

    await turn("It's about the lease on Thursday")
    await waitFor(() => {
      expect(server.drafts().at(-1)).toMatchObject({ about: 'the lease on Thursday' })
    })
    expect(within(found).getByLabelText('Day')).toHaveValue('2026-12-09')

    // None of the three: the card says so, and stays on the one it has.
    const before = server.drafts().length
    await turn('Make it Webex')
    await waitFor(() => {
      expect(found.querySelector('[data-slot=listening-pill]')).toHaveTextContent(
        "The card couldn't make that change.",
      )
    })
    expect(server.drafts()).toHaveLength(before)
    expect(server.booked()).toEqual([])
  })

  it('"cancel" in the 5 seconds undoes: Calendar’s card is back, and nothing is booked', async () => {
    const { server, asked, turn, found } = await talk(bookCommand())
    await ready(found)
    await turn('Send it')
    expect(await undoButton()).toBeInTheDocument()
    await turn('Cancel')
    // As Undo on the message does: the card of Calendar, which has no ear of its own.
    const back = await cameBack()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    })
    await waitFor(() => {
      expect(within(back).getByLabelText('Time')).toHaveValue('10:00')
    })
    expect(barSays()).toContain('Nothing was booked.')
    // Said with no AI, and a second one changes nothing.
    await turn('Cancel')
    expect(asked).toHaveLength(1)
    await wait(HOLD_MS + 1000)
    expect(server.booked()).toEqual([])
  })

  it('"cancel" before "send it" closes the card, and nothing is booked', async () => {
    const { server, turn, found } = await talk(bookCommand())
    await ready(found)
    await turn('Cancel')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: BOOK_WORDS })).toBeNull()
    })
    await wait(HOLD_MS + 1000)
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(server.booked()).toEqual([])
  })

  it('"the second one" picks among the choices with no AI, and nothing is sent by the pick', async () => {
    const { server, asked, turn, found } = await talk(
      moveCommand(
        { found: null, choices: [NORTHWIND_HIT, SAMPLE_HIT] },
        { read_back: 'Move a meeting to Thu 10 Dec at 2:00 pm.' },
      ),
    )
    // "Send it" before a pick sends nothing: the card asks again.
    await turn('Send it')
    expect(within(found).getAllByRole('button', { name: /^Contour and/ })).toHaveLength(2)
    await turn('The second one')
    await ready(found, 'Move it')
    expect(asked).toHaveLength(1)
    expect(server.drafts().at(-1)).toMatchObject({ booking_id: PAST_BOOKING_ID })
    expect(server.wrote('move')).toEqual([])
  })

  it('on a cancel, "cancel" asks which is meant, and "send it" cancels after the 5 seconds', async () => {
    const { server, asked, turn, found } = await talk(cancelCommand())
    await turn('Cancel')
    await wait(500)
    expect(screen.getByRole('dialog', { name: CANCEL_WORDS })).toBeInTheDocument()
    expect(within(found).queryByRole('button', { name: 'Undo' })).toBeNull()
    await turn('Send it')
    expect(await within(found).findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(server.wrote('cancel')).toEqual([])
    await wait(HOLD_MS)
    expect(await screen.findByText('Meeting cancelled.')).toBeVisible()
    expect(server.wrote('cancel')).toHaveLength(1)
    expect(asked).toHaveLength(1)
  })
})

// --- The hand-over, and the words read with no AI ---------------------------------------------------

describe('the hand-over', () => {
  it.each([
    ['book_meeting', bookCommand()],
    ['move_meeting', moveCommand()],
    ['cancel_meeting', cancelCommand()],
    ['book_meeting, not connected', bookCommand({ state: 'not_connected' })],
  ] as const)('%s opens the card, and sends nothing itself', (_name, made) => {
    const { server } = serverWith()
    const go = vi.fn()
    const after = handOver(
      { kind: 'command', command: made, words: 'a meeting', source: 'typed' },
      { go, tell: vi.fn() },
    )
    expect(after).toEqual({ kind: 'close' })
    expect(openedCard()).toMatchObject({ kind: 'command', command: made })
    expect(go).not.toHaveBeenCalled()
    expect(server.sent).toEqual([])
  })
})

describe('a length, a place and a platform as said', () => {
  it.each([
    ['30', 30],
    ['45 minutes', 45],
    ['half an hour', 30],
    ['an hour', 60],
    ['an hour and a half', 90],
    ['1.5 hours', 90],
    ['2 hours', 120],
    ['two hours', 120],
    ['5 minutes', null],
    ['all day', null],
  ])('%s', (said, minutes) => {
    expect(minutesSaid(said)).toBe(minutes)
  })

  it.each([
    ['online', { placeKind: 'online', place: null }],
    ['a video call', { placeKind: 'online', place: null }],
    ['on Teams', { placeKind: 'online', place: null, onlineWith: 'teams' }],
    ['Zoom', { placeKind: 'online', place: null, onlineWith: 'zoom' }],
    ['Google Meet', { placeKind: 'online', place: null, onlineWith: 'meet' }],
    ['our office', { placeKind: 'our_office', place: null }],
    ['their office', { placeKind: 'their_office', place: null }],
    ['the cafe on Sample Street', { placeKind: 'other', place: 'the cafe on Sample Street' }],
    ['meet them at the site', { placeKind: 'other', place: 'meet them at the site' }],
    ['', null],
  ])('%s', (said, place) => {
    expect(placeSaid(said)).toEqual(place)
  })

  it.each([
    ['Microsoft Teams', 'teams'],
    ['on Zoom', 'zoom'],
    ['Google Meet', 'meet'],
    ['Meet', 'meet'],
    ['Google Meet, not Teams', 'meet'],
    ['not Teams, Zoom', 'zoom'],
    ['Zoom instead of Google Meet', 'zoom'],
    ['not on Zoom', null],
    ['Webex', null],
    ['', null],
  ])('%s', (said, platform) => {
    expect(platformSaid(said)).toBe(platform)
  })
})
