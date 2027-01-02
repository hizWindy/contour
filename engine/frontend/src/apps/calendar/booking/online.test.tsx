/**
 * Where an online meeting is held, and what a meeting is about, on the booking card (PLAN-V41 T2-8,
 * choices 20 to 24): the three platforms and their links, a note that only our team reads unless it
 * is added to the invite, and a move from any place to any other. With the real card, Calendar's
 * part of the frame and the fake backend, which reads a platform and a link as the server does.
 *
 * The clock moves only when a test says so: it is Tuesday 8 December 2026, 10:15 am in Melbourne.
 * Made-up names only: Northwind and Jo Sample.
 */
import { createEvent, fireEvent, screen, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Booking, BookingDraftIn } from '@/api/hooks/bookings'
import { HOLD_MS } from '@/lib/hold'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { connectionOut, NOW } from '../fixtures'
import { bookingServer, forgetBookings, type BookingServer } from './fake-server'
import {
  BOOKING_ID,
  BOOKING_WORDS,
  draftFor,
  MEET_LINK,
  NORTHWIND_BOOKING,
  ON_TEAMS,
  ON_ZOOM,
  TEAMS_LINK,
  THU_2,
  THU_3,
  WED_10,
  ZOOM_LINK,
} from './fixtures'
import { InFrame, Opener } from './in-frame'
import { pass } from './pass'
import type { BookingStart } from './start'

const NEW: BookingStart = {
  source: 'calendar',
  companyId: '9001',
  companyName: 'Northwind',
  startsAt: WED_10,
}
const A_MOVE: BookingStart = { source: 'calendar', bookingId: BOOKING_ID }
/** The card asks the server this long after the last key. */
const CHECKED_MS = 500

let server: BookingServer

/** The meeting that moves, as the server has it. */
let meeting: Booking

/** Answers as the server does: about the meeting itself, for a move. */
function answers(body: BookingDraftIn, teamsOk = true) {
  if (!body.booking_id) return draftFor(body, { teams_ok: teamsOk })
  const timed = body.starts_at ?? body.day ?? body.time
  return draftFor(
    timed ? body : { ...body, starts_at: meeting.starts_at },
    { teams_ok: teamsOk, company: meeting.company, title: meeting.title },
    meeting,
  )
}

function meetingIs(changes: Partial<Booking>): void {
  meeting = { ...NORTHWIND_BOOKING, starts_at: THU_2, ends_at: THU_3, ...changes }
  server = bookingServer({ draft: (body) => answers(body), bookings: [meeting] })
}

/** The card, with its first check, from a button on a page. */
async function openCard(start: BookingStart = NEW) {
  const { user } = renderWithProviders(
    <InFrame>
      <Opener name="Open the card" start={start} />
    </InFrame>,
  )
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Open the card' }))
  await pass(CHECKED_MS)
  return { user, card: within(screen.getByRole('dialog')) }
}

type Card = Awaited<ReturnType<typeof openCard>>['card']

const pick = (card: Card, name: string): HTMLElement => card.getByRole('radio', { name })
const bookIt = (card: Card): HTMLElement => card.getByRole('button', { name: 'Book it' })
const moveIt = (card: Card): HTMLElement => card.getByRole('button', { name: 'Move it' })
const invite = (): string =>
  document.querySelector('[data-slot="booking-invite"]')?.textContent ?? ''

/** The quiet lines and what is missing, under Where. */
function underWhere(): string[] {
  const notes = document.querySelector('[data-slot="booking-where-notes"]')
  return [...(notes?.querySelectorAll('li, [data-slot="booking-note"]') ?? [])].map(
    (line) => line.textContent,
  )
}

/** What each platform's card says: its name and its line. */
function platforms(card: Card): string[] {
  const group = card.getByRole('radiogroup', { name: 'Platform' })
  return within(group)
    .getAllByRole('radio')
    .map((one) => {
      const name = document.getElementById(one.getAttribute('aria-labelledby') ?? '')?.textContent
      const line = document.getElementById(one.getAttribute('aria-describedby') ?? '')?.textContent
      const picked = one.getAttribute('aria-checked') === 'true' ? ' (picked)' : ''
      return `${name ?? ''}: ${line ?? ''}${picked}`
    })
}

