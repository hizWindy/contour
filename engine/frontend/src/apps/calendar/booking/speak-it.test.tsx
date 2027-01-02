/**
 * "Speak it" on the booking form (PLAN-V41 T2-9, choice 25), with the real card, Calendar's part of
 * the frame and a stand-in for the Assistant's command step: each spoken line fills its boxes and no
 * other, what was typed stays, a question ("Which Jo?") is answered with one press, no words are
 * lost when they can't be read, and nothing that is said ever books.
 *
 * It is Tuesday 8 December 2026, 10:15 am in Melbourne. Made-up names only (`fixtures-speak.ts`).
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantCommand, AssistantCommandIn, CallNoteOptions } from '@/api/types'
import { API, CLOCK, options } from '@/apps/assistant/card/fixtures'
import { FakeMic } from '@/apps/companies/call-notes/mic/fake-mic'
import { HOLD_MS } from '@/lib/hold'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { connectionOut, NOW } from '../fixtures'
import { refused, type CalendarServerOptions } from '../fake-server'
import { bookingServer, forgetBookings, type BookingServer } from './fake-server'
import { BOOKING_ID, BOOKING_WORDS, COMPANY, JO, NORTHWIND_BOOKING } from './fixtures'
import {
  atCompany,
  BY_HAND,
  JO_NORTH,
  LOGISTICS,
  ONLY_FILLS,
  SPOKEN,
  spoken,
  spokenDraft,
  whichPerson,
} from './fixtures-speak'
import { InFrame, Opener } from './in-frame'
import { pass } from './pass'
import { draftBody, type BookingFields, type BookingStart } from './start'
import { lengthWords } from './words'

const NAMES = '/api/v1/companies/assistant/names'
/** The card asks the server this long after the last change. */
const CHECKED_MS = 500

/** The form, filled in by hand. */
const FILLED: BookingStart = { source: 'calendar', typed: BY_HAND }
const NEW: BookingStart = {
  source: 'calendar',
  companyId: COMPANY.id,
  companyName: COMPANY.name,
  contactId: JO.id,
  day: '2026-12-10',
  time: '14:00',
}

type Answer = AssistantCommand | Response | Promise<AssistantCommand | Response>

let server: BookingServer
/** What the command step was asked, in order. */
let asked: AssistantCommandIn[]
/** What it answers next. */
let answer: (body: AssistantCommandIn) => Answer

function serve(change: Partial<CalendarServerOptions> = {}, notes: Partial<CallNoteOptions> = {}) {
  asked = []
  server = bookingServer({
    features: ['calendar.book', 'companies.meetings'],
    bookings: [NORTHWIND_BOOKING],
    draft: (body) => spokenDraft(body),
    routes: async (call) => {
      if (call.path === API.options) return Response.json(options(notes))
      if (call.path === NAMES) return Response.json({ names: [], places: [] })
      if (call.path !== API.command) return undefined
      const body = call.body as AssistantCommandIn
      asked.push(body)
      const made = await answer(body)
      return made instanceof Response ? made : Response.json(made)
    },
    ...change,
  })
}

async function openForm(start: BookingStart = NEW) {
  const { user } = renderWithProviders(
    <InFrame>
      <Opener name="Open the form" start={start} />
    </InFrame>,
  )
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Open the form' }))
  await pass(CHECKED_MS)
  return { user, form: within(screen.getByRole('dialog')) }
}

type Form = Awaited<ReturnType<typeof openForm>>

const speakButton = ({ form }: Form): HTMLElement => form.getByRole('button', { name: 'Speak it' })
const bookIt = ({ form }: Form): HTMLElement => form.getByRole('button', { name: 'Book it' })
const box = ({ form }: Form): HTMLElement | null =>
  form.queryByRole('textbox', { name: "Who, when, where and what it's about" })
const line = (): string => document.querySelector('[data-slot="speak-line"]')?.textContent ?? ''
/** The card itself: Enter books from there. */
const card = (): Element | null => document.querySelector('[data-slot="booking-flow"]')

