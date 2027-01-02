/**
 * The thank-you email in "How did it go?" (PLAN-V41 T3-4, choice 36): the panel stays open after the
 * send when an email is coming, and closes as it always did when none is. Opened later, by the top
 * bar's "Running" sign, the email is under whatever the panel says. The panel's own tests are in
 * `booked.test.tsx`, and the email's in `companies/meetings/thank-you.test.tsx`. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Booking } from '@/api/hooks/bookings'
import { THANK_YOU_POLL_MS, type ThankYou } from '@/api/hooks/thank-you'
import {
  beingWritten,
  BODY,
  thankYou,
  thankYouServer,
  type ThankYouServer,
} from '@/apps/companies/meetings/thank-you-fixtures'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { NOW } from '../fixtures'
import { bookingServer, forgetBookings } from './fake-server'
import { PAST_BOOKING, PAST_BOOKING_ID } from './fixtures'
import FollowUpPanel from './follow-up-panel'
import { UNDO_GUARD_MS } from './hold-undo'
import { WAIT_MS } from './use-after-answer'

const NONE = thankYou({ state: 'none', id: null, subject: null, body: null })
const EMAIL = { level: 3, name: 'Thank-you email' } as const

beforeEach(() => {
  asLaptop()
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

interface Set {
  /** The email as the panel opens, and once the answer is in HubSpot. */
  before?: ThankYou
  after?: ThankYou
  features?: string[]
  booking?: Booking
}

/** The panel of the meeting that is over. */
async function openPanel({
  before = NONE,
  after = before,
  features = ['calendar.book', 'companies.meetings'],
  booking = PAST_BOOKING,
}: Set = {}) {
  let server: ThankYouServer | null = null
  bookingServer({
    bookings: [booking],
    features,
    sendFollowUp: () => {
      if (server) server.draft = after
      return { status: 'done', detail: null, booking: { ...booking, follow_up: 'done' } }
    },
  })
  server = thankYouServer({ behind: true, of: [PAST_BOOKING_ID], draft: before })
  const onClose = vi.fn()
  const panelOf = (bookingId: string | null) => (
    <FollowUpPanel bookingId={bookingId} onClose={onClose} holdMs={100} />
  )
  const shown = renderWithProviders(panelOf(PAST_BOOKING_ID))
  const box = await screen.findByRole('dialog', { name: /^How did it go\?/ })
  return { ...shown, server, onClose, panelOf, box, panel: within(box) }
}

type Opened = Awaited<ReturnType<typeof openPanel>>

/** Answers the question and sends the card. */
async function answerIt({ panel, user }: Pick<Opened, 'panel' | 'user'>): Promise<void> {
  await user.type(
    await panel.findByLabelText('What happened, in your own words'),
    'Went well, they want a proposal by Friday.',
  )
  await user.click(panel.getByRole('button', { name: 'Sort it' }))
  const send = await panel.findByRole('button', { name: 'Send to HubSpot' })
  // It takes no press for its first moment.
  await pass(UNDO_GUARD_MS)
  await user.click(send)
  await pass(150)
  expect(await screen.findByText('Follow-up sent to HubSpot.')).toBeVisible()
}

describe('once the answer is in HubSpot', () => {
  it('stays open while an email is coming, and shows it there, ready to check', async () => {
    const opened = await openPanel({ after: beingWritten() })
    const { panel, box, server, onClose } = opened
    expect(panel.queryByRole('heading', EMAIL)).toBeNull()

    await answerIt(opened)
    expect(await panel.findByText('Writing the thank-you email to Jo Sample')).toBeVisible()
    expect(panel.getByRole('heading', EMAIL)).toBeVisible()
    expect(panel.getByText('This follow-up is done.')).toBeVisible()
    // The card with the focus is gone, so the panel has it.
    await waitFor(() => {
      expect(box).toHaveFocus()
    })

    server.draft = thankYou()
    await pass(THANK_YOU_POLL_MS)
    expect(await panel.findByRole('textbox', { name: 'Email' })).toHaveValue(BODY)
    expect(panel.getByRole('button', { name: 'Copy the email' })).toBeVisible()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('closes as before when none is coming, like after a no-show', async () => {
    const opened = await openPanel()
    await answerIt(opened)
    await waitFor(() => {
      expect(opened.onClose).toHaveBeenCalledOnce()
    })
    expect(opened.panel.queryByRole('heading', EMAIL)).toBeNull()
  })

  it('closes when the server can’t say whether one is', async () => {
    const opened = await openPanel()
    opened.server.read = () => Response.json({ title: 'Down' }, { status: 503 })
    await answerIt(opened)
    await waitFor(() => {
      expect(opened.onClose).toHaveBeenCalledOnce()
    })
  })

  it('waits 2 seconds for that answer, no longer', async () => {
    const opened = await openPanel()
    opened.server.read = () => new Promise<Response>(() => undefined)
    await answerIt(opened)
    expect(opened.onClose).not.toHaveBeenCalled()
    await pass(WAIT_MS)
    expect(opened.onClose).toHaveBeenCalledOnce()
  })

  it('without the Meetings tick it asks nothing, and closes at once', async () => {
    const opened = await openPanel({ after: beingWritten(), features: ['calendar.book'] })
    await answerIt(opened)
    expect(opened.onClose).toHaveBeenCalledOnce()
    expect(opened.server.sent('GET')).toHaveLength(0)
  })

  it('never closes what was opened meanwhile', async () => {
    const opened = await openPanel()
    opened.server.read = () => new Promise<Response>(() => undefined)
    await answerIt(opened)
    opened.rerender(opened.panelOf(null))
    await pass(WAIT_MS)
    expect(opened.onClose).not.toHaveBeenCalled()
  })
})

describe('opened by the top bar’s link', () => {
  it('has the email under the line that says it is done', async () => {
    const { panel } = await openPanel({
      before: thankYou(),
      booking: { ...PAST_BOOKING, follow_up: 'done' },
    })
    expect(await panel.findByRole('textbox', { name: 'Email' })).toHaveValue(BODY)
    expect(panel.getByText('This follow-up is done.')).toBeVisible()
  })

  it('has the email under the question too, when the notes went another way', async () => {
    const { panel } = await openPanel({ before: thankYou() })
    expect(await panel.findByRole('textbox', { name: 'Email' })).toHaveValue(BODY)
    expect(panel.getByLabelText('What happened, in your own words')).toBeVisible()
  })
})