async function type(box: HTMLElement, value: string): Promise<void> {
  fireEvent.change(box, { target: { value } })
  await pass(CHECKED_MS)
}

beforeEach(() => {
  startManualClock()
  vi.setSystemTime(new Date(NOW))
  asLaptop()
  forgetBookings()
  meetingIs({})
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

describe('an online meeting', () => {
  it('shows the three platforms at once, on Microsoft Teams, which makes its own link', async () => {
    const { user, card } = await openCard()
    // No platform to pick for an office.
    expect(card.queryByRole('radiogroup', { name: 'Platform' })).toBeNull()
    await user.click(pick(card, 'Online'))
    expect(platforms(card)).toEqual([
      'Microsoft Teams: Makes its own link (picked)',
      'Zoom: Paste the link',
      'Google Meet: Paste the link',
    ])
    // Each has its own mark, for the eye only.
    const marks = [...document.querySelectorAll('[data-slot="platform-mark"]')]
    expect(marks.map((mark) => mark.getAttribute('data-platform'))).toEqual([
      'teams',
      'zoom',
      'meet',
    ])
    expect(marks.every((mark) => mark.getAttribute('aria-hidden') === 'true')).toBe(true)
    // Nothing to paste, and nothing to read about it.
    expect(card.queryByLabelText(/link$/)).toBeNull()
    await pass(CHECKED_MS)
    expect(underWhere()).toEqual([])
    expect(server.drafts().at(-1)).toMatchObject({ place_kind: 'online' })
    expect(invite()).toContain('Online, on Microsoft Teams')

    await user.click(bookIt(card))
    await pass(HOLD_MS)
    const [sent] = server.booked()
    expect(sent).toMatchObject({ place_kind: 'online', place: null, online_with: 'teams' })
    // Outlook makes it, so no link is ever sent for Microsoft Teams, and nothing typed is no note.
    expect(Object.keys(sent ?? {})).not.toEqual(expect.arrayContaining(['join_url']))
    expect(Object.keys(sent ?? {})).not.toEqual(expect.arrayContaining(['about']))
  })

  it('says before you book that your account makes no Teams link, and still books', async () => {
    server.set({
      draft: (body) => answers(body, false),
      connection: connectionOut({ teams_ok: false }),
    })
    const { user, card } = await openCard()
    await user.click(pick(card, 'Online'))
    // At once: the connection knew it before the check.
    expect(underWhere()).toEqual([BOOKING_WORDS.noTeams])
    expect(platforms(card)[0]).toBe('Microsoft Teams: Makes no link (picked)')
    await pass(CHECKED_MS)
    // Said once, when the server says it too.
    expect(underWhere()).toEqual([BOOKING_WORDS.noTeams])
    expect(bookIt(card)).toBeEnabled()
    // Another platform isn't about that account.
    await user.click(pick(card, 'Zoom'))
    expect(underWhere()).not.toContain(BOOKING_WORDS.noTeams)
    await user.click(pick(card, 'Microsoft Teams'))
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()[0]).toMatchObject({ place_kind: 'online', online_with: 'teams' })
  })

  it('an arrow picks a platform, as it does in Where, and that one is booked', async () => {
    const { user, card } = await openCard()
    pick(card, 'Their office').focus()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(pick(card, 'Online')).toBeChecked()
    await user.tab()
    expect(pick(card, 'Microsoft Teams')).toHaveFocus()
    await user.keyboard('{End}')
    expect(pick(card, 'Google Meet')).toHaveFocus()
    expect(pick(card, 'Google Meet')).toBeChecked()
    await type(card.getByLabelText('Google Meet link'), MEET_LINK)
    await pass(CHECKED_MS)
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()).toMatchObject([{ online_with: 'meet', join_url: MEET_LINK }])
  })

  it('takes the link of a Zoom meeting, and sends it as it was pasted', async () => {
    const { user, card } = await openCard()
    const intoView = vi.spyOn(Element.prototype, 'scrollIntoView')
    await user.click(pick(card, 'Online'))
    // On a phone the platforms are under the fold, and then the box for the link.
    expect(intoView.mock.contexts.at(-1)).toContainElement(
      card.getByRole('radiogroup', { name: 'Platform' }),
    )
    await user.click(pick(card, 'Zoom'))
    expect(intoView.mock.contexts.at(-1)).toHaveAttribute('data-slot', 'booking-where-notes')
    // The card knows by itself that the link is missing: "Book it" is off before any check.
    expect(bookIt(card)).toBeDisabled()
    await pass(CHECKED_MS)
    expect(underWhere()).toEqual([BOOKING_WORDS.zoomMissing])

    await type(card.getByLabelText('Zoom link'), ` ${ZOOM_LINK} `)
    expect(underWhere()).toEqual([])
    expect(bookIt(card)).toBeEnabled()
    expect(invite()).toContain(`Online, on Zoom: ${ZOOM_LINK}`)
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()[0]).toMatchObject({
      place_kind: 'online',
      online_with: 'zoom',
      join_url: ZOOM_LINK,
    })
  })

  it('a link that can’t be read keeps "Book it" off, says so by the box, and is fixed there', async () => {
    const { user, card } = await openCard()
    await user.click(pick(card, 'Online'))
    await user.click(pick(card, 'Zoom'))
    const box = card.getByLabelText('Zoom link')
    await type(box, 'contour.zoom.us/j/1')
    expect(underWhere()).toEqual([BOOKING_WORDS.zoomUnreadable])
    expect(box).toHaveAttribute('aria-invalid', 'true')
    expect(box).toHaveAccessibleDescription(BOOKING_WORDS.zoomUnreadable)
    expect(bookIt(card)).toBeDisabled()
    // A change turns it on again at once: nothing waits for the check.
    fireEvent.change(box, { target: { value: ZOOM_LINK } })
    expect(bookIt(card)).toBeEnabled()
    await pass(CHECKED_MS)
    expect(box).not.toHaveAttribute('aria-invalid')
    expect(underWhere()).toEqual([])
  })

  it('a link that isn’t on the platform’s own site gets a quiet line, and can be booked', async () => {
    const { user, card } = await openCard()
    await user.click(pick(card, 'Online'))
    await user.click(pick(card, 'Zoom'))
    await type(card.getByLabelText('Zoom link'), 'https://video.example.test/j/1')
    expect(underWhere()).toEqual([BOOKING_WORDS.zoomNotItsOwn])
    expect(card.getByLabelText('Zoom link')).not.toHaveAttribute('aria-invalid')
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()[0]).toMatchObject({ join_url: 'https://video.example.test/j/1' })
  })

  it('takes only the link out of a whole invitation that was pasted', async () => {
    const { user, card } = await openCard()
    await user.click(pick(card, 'Online'))
    await user.click(pick(card, 'Zoom'))
    const box = card.getByLabelText('Zoom link')
    const whole = `Jo Sample is inviting you to a Zoom meeting.\n\nJoin Zoom Meeting\n${ZOOM_LINK}\n\nMeeting ID: 812 3456 7890`
    const paste = createEvent.paste(box, { clipboardData: { getData: () => whole } })
    fireEvent(box, paste)
    expect(paste.defaultPrevented).toBe(true)
    expect(box).toHaveValue(ZOOM_LINK)
    // A link by itself is the box's own paste.
    const alone = createEvent.paste(box, { clipboardData: { getData: () => ZOOM_LINK } })
    fireEvent(box, alone)
    expect(alone.defaultPrevented).toBe(false)
  })

  it('keeps the link typed for each platform while you look at another', async () => {
    const { user, card } = await openCard()
    await user.click(pick(card, 'Online'))
    await user.click(pick(card, 'Zoom'))
    await type(card.getByLabelText('Zoom link'), ZOOM_LINK)
    await user.click(pick(card, 'Google Meet'))
    expect(card.getByLabelText('Google Meet link')).toHaveValue('')
    await type(card.getByLabelText('Google Meet link'), MEET_LINK)
    expect(server.drafts().at(-1)).toMatchObject({ online_with: 'meet', join_url: MEET_LINK })
    // A look at the office and back, too.
    await user.click(pick(card, 'Our office'))
    await pass(CHECKED_MS)
    expect(server.drafts().at(-1)).not.toHaveProperty('online_with')
    expect(server.drafts().at(-1)).not.toHaveProperty('join_url')
    await user.click(pick(card, 'Online'))
    expect(card.getByLabelText('Google Meet link')).toHaveValue(MEET_LINK)
    await user.click(pick(card, 'Zoom'))
    expect(card.getByLabelText('Zoom link')).toHaveValue(ZOOM_LINK)
  })

  it('said to be on something else, it is on none of the three, and the words can be changed', async () => {
    const { user, card } = await openCard({ ...NEW, placeKind: 'online', place: 'Webex' })
    expect(pick(card, 'Online')).toBeChecked()
    expect(platforms(card).some((one) => one.endsWith('(picked)'))).toBe(false)
    const box = card.getByLabelText('Place or link')
    expect(box).toHaveValue('Webex')
    await type(box, 'https://meet.example.test/northwind')
    expect(server.drafts().at(-1)).toMatchObject({
      place_kind: 'online',
      place: 'https://meet.example.test/northwind',
    })
    // Emptied, it is on Microsoft Teams, as the server takes it. The box stays while you type.
    await type(box, '')
    expect(pick(card, 'Microsoft Teams')).toBeChecked()
    expect(card.getByLabelText('Place or link')).toHaveValue('')
    await type(box, 'Webex')
    expect(pick(card, 'Microsoft Teams')).not.toBeChecked()
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()[0]).toMatchObject({ place_kind: 'online', place: 'Webex' })
    // So Outlook is never asked for a Teams link.
    expect(server.booked()[0]).not.toHaveProperty('online_with')
  })

  it('a platform that is picked then takes the place of those words', async () => {
    const { user, card } = await openCard({ ...NEW, placeKind: 'online', place: 'Webex' })
    await user.click(pick(card, 'Google Meet'))
    expect(card.queryByLabelText('Place or link')).toBeNull()
    await type(card.getByLabelText('Google Meet link'), MEET_LINK)
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()[0]).toMatchObject({
      place_kind: 'online',
      place: null,
      online_with: 'meet',
      join_url: MEET_LINK,
    })
  })

  it('"Other" takes the link of any other video call', async () => {
    const { user, card } = await openCard()
    await user.click(pick(card, 'Other'))
    expect(card.queryByRole('radiogroup', { name: 'Platform' })).toBeNull()
    await type(card.getByLabelText('Place or link'), 'https://meet.example.test/northwind')
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()[0]).toMatchObject({
      place_kind: 'other',
      place: 'https://meet.example.test/northwind',
    })
    expect(server.booked()[0]).not.toHaveProperty('online_with')
  })
})