/** Says it on a phone: the small box, the words, and Enter. A keyboard's mic adds them at once. */
async function say(opened: Form, words: string): Promise<void> {
  if (box(opened) === null) await opened.user.click(speakButton(opened))
  await opened.user.clear(box(opened) as HTMLElement)
  await opened.user.paste(words)
  await opened.user.keyboard('{Enter}')
  await pass(CHECKED_MS)
}

/** What each box of the form holds, as a person reads it. */
function boxes({ form }: Form) {
  const picked = (group: string): string | null => {
    const radios = form.queryByRole('radiogroup', { name: group })
    return radios?.querySelector('[aria-checked="true"]')?.textContent ?? null
  }
  const value = (name: string | RegExp): string =>
    form.getByLabelText<HTMLInputElement | HTMLTextAreaElement>(name).value
  return {
    day: value('Day'),
    time: value('Time'),
    length: form.getByRole('combobox', { name: 'Length' }).textContent,
    where: picked('Where'),
    about: value(/^What it's about/),
    title: value('Title'),
    shared: form.getByRole('switch', { name: 'Add it to the invite' }).ariaChecked,
  }
}

const WHERE = {
  their_office: 'Their office',
  our_office: 'Our office',
  online: 'Online',
  other: 'Other',
} as const

/** What the boxes should read, for these fields. */
function shown(fields: BookingFields): ReturnType<typeof boxes> {
  return {
    day: fields.day ?? '',
    time: fields.time ?? '',
    length: lengthWords(fields.minutes ?? 60),
    where: WHERE[fields.placeKind ?? 'their_office'],
    about: fields.about ?? '',
    title: fields.title ?? '',
    shared: String(fields.aboutInInvite),
  }
}

/** An answer that waits until the test gives it. */
function answersLater() {
  let answers: (command: AssistantCommand) => void = () => undefined
  const later = new Promise<AssistantCommand>((resolve) => {
    answers = resolve
  })
  return { answers, later }
}

/** Waits past the 5 seconds of any booking: nothing may have gone. */
async function nothingIsSent(): Promise<void> {
  await pass(HOLD_MS + 1000)
  expect(screen.queryByText(/^Booking |^Booked/)).toBeNull()
  expect(server.booked()).toEqual([])
}

beforeAll(async () => {
  // Their code loads late in the app. Here it is ready before a test's own 5 seconds start.
  await import('./booking-dialog')
  await import('@/apps/companies/call-notes/mic/mic-card')
}, 60_000)

beforeEach(() => {
  // The page's own waits and the date are the test's. The frames are real: the mic card needs them.
  vi.useFakeTimers({ ...CLOCK, now: new Date(NOW) })
  forgetBookings()
  answer = () => spoken({})
  serve()
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

describe('on a phone', () => {
  beforeEach(() => {
    asPhone()
  })

  it('opens a small box for the keyboard, and "Fill it in" reads the words', async () => {
    const [first] = SPOKEN
    if (first === undefined) throw new Error('No lines')
    const { answers, later } = answersLater()
    answer = () => later
    const opened = await openForm(FILLED)
    const { user, form } = opened
    expect(form.getByText('Say who, when and where.')).toBeVisible()

    await user.click(speakButton(opened))
    expect(box(opened)).toHaveFocus()
    expect(speakButton(opened)).toHaveAttribute('aria-expanded', 'true')
    expect(form.getByText("Use your keyboard's mic, or type.")).toBeVisible()
    const fill = form.getByRole('button', { name: 'Fill it in' })
    expect(fill).toBeDisabled()
    await user.paste(first.words)
    await user.click(fill)

    // While it reads: it says so, the box is away, and nobody can book a form about to change.
    expect(line()).toBe('Working it out')
    expect(box(opened)).toBeNull()
    expect(speakButton(opened)).toHaveFocus()
    expect(speakButton(opened)).toHaveAttribute('aria-disabled', 'true')
    expect(bookIt(opened)).toBeDisabled()
    await user.click(speakButton(opened))
    expect(box(opened)).toBeNull()

    answers(first.answer)
    await pass(CHECKED_MS)
    expect(line()).toBe(first.says)
    expect(speakButton(opened)).not.toHaveAttribute('aria-disabled')
    expect(bookIt(opened)).toBeEnabled()
    // It is told that this is a booking, and which company the form holds. Nothing else goes up.
    expect(asked).toEqual([
      {
        text: first.words,
        source: 'typed',
        is_booking: true,
        on_page: { company_key: COMPANY.id },
      },
    ])
    await nothingIsSent()
  })

  describe('each line fills its boxes, and no other', () => {
    it.each(SPOKEN)('$words', async (said) => {
      answer = () => said.answer
      const opened = await openForm(FILLED)
      expect(boxes(opened)).toEqual(shown(BY_HAND))

      await say(opened, said.words)
      const after = { ...BY_HAND, ...said.after }
      expect(boxes(opened)).toEqual(shown(after))
      // The whole form, as the server checks it: the company, the guest, the platform and the rest.
      expect(server.drafts().at(-1)).toEqual(draftBody(FILLED, after))
      expect(line()).toBe(said.asks === undefined ? said.says : `${said.says} ${said.asks}`)
      if (said.asks === undefined) expect(opened.form.queryByText('Which Jo?')).toBeNull()
      else expect(bookIt(opened)).toBeDisabled()
      await nothingIsSent()
    })
  })

  it('fills an empty form, which can be booked then', async () => {
    const [first] = SPOKEN
    if (first === undefined) throw new Error('No lines')
    answer = () => first.answer
    const opened = await openForm({ source: 'calendar' })
    expect(opened.form.getByText('No company picked yet.')).toBeVisible()
    await say(opened, first.words)

    // With no company on the form, none is said to be there.
    expect(asked[0]).not.toHaveProperty('on_page')
    expect(opened.form.getByText('Northwind')).toBeVisible()
    expect(opened.form.getByText('Jo Sample')).toBeVisible()
    expect(boxes(opened)).toMatchObject({
      day: '2026-12-15',
      time: '10:00',
      where: 'Online',
      about: 'The test fit',
    })
    expect(bookIt(opened)).toBeEnabled()
    await opened.user.click(bookIt(opened))
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({
      source: 'calendar',
      company_id: COMPANY.id,
      contact_id: JO.id,
      place_kind: 'online',
      online_with: 'teams',
      about: 'The test fit',
      about_in_invite: false,
    })
  })

  it('changes only what is said when it is spoken to again', async () => {
    const opened = await openForm({ source: 'calendar' })
    for (const words of [
      'Call Jo Sample at Northwind on Friday at 9',
      'On Webex at 3',
      'Make it an hour',
    ]) {
      const said = SPOKEN.find((one) => one.words === words)
      if (said === undefined) throw new Error(`No line: ${words}`)
      answer = () => said.answer
      await say(opened, words)
    }

    expect(server.drafts().at(-1)).toEqual({
      company_id: COMPANY.id,
      contact_id: JO.id,
      day: '2026-12-11',
      time: '15:00',
      minutes: 60,
      place_kind: 'online',
      place: 'Webex',
      about: 'Call Jo Sample at Northwind on Friday at 9',
    })
    await nothingIsSent()
  })

  it('has the first line back once something is changed by hand', async () => {
    answer = () => spoken({ minutes: 30 })
    const opened = await openForm()
    await say(opened, 'Half an hour')
    expect(line()).toBe('Filled in how long. Check it before you book.')
    const hint = opened.form.getByText('Say who, when and where.')
    expect(hint.parentElement).toHaveClass('sr-only')

    await opened.user.click(opened.form.getByRole('radio', { name: 'Our office' }))
    expect(line()).toBe('')
    expect(hint.parentElement).not.toHaveClass('sr-only')
  })

  describe('the small box', () => {
    it('opens on a double tap, and stays', async () => {
      const opened = await openForm()
      await opened.user.dblClick(speakButton(opened))
      expect(box(opened)).toHaveFocus()
      // It has the focus before its room has grown. A hidden overflow would scroll to it, and the
      // button would jump out of view (`scripts/calendar-booking.js`, speak, measures it).
      expect(box(opened)?.closest('[data-slot="smooth-height"]')).toHaveClass('overflow-clip')
    })

    it('has its own hint again once what was filled in has been read', async () => {
      answer = () => spoken({ minutes: 30 })
      const opened = await openForm()
      await say(opened, 'Half an hour')
      await pass(CHECKED_MS)
      await opened.user.click(speakButton(opened))
      expect(line()).toBe('')
      expect(box(opened)).toHaveValue('')
      expect(opened.form.getByText("Use your keyboard's mic, or type.")).toBeVisible()
    })

    it('makes a new line with Shift and Enter, and reads nothing while it is empty', async () => {
      const opened = await openForm()
      // Held down on the button: it opens the box once, and goes on in it.
      act(() => {
        speakButton(opened).focus()
      })
      await opened.user.keyboard('{Enter>3/}')
      expect(box(opened)).toHaveFocus()
      await opened.user.keyboard('{Enter>3/}')
      expect(box(opened)).toHaveValue('')
      await opened.user.keyboard('On Zoom{Shift>}{Enter}{/Shift}at 3')
      expect(box(opened)).toHaveValue('On Zoom\nat 3')
      expect(asked).toEqual([])
      await opened.user.keyboard('{Enter}')
      await pass(0)
      expect(asked.map(({ text }) => text)).toEqual(['On Zoom\nat 3'])
    })

    it.each([
      ['Esc', async ({ user }: Form) => user.keyboard('{Escape}')],
      [
        'its Close',
        async ({ user, form }: Form) =>
          user.click(form.getByRole('button', { name: 'Close the box' })),
      ],
      ['"Speak it" again', async (opened: Form) => opened.user.click(speakButton(opened))],
    ])('closes with %s, and the form stays with its words', async (_, close) => {
      const opened = await openForm()
      await opened.user.click(speakButton(opened))
      await opened.user.keyboard('On Zoom')
      await close(opened)
      expect(box(opened)).toBeNull()
      expect(speakButton(opened)).toHaveFocus()
      expect(screen.getByRole('dialog')).toBeVisible()
      // Opened again, the words are still there.
      await opened.user.click(speakButton(opened))
      expect(box(opened)).toHaveValue('On Zoom')
      expect(asked).toEqual([])
    })
  })

  describe('a question about who', () => {
    const whichJo = spoken(
      { company_id: COMPANY.id, who: 'Jo' },
      {
        company: atCompany(COMPANY),
        person: whichPerson('Jo', [JO, JO_NORTH]),
        unsure: 'Which Jo?',
      },
    )

    it('asks with the same choices as the Assistant, and one press answers it', async () => {
      answer = () => whichJo
      const opened = await openForm(FILLED)
      await say(opened, 'Jo at Northwind')
      const { form, user } = opened
      const list = form.getByRole('list', { name: 'Which Jo?' })
      expect(
        within(list)
          .getAllByRole('button')
          .map((one) => one.textContent),
      ).toEqual(['Jo SampleOffice Manager', 'Jo NorthFinance Lead'])
      // Said once: not the server's own line about the same thing, nor that nobody is invited.
      expect(form.queryByText(/More than one person fits/)).toBeNull()
      expect(form.queryByText(/Nobody is invited yet/)).toBeNull()
      expect(bookIt(opened)).toBeDisabled()

      await user.click(within(list).getByRole('button', { name: /^Jo North/ }))
      expect(form.queryByText('Which Jo?')).toBeNull()
      expect(line()).toBe('')
      expect(card()).toHaveFocus()
      await pass(CHECKED_MS)
      expect(server.drafts().at(-1)).toMatchObject({
        company_id: COMPANY.id,
        contact_id: JO_NORTH.id,
      })
      expect(server.drafts().at(-1)).not.toHaveProperty('who')
      expect(form.getByText('Jo North')).toBeVisible()
      expect(bookIt(opened)).toBeEnabled()
      await nothingIsSent()
    })

    it('takes a double Enter on a choice as one press, and the next Enter books', async () => {
      answer = () => whichJo
      const opened = await openForm(FILLED)
      await say(opened, 'Jo at Northwind')
      opened.form.getByRole('button', { name: /^Jo North/ }).focus()
      await opened.user.keyboard('{Enter}{Enter}')
      await pass(CHECKED_MS)
      expect(screen.queryByText(/^Booking /)).toBeNull()

      await opened.user.keyboard('{Enter}')
      await pass(HOLD_MS)
      expect(server.booked()).toHaveLength(1)
      expect(server.booked()[0]).toMatchObject({ contact_id: JO_NORTH.id })
    })

    it('goes on with nobody when they are left out', async () => {
      answer = () => whichJo
      const opened = await openForm(FILLED)
      await say(opened, 'Jo at Northwind')
      await opened.user.click(opened.form.getByRole('button', { name: 'Leave them out' }))
      expect(card()).toHaveFocus()
      await pass(CHECKED_MS)

      expect(opened.form.queryByText('Which Jo?')).toBeNull()
      expect(opened.form.queryByRole('button', { name: 'Leave them out' })).toBeNull()
      expect(opened.form.getByText(/Nobody is invited yet/)).toBeVisible()
      expect(server.drafts().at(-1)).toEqual(
        draftBody(FILLED, { ...BY_HAND, contactId: null, who: null }),
      )
      expect(bookIt(opened)).toBeEnabled()
    })

    /** As the server says it (`not_at_company`). */
    const NO_JOAN = "We couldn't find 'Joan' at Northwind. Pick the person, or leave them out."

    it('shows who works there when it found nobody by that name', async () => {
      answer = () => spoken({ who: 'Joan' }, { person: whichPerson('Joan', []), unsure: NO_JOAN })
      const opened = await openForm(FILLED)
      await say(opened, 'With Joan')
      const { form, user } = opened
      expect(form.getByText(NO_JOAN, { selector: 'span:not(.sr-only)' })).toBeVisible()
      const list = form.getByRole('list', { name: 'Pick the person to invite' })
      expect(within(list).getAllByRole('button')).toHaveLength(3)
      expect(form.queryByText(/Nobody called Joan/)).toBeNull()

      await user.click(within(list).getByRole('button', { name: /^Jo Sample/ }))
      await pass(CHECKED_MS)
      expect(server.drafts().at(-1)).toMatchObject({ contact_id: JO.id })
      expect(bookIt(opened)).toBeEnabled()
    })

    it('offers the one who fits, and never takes them by itself', async () => {
      answer = () =>
        spoken({ who: 'North' }, { person: whichPerson('North', []), unsure: 'Which North?' })
      const opened = await openForm(FILLED)
      await say(opened, 'With North')
      const list = opened.form.getByRole('list', { name: 'Pick the person to invite' })
      expect(within(list).getAllByRole('button')).toHaveLength(1)
      expect(bookIt(opened)).toBeDisabled()
      await opened.user.click(within(list).getByRole('button', { name: /^Jo North/ }))
      await pass(CHECKED_MS)
      expect(server.drafts().at(-1)).toMatchObject({ contact_id: JO_NORTH.id })
      expect(bookIt(opened)).toBeEnabled()
    })

    it('asks which company first, and lets go of the one before it', async () => {
      answer = () =>
        spoken(
          { who: 'Priya' },
          {
            company: {
              found: null,
              from_page: false,
              heard: 'Sample',
              choices: [
                {
                  key: LOGISTICS.id,
                  name: LOGISTICS.name,
                  detail: 'Freight, in Perth',
                  city: 'Perth',
                  industry: 'Freight',
                  source: 'hubspot',
                },
              ],
            },
            unsure: 'Which Sample?',
          },
        )
      const opened = await openForm(FILLED)
      await say(opened, 'Priya at Sample')
      const { form, user } = opened
      expect(form.getByText('No company picked yet.')).toBeVisible()
      expect(line()).toBe('Pick the company. Which Sample?')
      expect(server.drafts().at(-1)).toMatchObject({ who: 'Priya' })
      expect(server.drafts().at(-1)).not.toHaveProperty('company_id')

      const list = form.getByRole('list', { name: 'Which Sample?' })
      await user.click(within(list).getByRole('button', { name: /^Sample Logistics/ }))
      await pass(CHECKED_MS)
      // The person who was said is looked up there, and is the only Priya.
      expect(server.drafts().at(-1)).toMatchObject({ company_id: LOGISTICS.id, who: 'Priya' })
      expect(form.getByText('Priya Sample')).toBeVisible()
      expect(bookIt(opened)).toBeEnabled()
    })

    it('goes on without the company when it is left out', async () => {
      answer = () =>
        spoken(
          {},
          {
            company: { found: null, from_page: false, heard: 'Sampel', choices: [] },
            unsure: "Sampel isn't in HubSpot. Add it, or pick another company.",
          },
        )
      const opened = await openForm(FILLED)
      await say(opened, 'At Sampel')
      const why = /We couldn't find 'Sampel' in HubSpot/
      expect(opened.form.getByText(why, { selector: 'span:not(.sr-only)' })).toBeVisible()
      expect(bookIt(opened)).toBeDisabled()
      await opened.user.click(opened.form.getByRole('button', { name: 'Leave it out' }))
      expect(card()).toHaveFocus()
      await pass(CHECKED_MS)
      expect(opened.form.queryByText(why)).toBeNull()
      expect(opened.form.getByText('No company picked yet.')).toBeVisible()
      expect(bookIt(opened)).toBeEnabled()
    })

    it('stays while other parts are said, and goes with a new name', async () => {
      answer = () => whichJo
      const opened = await openForm(FILLED)
      await say(opened, 'Jo at Northwind')
      answer = () => spoken({ minutes: 30 })
      await say(opened, 'Half an hour')
      expect(opened.form.getByRole('list', { name: 'Which Jo?' })).toBeVisible()
      expect(line()).toBe('Filled in how long. Pick who you mean. Which Jo?')

      const north = SPOKEN.find((one) => one.words === 'With Jo North')
      if (north === undefined) throw new Error('No line')
      answer = () => north.answer
      await say(opened, 'With Jo North')
      expect(opened.form.queryByText('Which Jo?')).toBeNull()
      expect(bookIt(opened)).toBeEnabled()
    })
  })

  describe('when the words can not be read', () => {
    const unclear = {
      ...spoken({}),
      action: 'unclear' as const,
      booking: null,
      unsure: 'Not clear: “um”. Say what to do and for which company.',
    }

    it.each<[string, () => Answer, string]>([
      [
        'the words were unclear',
        () => unclear,
        "We couldn't make that out. Say it again, or fill in the boxes.",
      ],
      [
        'Outlook is not connected any more',
        () =>
          spoken({ state: 'reconnect' }, { read_back: 'Connect Outlook again in Calendar first.' }),
        'Connect Outlook again in Calendar first.',
      ],
      [
        'the Assistant is off',
        () => refused(409, 'assistant_off', 'The Assistant is off', 'Log the call by hand.'),
        "This isn't available now. Your words are kept: fill in the boxes by hand.",
      ],
      [
        'there were too many in a minute',
        () => refused(429, 'too_many_commands', 'Too many commands', 'Wait a moment.'),
        "That's a lot in one minute. Your words are kept. Try again in a moment.",
      ],
      [
        'Claude is at its daily limit',
        () =>
          refused(
            503,
            'claude_unavailable',
            'The daily limit is reached',
            "The Assistant can't read commands until tomorrow. Your words are kept: fill in the form by hand instead.",
          ),
        "The Assistant can't read commands until tomorrow. Your words are kept: fill in the form by hand instead.",
      ],
      [
        'the server says they are too long',
        () => refused(422, 'command_too_long', 'Too long', 'Hold V for a call.'),
        "That's too long to read at once. Make it shorter, then press Fill it in.",
      ],
      [
        'the server heard nothing',
        () => refused(422, 'command_empty', 'Nothing was said', 'Press V and say it.'),
        "We didn't hear anything. Say who, when and where.",
      ],
      [
        'the network is down',
        () => {
          throw new TypeError('Failed to fetch')
        },
        "Contour can't reach its server. Your words are kept. Try again.",
      ],
      [
        'something broke on our side',
        () => refused(500, 'internal', 'Something went wrong on our side', 'Try again.'),
        'Something went wrong on our side. Try again.',
      ],
    ])('keeps them, and the form, when %s', async (_, gives, why) => {
      answer = gives
      const opened = await openForm(FILLED)
      await say(opened, 'With Jo on Tuesday')

      expect(line()).toBe(why)
      expect(box(opened)).toHaveValue('With Jo on Tuesday')
      expect(boxes(opened)).toEqual(shown(BY_HAND))
      expect(bookIt(opened)).toBeEnabled()
      // Said again, it works: nothing has to be typed twice.
      answer = () => spoken({ minutes: 30 })
      await opened.user.click(opened.form.getByRole('button', { name: 'Fill it in' }))
      await pass(CHECKED_MS)
      expect(line()).toBe('Filled in how long. Check it before you book.')
      expect(box(opened)).toBeNull()
      await nothingIsSent()
    })
  })

  it('drops an answer that comes after the form was closed', async () => {
    const { answers, later } = answersLater()
    answer = () => later
    const opened = await openForm(FILLED)
    await say(opened, 'On Zoom')
    await opened.user.click(opened.form.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    const before = server.drafts().length
    answers(spoken({ minutes: 30 }))
    await pass(CHECKED_MS)
    expect(server.drafts()).toHaveLength(before)
    await nothingIsSent()
  })
})

describe('who has it', () => {
  beforeEach(() => {
    asLaptop()
  })

  it.each<[string, Partial<CalendarServerOptions>, Partial<CallNoteOptions>, BookingStart]>([
    ['a person without the Assistant', { features: ['calendar.book'] }, {}, NEW],
    ['a Viewer', { role: 'viewer', features: ['calendar.book', 'companies.meetings'] }, {}, NEW],
    ['a site whose AI is off, like the demo', {}, { ai_enabled: false }, NEW],
    ['a site whose call notes are off', {}, { enabled: false }, NEW],
    ['a meeting that moves', {}, {}, { source: 'calendar', bookingId: BOOKING_ID }],
  ])('leaves it out for %s', async (_, change, notes, start) => {
    serve(change, notes)
    const opened = await openForm(start)
    expect(opened.form.queryByRole('button', { name: 'Speak it' })).toBeNull()
    expect(document.querySelector('[data-slot="speak-it"]')).toBeNull()
    // The form is whole without it.
    expect(opened.form.getByText('Who')).toBeVisible()
  })

  it.each([['companies.call_logs'], ['companies.meetings']])(
    'is there with the %s tick',
    async (tick) => {
      serve({ features: ['calendar.book', tick] })
      expect(speakButton(await openForm())).toBeVisible()
    },
  )

  it('is there, and the way to connect too, before Outlook is connected', async () => {
    serve({ connection: connectionOut({ state: 'not_connected' }) })
    server.set({
      draft: (body) => ({
        ...spokenDraft(body),
        state: 'not_connected',
        ready: false,
        problems: [{ code: 'outlook_not_connected', words: BOOKING_WORDS.timeMissing }],
      }),
    })
    const opened = await openForm()
    expect(speakButton(opened)).toBeVisible()
    expect(opened.form.getByRole('button', { name: 'Connect Outlook calendar' })).toBeVisible()
  })

  it('opens the small box on a laptop too where voice is set to typing', async () => {
    serve({}, { voice_tool: 'typing' })
    answer = () => spoken({ minutes: 30 })
    const opened = await openForm()
    expect(speakButton(opened)).not.toHaveAttribute('aria-haspopup')
    await say(opened, 'Half an hour')
    expect(boxes(opened).length).toBe('30 minutes')
    expect(asked[0]?.source).toBe('typed')
  })
})

describe('on a laptop, with a mic', () => {
  let mic: FakeMic

  beforeEach(() => {
    asLaptop()
    mic = new FakeMic()
    mic.install()
  })

  /** The mic card from "Speak it", with these words heard. */
  async function speak(opened: Form, words: string): Promise<void> {
    // Once the mic card before it has gone.
    await opened.user.click(await waitFor(() => speakButton(opened)))
    await screen.findByRole('dialog', { name: 'Speak now' }, { timeout: 4000 })
    act(() => {
      mic.recognitions.at(-1)?.result(words)
    })
  }

  /** The mic card is gone, and the focus is where it was. */
  async function backAtTheForm(opened: Form): Promise<void> {
    await waitFor(() => {
      expect(speakButton(opened)).toHaveFocus()
    })
  }

  it("opens Log call's mic card, and Done fills the boxes and books nothing", async () => {
    const [first] = SPOKEN
    if (first === undefined) throw new Error('No lines')
    answer = () => first.answer
    const opened = await openForm(FILLED)
    expect(speakButton(opened)).toHaveAttribute('aria-haspopup', 'dialog')
    await speak(opened, first.words)
    await opened.user.keyboard('{Enter}')
    await waitFor(() => {
      expect(line()).toBe(first.says)
    })
    expect(asked).toEqual([
      { text: first.words, source: 'mic', is_booking: true, on_page: { company_key: COMPANY.id } },
    ])
    expect(mic.live()).toBe(0)
    // The focus is on the button again, so a late Enter opens the mic and never books.
    await backAtTheForm(opened)
    expect(boxes(opened)).toMatchObject({ day: '2026-12-15', time: '10:00', about: 'The test fit' })
    await nothingIsSent()
  })

  it('books nothing when "send it" is said, and says what does', async () => {
    answer = () => spoken({}, { unsure: ONLY_FILLS })
    const opened = await openForm(FILLED)
    await speak(opened, 'Send it')
    await opened.user.keyboard('{Enter}')
    await waitFor(() => {
      expect(line()).toBe(ONLY_FILLS)
    })
    await backAtTheForm(opened)
    expect(boxes(opened)).toEqual(shown(BY_HAND))
    await nothingIsSent()
  })

  it('goes on in the small box with "Type instead"', async () => {
    answer = () => spoken({ minutes: 30 })
    const opened = await openForm()
    await speak(opened, 'Half an hour')
    await opened.user.click(screen.getByRole('button', { name: 'Type instead' }))
    await waitFor(() => {
      expect(box(opened)).toHaveValue('Half an hour')
    })
    await waitFor(() => {
      expect(box(opened)).toHaveFocus()
    })
    expect(asked).toEqual([])
    await opened.user.keyboard('{Enter}')
    await waitFor(() => {
      expect(line()).toBe('Filled in how long. Check it before you book.')
    })
    expect(asked[0]?.source).toBe('typed')
  })

  it('adds what was said to what the small box holds', async () => {
    answer = () => refused(429, 'too_many_commands', 'Too many commands', 'Wait a moment.')
    const opened = await openForm()
    await speak(opened, 'Jo at Northwind')
    await opened.user.click(screen.getByRole('button', { name: 'Type instead' }))
    await waitFor(() => {
      expect(box(opened)).toHaveFocus()
    })
    // The button is for the mic here: it listens again, and the box keeps its words.
    await speak(opened, 'on Zoom')
    await opened.user.keyboard('{Enter}')
    await waitFor(() => {
      expect(box(opened)).toHaveValue('Jo at Northwind on Zoom')
    })
    expect(line()).toBe("That's a lot in one minute. Your words are kept. Try again in a moment.")
    expect(asked.map(({ text, source }) => [text, source])).toEqual([['on Zoom', 'mic']])
  })

  it('lets go of words that were said again, and keeps the ones that never were read', async () => {
    const tooMany = refused(429, 'too_many_commands', 'Too many commands', 'Wait a moment.')
    answer = () => tooMany
    const opened = await openForm()
    await speak(opened, 'With Sam')
    await opened.user.click(screen.getByRole('button', { name: 'Type instead' }))
    await waitFor(() => {
      expect(box(opened)).toHaveValue('With Sam')
    })
    await speak(opened, 'Half an hour')
    await opened.user.keyboard('{Enter}')
    await waitFor(() => {
      expect(box(opened)).toHaveValue('With Sam Half an hour')
    })
    // Said again, and heard now.
    answer = () => spoken({ minutes: 30 })
    await speak(opened, 'Half an hour')
    await opened.user.keyboard('{Enter}')
    await waitFor(() => {
      expect(line()).toBe('Filled in how long. Check it before you book.')
    })
    await speak(opened, 'on Zoom')
    await opened.user.click(screen.getByRole('button', { name: 'Type instead' }))
    await waitFor(() => {
      expect(box(opened)).toHaveValue('With Sam on Zoom')
    })
  })

  it('fills in nothing when the mic card is closed', async () => {
    const opened = await openForm(FILLED)
    await speak(opened, 'On Zoom')
    await opened.user.keyboard('{Escape}')
    await backAtTheForm(opened)
    expect(asked).toEqual([])
    expect(boxes(opened)).toEqual(shown(BY_HAND))
  })
})
