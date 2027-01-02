/**
 * What is said to the booking form counts as what is typed in it (PLAN-V41 T2-9 with T1-6 and
 * T2-11): under When it says what of mine is on at the time that was said, an arrow goes on from the
 * platform that was said, and a phone that is turned keeps the small box with its words. It is
 * Tuesday 8 December 2026, 10:15 am in Melbourne. Made-up names only.
 */
import { act, screen, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantCommand } from '@/api/types'
import { API, CLOCK, options } from '@/apps/assistant/card/fixtures'
import { renderWithProviders } from '@/test/render'
import { asPhone, asTurning } from '@/test/screen'
import { browserIn, WITH_MEETINGS } from '../fake-server'
import { MELBOURNE, NOW } from '../fixtures'
import { LABS_THURSDAY } from '../fixtures-meetings'
import CalendarPage from '../index'
import { bookingServer, forgetBookings } from './fake-server'
import { clashOut, COMPANY, JO, SAM } from './fixtures'
import { spoken, spokenDraft } from './fixtures-speak'
import { InFrame, Opener } from './in-frame'
import { pass } from './pass'

const NAMES = '/api/v1/companies/assistant/names'
/** The card asks the server this long after the last change, and the answers come at once. */
const CHECKED_MS = 800
const UPRIGHT = 390
const ON_ITS_SIDE = 844

/** What the command step answers next. */
let answer: AssistantCommand

beforeAll(async () => {
  // Its code loads late in the app. Here it is ready before a test's own time starts.
  await import('./booking-dialog')
}, 60_000)