describe("What it's about", () => {
  const NOTE = 'Show the two test fits. Ask about the lease.'
  const aboutBox = (card: Card): HTMLElement => card.getByLabelText("What it's about (optional)")
  const share = (card: Card): HTMLElement =>
    card.getByRole('switch', { name: 'Add it to the invite' })

  it('is for your team only, unless the switch is turned on', async () => {
    const { user, card } = await openCard()
    expect(share(card)).not.toBeChecked()
    expect(aboutBox(card)).toHaveAttribute('maxlength', '1000')
    expect(aboutBox(card)).toHaveAccessibleDescription('Only your team sees this.')
    await type(aboutBox(card), NOTE)
    // The invite is as it was: the client never sees it.
    expect(invite()).not.toContain('test fits')
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()[0]).toMatchObject({ about: NOTE, about_in_invite: false })
  })

  it('with the switch on, shows the invite as the client will see it, and says who reads it', async () => {
    const { user, card } = await openCard()
    await type(aboutBox(card), NOTE)
    await user.click(share(card))
    expect(aboutBox(card)).toHaveAccessibleDescription('The guest sees this in the invite.')
    await pass(CHECKED_MS)
    expect(invite()).toContain(`What it's about: ${NOTE}`)
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(server.booked()[0]).toMatchObject({ about: NOTE, about_in_invite: true })
  })

  it('leaves out an email address, and says so', async () => {
    const { user, card } = await openCard()
    await type(aboutBox(card), 'Ask for jo.sample@northwind.example at the desk.')
    expect(card.getByText(BOOKING_WORDS.contactLeftOut)).toBeVisible()
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    expect(JSON.stringify(server.booked())).not.toContain('@')
  })

  it('a card always opens with the switch off', async () => {
    const { user, card } = await openCard()
    await type(aboutBox(card), NOTE)
    await user.click(share(card))
    await user.click(bookIt(card))
    await pass(HOLD_MS)
    await user.click(screen.getByRole('button', { name: 'Open the card' }))
    await pass(CHECKED_MS)
    const next = within(screen.getByRole('dialog'))
    expect(share(next)).not.toBeChecked()
    expect(aboutBox(next)).toHaveValue('')
  })

  it('Undo brings back the platform, its link, the note and the switch', async () => {
    const { user, card } = await openCard()
    await user.click(pick(card, 'Online'))
    await user.click(pick(card, 'Zoom'))
    await type(card.getByLabelText('Zoom link'), ZOOM_LINK)
    await type(aboutBox(card), NOTE)
    await user.click(share(card))
    await user.click(bookIt(card))
    await pass(1000)
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await pass(CHECKED_MS)
    const back = within(screen.getByRole('dialog'))
    expect(pick(back, 'Online')).toBeChecked()
    expect(pick(back, 'Zoom')).toBeChecked()
    expect(back.getByLabelText('Zoom link')).toHaveValue(ZOOM_LINK)
    expect(aboutBox(back)).toHaveValue(NOTE)
    expect(share(back)).toBeChecked()
    await user.click(bookIt(back))
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({
      online_with: 'zoom',
      join_url: ZOOM_LINK,
      about: NOTE,
      about_in_invite: true,
    })
  })
})