beforeEach(() => {
  vi.useFakeTimers({ ...CLOCK, now: new Date(NOW) })
  browserIn(MELBOURNE)
  forgetBookings()
  answer = spoken({})
  bookingServer({
    features: WITH_MEETINGS,
    meetings: [LABS_THURSDAY],
    draft: (body) => spokenDraft(body),
    // Outlook has nothing of mine.
    clash: clashOut(),
    routes: ({ path }) => {
      if (path === API.options) return Response.json(options())
      if (path === NAMES) return Response.json({ names: [], places: [] })
      return path === API.command ? Response.json(answer) : undefined
    },
  })
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

type User = ReturnType<typeof renderWithProviders>['user']

const form = () => within(screen.getByRole('dialog'))
const speakIt = (): HTMLElement => form().getByRole('button', { name: 'Speak it' })
const bookIt = (): HTMLElement => form().getByRole('button', { name: 'Book it' })
const smallBox = (): HTMLElement | null =>
  form().queryByRole('textbox', { name: "Who, when, where and what it's about" })
const calendarSays = (): string | undefined =>
  document.querySelector('[data-slot="booking-calendar"]')?.textContent
const offered = (): (string | null)[] =>
  [...document.querySelectorAll('[data-slot="booking-free-times"] button')].map(
    (time) => time.textContent,
  )

/** Says it in the small box, as with a phone's own mic on its keyboard. */
async function say(user: User, words: string, heard: AssistantCommand): Promise<void> {
  answer = heard
  await user.click(speakIt())
  await user.paste(words)
  await user.keyboard('{Enter}')
  await pass(CHECKED_MS)
}

async function open(user: User, name: string): Promise<void> {
  await user.click(screen.getByRole('button', { name }))
  await pass(CHECKED_MS)
}

const WITH_JO = { company_id: COMPANY.id, contact_id: JO.id }
const TOMORROW_10 = { day: '2026-12-09', time: '10:00' }

it('a client meeting that the page shows is named at the time that was said', async () => {
  asPhone()
  const { user } = renderWithProviders(<CalendarPage />, { route: '/calendar?book=1' })
  await screen.findByRole('dialog', {}, { timeout: 5000 })
  await pass(CHECKED_MS)
  await say(
    user,
    'Jo Sample at Northwind on Thursday at 11',
    spoken({ ...WITH_JO, day: '2026-12-10', time: '11:00' }),
  )
  expect(calendarSays()).toBe('You have Sample Labs at 11:00 am then. You can still book this.')
  expect(bookIt()).toBeEnabled()
  await say(user, 'Make it 3', spoken({ time: '15:00' }))
  expect(calendarSays()).toBe('Free in your Outlook.')
})

it('so is a booking of mine on its way, and its time isn’t offered', async () => {
  asPhone()
  const { user } = renderWithProviders(
    <InFrame>
      <Opener
        name="Open the first"
        start={{ source: 'calendar', companyId: COMPANY.id, contactId: JO.id, ...TOMORROW_10 }}
      />
      <Opener name="Open the next" start={{ source: 'calendar' }} />
    </InFrame>,
  )
  await pass(0)
  await open(user, 'Open the first')
  expect(offered()).toContain('Wed 9 Dec, 10:00 am')
  await user.click(bookIt())
  await pass(CHECKED_MS)
  await open(user, 'Open the next')
  await say(
    user,
    'Sam at Northwind tomorrow at 10',
    spoken({ company_id: COMPANY.id, contact_id: SAM.id, ...TOMORROW_10 }),
  )
  expect(calendarSays()).toBe("You're booking Northwind at 10:00 am. You can still book this.")
  expect(offered()).not.toContain('Wed 9 Dec, 10:00 am')
  expect(bookIt()).toBeEnabled()
})

it('an arrow goes on from the platform that was said', async () => {
  asPhone()
  const { user } = renderWithProviders(
    <InFrame>
      <Opener name="Open the form" start={{ source: 'calendar' }} />
    </InFrame>,
  )
  await pass(0)
  await open(user, 'Open the form')
  await say(user, 'On Zoom', spoken({ place_kind: 'online', online_with: 'zoom' }))
  const zoom = form().getByRole('radio', { name: /^Zoom/ })
  expect(zoom).toBeChecked()
  act(() => {
    zoom.focus()
  })
  await user.keyboard('{ArrowRight}')
  const meet = form().getByRole('radio', { name: /^Google Meet/ })
  expect(meet).toBeChecked()
  expect(meet).toHaveFocus()
  expect(form().getByLabelText('Google Meet link')).toBeVisible()
})

describe('a phone that is turned on its side', () => {
  const WORDS = 'Jo Sample at Northwind tomorrow at 10'

  async function openAt(width: number) {
    const turnTo = asTurning(width)
    const { user } = renderWithProviders(
      <InFrame>
        <Opener name="Open the form" start={{ source: 'calendar' }} />
      </InFrame>,
    )
    await pass(0)
    await open(user, 'Open the form')
    const turn = (next: number): void => {
      act(() => {
        turnTo(next)
      })
    }
    return { user, turn }
  }

  it('keeps the small box, its words and the focus, and reads them', async () => {
    const { user, turn } = await openAt(UPRIGHT)
    await user.click(speakIt())
    await user.paste(WORDS)
    const box = smallBox()
    const button = speakIt()
    for (const width of [ON_ITS_SIDE, UPRIGHT, ON_ITS_SIDE]) {
      turn(width)
      expect(smallBox()).toBe(box)
      expect(box).toHaveValue(WORDS)
      expect(box).toHaveFocus()
      expect(speakIt()).toBe(button)
    }
    // The button is still this box's own: it puts it away and opens it again, and no mic card.
    await user.click(button)
    expect(smallBox()).toBeNull()
    await user.click(button)
    expect(smallBox()).toHaveValue(WORDS)
    answer = spoken({ ...WITH_JO, ...TOMORROW_10 })
    await user.keyboard('{Enter}')
    await pass(CHECKED_MS)
    expect(form().getByLabelText('Day')).toHaveValue('2026-12-09')
    expect(form().getByLabelText('Time')).toHaveValue('10:00')
    expect(bookIt()).toBeEnabled()
  })

  it('keeps the mic card on offer in a form that opened on its side', async () => {
    const { turn } = await openAt(ON_ITS_SIDE)
    const button = speakIt()
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    turn(UPRIGHT)
    expect(speakIt()).toBe(button)
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
  })
})

it('what Tab reaches in the small box comes into view clear of the form’s own buttons', async () => {
  asPhone()
  const shown: HTMLElement[] = []
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (
    this: HTMLElement,
  ) {
    shown.push(this)
  })
  const { user } = renderWithProviders(
    <InFrame>
      <Opener name="Open the form" start={{ source: 'calendar' }} />
    </InFrame>,
  )
  await pass(0)
  await open(user, 'Open the form')
  await user.click(speakIt())
  await user.paste('On Zoom')
  shown.length = 0
  await user.tab()
  await user.tab()
  const fillItIn = form().getByRole('button', { name: 'Fill it in' })
  expect(fillItIn).toHaveFocus()
  expect(shown.at(-1)).toBe(fillItIn)
  expect(fillItIn.closest('[data-slot="booking-flow"]')?.className).toContain('scroll-mb-36')
})