describe('a meeting that moves', () => {
  it('a new time alone sends no place, and the title and the invite stay as they are', async () => {
    meetingIs(ON_ZOOM)
    const { user, card } = await openCard(A_MOVE)
    // It is where it was, with its own link, and there is nothing to read about it.
    expect(platforms(card)).toEqual([
      'Microsoft Teams: Makes its own link',
      'Zoom: Keeps its link (picked)',
      'Google Meet: Paste the link',
    ])
    expect(card.getByLabelText('Zoom link')).toHaveValue(ZOOM_LINK)
    expect(underWhere()).toEqual([])
    // A move never sends the invite again, so it has no note for it and no text to read.
    expect(card.queryByLabelText(/^What it's about/)).toBeNull()
    expect(invite()).toBe('')
    await type(card.getByLabelText('Time'), '15:00')
    await user.click(moveIt(card))
    await pass(HOLD_MS)
    const [moved] = server.wrote('move')
    expect(Object.keys(moved?.body ?? {}).sort()).toEqual(['change_key', 'ends_at', 'starts_at'])
  })

  it('from their office to online asks Outlook for a Teams link', async () => {
    const { user, card } = await openCard(A_MOVE)
    await user.click(pick(card, 'Online'))
    expect(platforms(card)[0]).toBe('Microsoft Teams: Makes its own link (picked)')
    await pass(CHECKED_MS)
    await user.click(moveIt(card))
    await pass(HOLD_MS)
    expect(server.wrote('move')[0]?.body).toMatchObject({
      starts_at: THU_2,
      place_kind: 'online',
      online_with: 'teams',
    })
    expect(server.bookings()[0]).toMatchObject({ place_kind: 'online', join_url: TEAMS_LINK })
  })

  it('from Microsoft Teams to their office says that the link stays in Outlook', async () => {
    meetingIs(ON_TEAMS)
    const { user, card } = await openCard(A_MOVE)
    await user.click(pick(card, 'Their office'))
    await pass(CHECKED_MS)
    expect(underWhere()).toEqual([BOOKING_WORDS.teamsKept])
    await user.click(moveIt(card))
    await pass(HOLD_MS)
    const body = server.wrote('move')[0]?.body
    expect(body).toMatchObject({ place_kind: 'their_office', place: 'Level 3, 1 Sample Street' })
    expect(body).not.toHaveProperty('online_with')
  })

  it('from Zoom to Google Meet sends the new link, and says what the old invite still has', async () => {
    meetingIs(ON_ZOOM)
    const { user, card } = await openCard(A_MOVE)
    await user.click(pick(card, 'Google Meet'))
    // The other platform's link isn't this one's.
    expect(card.getByLabelText('Google Meet link')).toHaveValue('')
    expect(moveIt(card)).toBeDisabled()
    await type(card.getByLabelText('Google Meet link'), MEET_LINK)
    expect(underWhere()).toEqual([BOOKING_WORDS.zoomKept])
    await user.click(moveIt(card))
    await pass(HOLD_MS)
    expect(server.wrote('move')[0]?.body).toMatchObject({
      place_kind: 'online',
      online_with: 'meet',
      join_url: MEET_LINK,
    })
  })

  it('an emptied link box keeps the link that the meeting has', async () => {
    meetingIs(ON_ZOOM)
    const { card } = await openCard(A_MOVE)
    await type(card.getByLabelText('Zoom link'), '')
    expect(underWhere()).toEqual(['Left empty, it keeps the link it has.'])
    expect(moveIt(card)).toBeEnabled()
  })

  it('back online, an office meeting is on the platform it had, with its link', async () => {
    meetingIs({ ...ON_ZOOM, place_kind: 'our_office' })
    const { user, card } = await openCard(A_MOVE)
    await user.click(pick(card, 'Online'))
    expect(pick(card, 'Zoom')).toBeChecked()
    expect(card.getByLabelText('Zoom link')).toHaveValue(ZOOM_LINK)
    await pass(CHECKED_MS)
    expect(moveIt(card)).toBeEnabled()
    await user.click(moveIt(card))
    await pass(HOLD_MS)
    expect(server.wrote('move')[0]?.body).toMatchObject({
      online_with: 'zoom',
      join_url: ZOOM_LINK,
    })
  })

  it('a move online at the same time that is cut off isn’t taken for done, and Try again ends it', async () => {
    // Outlook never confirmed it: the server answers with the meeting where it was, half-done.
    server.set({ move: { ...meeting, needs_finish: true, error: BOOKING_WORDS.timedOut } })
    const { user, card } = await openCard(A_MOVE)
    await user.click(pick(card, 'Online'))
    await pass(CHECKED_MS)
    await user.click(moveIt(card))
    await pass(HOLD_MS)
    await pass(50)
    expect(screen.getByText('Not confirmed yet.')).toBeVisible()
    expect(screen.queryByText(/^Moved/)).toBeNull()

    server.set({ move: undefined })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await pass(50)
    expect(screen.getByText('Moved. Outlook told the guest.')).toBeVisible()
    // The same move, under the same key: the server never makes a second change of it.
    const [first, second, ...more] = server.wrote('move').map((call) => call.body)
    expect(more).toEqual([])
    expect(first).toMatchObject({ starts_at: THU_2, place_kind: 'online', online_with: 'teams' })
    expect(second).toEqual(first)
  })
})
