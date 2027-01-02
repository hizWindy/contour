/**
 * The thank-you email after a meeting (PLAN-V41 T3-4, choice 36): on a held meeting's row, while it
 * is written, as I change it, its two buttons, and who may. The fake server (`thank-you-fixtures.ts`)
 * keeps the draft between requests. It is 9:00 am on 18 Nov 2026 in Melbourne, the day after the
 * meeting. Made-up names only. Calendar's half is in `calendar/booking/thank-you-after.test.tsx`.
 */
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THANK_YOU_POLL_MS } from '@/api/hooks/thank-you'
import { API } from '@/apps/assistant/card/fixtures'
import { CardHost } from '@/apps/assistant/card/host'
import { closeCard, openedCard } from '@/apps/assistant/card/store'
import { HOLD_MS } from '@/lib/hold'
import { renderWithProviders } from '@/test/render'
import { HEALTH, LOGISTICS } from '../promises/fixtures'
import MeetingsPage from './index'
import { ThankYouEmail } from './thank-you'
import { readAddedAgain } from './thank-you-added'
import {
  beingWritten,
  BODY,
  heldMeeting,
  NOW,
  THANK_YOU_PATH,
  thankYou,
  thankYouServer,
  type ThankYouServer,
} from './thank-you-fixtures'
import { SAVE_AFTER_MS } from './thank-you-save'

const PAST = '/assistant/meetings?when=past'
const FOLD = /^Thank-you email: Sample Logistics/

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW })
})

afterEach(async () => {
  closeCard()
  toast.dismiss()
  window.localStorage.clear()
  readAddedAgain()
  // The frames left over run out on this clock. One that is still waiting when it stops would hold
  // back every frame of the tests after it, and no card would leave.
  cleanup()
  await vi.advanceTimersByTimeAsync(1000)
})

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const part = (): HTMLElement | null => document.querySelector('[data-slot="thank-you"]')
const subject = (): HTMLElement => screen.getByRole('textbox', { name: 'Subject' })
const email = (): HTMLElement => screen.getByRole('textbox', { name: 'Email' })
const saves = (server: ThankYouServer): unknown[] => server.sent('PATCH').map((call) => call.body)

/** The part on its own, as Calendar's panel shows it. */
function show(server: ThankYouServer = thankYouServer()) {
  const shown = renderWithProviders(
    <ThankYouEmail of={{ meetingId: 'm1' }} companyName={LOGISTICS.name} level={3} />,
  )
  return { ...shown, server }
}

/** The part with its email there. */
async function opened(server?: ThankYouServer) {
  const shown = show(server)
  await screen.findByRole('textbox', { name: 'Email' })
  return shown
}

describe("on a held meeting's row", () => {
  it('is asked for once it is opened, and says who it is for, where it is from and what was left out', async () => {
    const server = thankYouServer()
    const { user } = renderWithProviders(<MeetingsPage />, { route: PAST })
    const fold = await screen.findByRole('button', { name: FOLD })
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(server.sent('GET')).toHaveLength(0)
    // The other meeting has no email, and its row looks as it did.
    expect(screen.queryByRole('button', { name: /^Thank-you email: Sample Health/ })).toBeNull()

    await user.click(fold)
    expect(await screen.findByRole('textbox', { name: 'Email' })).toHaveValue(BODY)
    expect(subject()).toHaveValue('Thank you for your time on Tuesday 17 November')
    expect(screen.getByText('To Jo Sample, Sample Logistics Pty Ltd')).toBeVisible()
    expect(screen.getByText('From your notes of the meeting on 17 Nov')).toBeVisible()
    expect(screen.getByText('Written by AI')).toBeVisible()
    expect(screen.getByText('Left out: money.')).toBeVisible()
    expect(screen.getByText('Check it, then send it from Outlook.')).toBeVisible()
    expect(server.sent('GET').map((call) => call.search.toString())).toEqual(['meeting_id=m1'])
    // It was here already, so nothing says that it came.
    expect(screen.queryByText('The thank-you email is ready.')).toBeNull()
  })

  it('shows nothing with the helper off, or for a no-show', async () => {
    thankYouServer({ draft: thankYou({ state: 'none' }) })
    renderWithProviders(<MeetingsPage />, { route: PAST })
    await screen.findByText(LOGISTICS.name)
    expect(screen.queryByRole('button', { name: FOLD })).toBeNull()
    for (const more of document.querySelectorAll('[data-slot="row-more"]')) {
      expect(more).toBeEmptyDOMElement()
    }
  })

  it('opens by itself for the top bar’s link, the newest meeting’s only, and takes the focus', async () => {
    thankYouServer({
      of: ['m3', 'm1'],
      meetings: [heldMeeting(LOGISTICS, 'm3'), heldMeeting(LOGISTICS, 'm1'), heldMeeting(HEALTH)],
    })
    const link = `${PAST}&q=${encodeURIComponent(LOGISTICS.name)}`
    const { user } = renderWithProviders(
      <>
        <Link to={link}>Open</Link>
        <MeetingsPage />
      </>,
      { route: PAST },
    )
    await screen.findAllByRole('button', { name: FOLD })
    expect(part()).toBeNull()

    await user.click(screen.getByRole('link', { name: 'Open' }))
    await screen.findByRole('textbox', { name: 'Email' })
    const open = screen
      .getAllByRole('button', { name: FOLD })
      .map((fold) => fold.getAttribute('aria-expanded'))
    expect(open).toEqual(['true', 'false'])
    await waitFor(() => {
      expect(screen.getByRole('region', { name: FOLD })).toHaveFocus()
    })

    // Closed by hand it stays closed, and the same link opens it again.
    await user.click(screen.getAllByRole('button', { name: FOLD })[0])
    await pass(SAVE_AFTER_MS)
    expect(part()).toBeNull()
    await user.click(screen.getByRole('link', { name: 'Open' }))
    expect(await screen.findByRole('textbox', { name: 'Email' })).toBeVisible()
  })

  it('stays closed for a search typed here', async () => {
    const server = thankYouServer()
    const { user } = renderWithProviders(<MeetingsPage />, { route: PAST })
    await screen.findByRole('button', { name: FOLD })
    await user.type(screen.getByRole('searchbox'), 'logistics')
    await waitFor(() => {
      expect(screen.queryByText(HEALTH.name)).toBeNull()
    })
    await pass(1_000)
    expect(screen.getByRole('button', { name: FOLD })).toHaveAttribute('aria-expanded', 'false')
    expect(server.sent('GET')).toHaveLength(0)
  })

  it('says so when it can’t be read, with Try again, and when it is gone', async () => {
    const server = thankYouServer({
      read: () => Response.json({ title: 'Something went wrong on our side' }, { status: 500 }),
    })
    const { user } = renderWithProviders(<MeetingsPage />, { route: PAST })
    await user.click(await screen.findByRole('button', { name: FOLD }))
    expect(await screen.findByText("The thank-you email couldn't be loaded.")).toBeVisible()
    server.read = null
    server.draft = thankYou({ state: 'none' })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(
      await screen.findByText('There is no thank-you email for this meeting now.'),
    ).toBeVisible()
  })
})

describe('while it is written', () => {
  it('shows AI at work, asks again every 2 seconds until it is ready, and then no more', async () => {
    const { server } = show(
      thankYouServer({ draft: beingWritten({ id: null, person_name: null }) }),
    )
    expect(
      await screen.findByText('Writing the thank-you email to Sample Logistics Pty Ltd'),
    ).toBeVisible()
    expect(screen.getByText('Reading the notes')).toBeVisible()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()

    server.draft = beingWritten({ stage: 1 })
    await pass(THANK_YOU_POLL_MS)
    expect(await screen.findByText('Writing the thank-you email to Jo Sample')).toBeVisible()
    expect(server.sent('GET')).toHaveLength(2)

    server.draft = thankYou()
    await pass(THANK_YOU_POLL_MS)
    expect(await screen.findByRole('textbox', { name: 'Email' })).toHaveValue(BODY)
    expect(screen.queryByText(/^Writing the thank-you email/)).toBeNull()
    // A screen reader hears that it came.
    expect(screen.getByText('The thank-you email is ready.')).toHaveAttribute('role', 'status')

    await pass(THANK_YOU_POLL_MS * 4)
    expect(server.sent('GET')).toHaveLength(3)
  })

  it('is there at once when it is opened from "Thank-you email ready" (T3-9)', async () => {
    const server = thankYouServer({ draft: beingWritten() })
    const { queryClient, unmount } = show(server)
    expect(await screen.findByText('Reading the notes')).toBeVisible()
    unmount()
    // As in the app, where an answer counts as fresh for a while.
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 15_000 } })
    server.draft = thankYou()
    const asked = server.sent('GET').length
    renderWithProviders(
      <ThankYouEmail of={{ meetingId: 'm1' }} companyName={LOGISTICS.name} level={3} />,
      { queryClient },
    )
    // Not 2 seconds later, as while it is open.
    await pass(THANK_YOU_POLL_MS / 4)
    expect(email()).toHaveValue(BODY)
    expect(server.sent('GET')).toHaveLength(asked + 1)
  })

  it('keeps the email from before on screen while newer notes go in', async () => {
    const { server } = await opened(
      thankYouServer({ draft: thankYou({ state: 'drafting', stage: 0 }) }),
    )
    expect(screen.getByText('Writing the thank-you email to Jo Sample')).toBeVisible()
    expect(screen.getByText(/^Your newest notes are going in/)).toBeVisible()
    expect(email()).toHaveValue(BODY)

    server.draft = thankYou({ body: 'Hi Jo,\n\nThank you. Two layouts are on their way.' })
    await pass(THANK_YOU_POLL_MS)
    await waitFor(() => {
      expect(email()).toHaveValue('Hi Jo,\n\nThank you. Two layouts are on their way.')
    })
  })

  it('says why it couldn’t be written, and Try again writes it once more', async () => {
    const why = "Claude was too busy, so the email wasn't written."
    const { user, server } = show(
      thankYouServer({
        draft: beingWritten({ state: 'failed', stage: 2, error: why, can_try_again: true }),
      }),
    )
    expect(await screen.findByText(why)).toBeVisible()
    expect(screen.queryByRole('textbox')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Writing the thank-you email to Jo Sample')).toBeVisible()
    expect(server.sent('POST').map((call) => call.path)).toEqual([
      `${THANK_YOU_PATH}/${thankYou().id ?? ''}/try-again`,
    ])
    // The button that had the focus is gone: the focus stays on the part.
    expect(part()).toHaveFocus()
    server.draft = thankYou()
    await pass(THANK_YOU_POLL_MS)
    expect(await screen.findByRole('textbox', { name: 'Email' })).toBeVisible()
  })

  it('has Try again only when the server allows it, and shows what is there when it refuses', async () => {
    const why = "Something went wrong on our side, so the email wasn't written."
    const failed = { state: 'failed', stage: 2, error: why } as const
    const first = show(thankYouServer({ draft: beingWritten(failed) }))
    expect(await screen.findByText(why)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
    first.unmount()

    const { user, server } = show(
      thankYouServer({
        draft: beingWritten({ ...failed, can_try_again: true }),
        again: () =>
          Response.json(
            {
              title: "This email can't be written again",
              status: 409,
              detail: 'It is here already, or it is being written now.',
              code: 'thank_you_no_retry',
            },
            { status: 409 },
          ),
      }),
    )
    const button = await screen.findByRole('button', { name: 'Try again' })
    server.draft = thankYou()
    await user.click(button)
    expect(await screen.findByText("This email can't be written again")).toBeVisible()
    expect(await screen.findByRole('textbox', { name: 'Email' })).toHaveValue(BODY)
  })

  it('has no AI mark when AI wrote none of it', async () => {
    await opened(thankYouServer({ draft: thankYou({ ai_written: false, left_out: null }) }))
    expect(screen.queryByText('Written by AI')).toBeNull()
    expect(screen.queryByText(/^Left out/)).toBeNull()
  })

  it('says above the email when the newest notes aren’t in it', async () => {
    const why = "Claude was too busy, so your newest notes aren't in it."
    await opened(thankYouServer({ draft: thankYou({ error: why, can_try_again: true }) }))
    expect(screen.getByText(why)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
    expect(email()).toHaveValue(BODY)
  })
})

describe('changing it', () => {
  it('saves by itself a moment after the last key, once, with only what changed', async () => {
    const { user, server } = await opened()
    await user.type(subject(), '!')
    await pass(SAVE_AFTER_MS / 2)
    await user.type(subject(), '!')
    expect(screen.getByText('Edited by you')).toBeVisible()
    expect(saves(server)).toEqual([])

    await pass(SAVE_AFTER_MS)
    expect(await screen.findByText('Saved.')).toBeVisible()
    expect(saves(server)).toEqual([{ subject: 'Thank you for your time on Tuesday 17 November!!' }])
    await pass(SAVE_AFTER_MS * 2)
    expect(saves(server)).toHaveLength(1)
    expect(screen.queryByText('Written by AI')).toBeNull()
  })

  it('saves as a box is left, and then shows what the server kept of it', async () => {
    const { user, server } = await opened()
    await user.clear(email())
    await user.type(email(), 'Hi Jo, write to me at sam@sample.example  ')
    await pass(SAVE_AFTER_MS)
    await waitFor(() => {
      expect(saves(server)).toHaveLength(1)
    })
    // Never under the cursor: the box still has what I typed.
    expect(email()).toHaveValue('Hi Jo, write to me at sam@sample.example  ')
    await user.tab()
    expect(email()).toHaveValue('Hi Jo, write to me at [email left out]')

    await user.type(email(), ' Thank you.')
    await user.click(subject())
    await waitFor(() => {
      expect(saves(server)).toEqual([
        { body: 'Hi Jo, write to me at sam@sample.example  ' },
        { body: 'Hi Jo, write to me at [email left out] Thank you.' },
      ])
    })
  })

  it('a failed save keeps my words and says why, and Try again saves them', async () => {
    const { user, server } = await opened(
      thankYouServer({
        save: () => Response.json({ title: 'Something went wrong on our side' }, { status: 500 }),
      }),
    )
    await user.type(subject(), ', Jo')
    await user.tab()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong on our side. Not saved yet. Try again.',
    )
    expect(subject()).toHaveValue('Thank you for your time on Tuesday 17 November, Jo')
    // It waits for me: it doesn't go on trying by itself.
    await pass(SAVE_AFTER_MS * 3)
    expect(saves(server)).toHaveLength(1)

    server.save = null
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Saved.')).toBeVisible()
    expect(server.draft.subject).toBe('Thank you for your time on Tuesday 17 November, Jo')
    expect(window.localStorage.getItem('meetings.thank-you-unsaved')).toBeNull()
  })

  it('words the server never got come back after a refresh, and are saved', async () => {
    const down = (): Response => Response.json({ title: 'Down' }, { status: 503 })
    const first = await opened(thankYouServer({ save: down }))
    await first.user.type(subject(), ', Jo')
    first.unmount()
    await pass(0)

    const { server } = await opened()
    expect(subject()).toHaveValue('Thank you for your time on Tuesday 17 November, Jo')
    await pass(SAVE_AFTER_MS)
    await waitFor(() => {
      expect(server.draft.subject).toBe('Thank you for your time on Tuesday 17 November, Jo')
    })
    expect(window.localStorage.getItem('meetings.thank-you-unsaved')).toBeNull()
  })

  it('a draft that comes while I type never takes my words, and mine go on top', async () => {
    const { user, server } = await opened(
      thankYouServer({ draft: thankYou({ state: 'drafting', stage: 1 }) }),
    )
    await pass(1_000)
    await user.type(email(), ' PS: lovely office.')
    server.draft = thankYou({ subject: 'Thank you, Jo', body: 'Hi Jo,\n\nThe newer draft.' })
    await pass(THANK_YOU_POLL_MS - 1_000)
    // The box I am in keeps my words. The other one follows.
    await waitFor(() => {
      expect(subject()).toHaveValue('Thank you, Jo')
    })
    expect(email()).toHaveValue(`${BODY} PS: lovely office.`)
    await pass(SAVE_AFTER_MS)
    await waitFor(() => {
      expect(server.draft.body).toBe(`${BODY} PS: lovely office.`)
    })
    expect(server.draft.subject).toBe('Thank you, Jo')
  })

  it('goes on with what I typed during a save, one save at a time', async () => {
    const waiting: (() => void)[] = []
    const { user, server } = await opened(
      thankYouServer({
        save: (words) =>
          new Promise((resolve) => {
            waiting.push(() => resolve(Response.json(server.keep(words))))
          }),
      }),
    )
    await user.type(subject(), ' 1')
    await pass(SAVE_AFTER_MS)
    await user.type(subject(), '2')
    await pass(SAVE_AFTER_MS)
    expect(saves(server)).toHaveLength(1)
    expect(screen.getByText('Saving.')).toBeVisible()

    await act(async () => {
      waiting[0]()
      await vi.advanceTimersByTimeAsync(0)
    })
    await waitFor(() => {
      expect(saves(server)).toHaveLength(2)
    })
    expect(subject()).toHaveValue('Thank you for your time on Tuesday 17 November 12')
    await act(async () => {
      waiting[1]()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(await screen.findByText('Saved.')).toBeVisible()
    expect(server.draft.subject).toBe('Thank you for your time on Tuesday 17 November 12')
  })

  it('a box left empty gets its last words back, and nothing is sent', async () => {
    const { user, server } = await opened()
    await user.clear(email())
    await pass(SAVE_AFTER_MS * 2)
    expect(email()).toHaveValue('')
    await user.tab()
    expect(email()).toHaveValue(BODY)
    expect(screen.getByText("It can't be empty, so the last words are back.")).toBeVisible()
    await pass(SAVE_AFTER_MS)
    expect(saves(server)).toEqual([])
  })

  it('says when it is too long, and saves it once it fits', async () => {
    const { user, server } = await opened()
    await user.click(subject())
    await user.paste(' and more'.repeat(20))
    expect(screen.getByText('Too long: 226 of 200 characters.')).toBeVisible()
    expect(subject()).toHaveAttribute('aria-invalid', 'true')
    await pass(SAVE_AFTER_MS * 2)
    await user.tab()
    expect(saves(server)).toEqual([])
    await user.clear(subject())
    await user.type(subject(), 'Thank you, Jo')
    await user.tab()
    await waitFor(() => {
      expect(saves(server)).toEqual([{ subject: 'Thank you, Jo' }])
    })
  })

  it('saves as the email goes from the screen, and says in a toast when that failed', async () => {
    const first = await opened()
    await first.user.type(subject(), ', Jo')
    first.unmount()
    await waitFor(() => {
      expect(saves(first.server)).toHaveLength(1)
    })

    const { user, server, rerender } = await opened(
      thankYouServer({
        save: () => Response.json({ title: 'Something went wrong on our side' }, { status: 500 }),
      }),
    )
    await user.type(subject(), ', Jo')
    rerender(<p>Another page</p>)
    expect(await screen.findByText("Your change to the thank-you email wasn't saved")).toBeVisible()
    expect(screen.getByText(/Your words are kept in this browser/)).toBeVisible()
    expect(saves(server)).toHaveLength(1)
  })
})

describe('its two buttons', () => {
  it('"Copy the email" copies it as it stands, changed words too, and no address', async () => {
    const { user } = await opened()
    await user.type(email(), ' PS: lovely office.')
    await user.click(screen.getByRole('button', { name: 'Copy the email' }))
    expect(await navigator.clipboard.readText()).toBe(`${BODY} PS: lovely office.`)
    expect(part()).not.toHaveTextContent('@')
  })

  it('"Make it a task" opens the Assistant’s card with the email, for today', async () => {
    const { user, server } = await opened()
    await user.type(email(), ' PS: lovely office.')
    await user.click(screen.getByRole('button', { name: 'Make it a task' }))
    const card = openedCard()
    expect(card).toMatchObject({
      kind: 'draft',
      draft: {
        action: 'task',
        kind: 'email',
        subject: 'Thank you for your time on Tuesday 17 November',
        body: `${BODY} PS: lovely office.`,
        due: '2026-11-18',
        company: { found: { key: LOGISTICS.key, name: LOGISTICS.name } },
      },
    })
    // Nothing has gone anywhere: the card asks first.
    expect(server.calls.some((call) => call.path.includes('/assistant/'))).toBe(false)
  })

  it('says "Task added" with its day in place of the button, once HubSpot has it, and after a reload (T2-11)', async () => {
    const server = thankYouServer()
    const page = (
      <>
        <ThankYouEmail of={{ meetingId: 'm1' }} companyName={LOGISTICS.name} level={3} />
        <CardHost times={{ guard: 0, preview: 0 }} />
      </>
    )
    const { user, unmount } = renderWithProviders(page)
    await user.click(await screen.findByRole('button', { name: 'Make it a task' }))
    // A task for me, and nothing here looks like sending the email.
    const card = await screen.findByRole('dialog', {
      name: 'Add a task for you: Thank you for your time on Tuesday 17 November, due Wed 18 Nov.',
    })
    const when = within(card).getByRole('textbox', { name: 'When' })
    await user.clear(when)
    await user.type(when, '19 nov')
    await user.click(within(card).getByRole('button', { name: 'Add task' }))

    // In the 5 seconds nothing is added yet, and Undo is still there.
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeVisible()
    const button = await screen.findByRole('button', { name: 'Make it a task' })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
    await pass(HOLD_MS)
    const added = await screen.findByText('Task added, due Thu 19 Nov')
    expect(added).toBeVisible()
    expect(server.calls.filter((call) => call.path === API.tasks)[0]?.body).toMatchObject({
      due: '2026-11-19',
    })
    expect(screen.queryByRole('button', { name: 'Make it a task' })).toBeNull()
    // The focus that the button had stays in its place.
    expect(added.parentElement).toHaveFocus()

    unmount()
    readAddedAgain()
    renderWithProviders(page)
    expect(await screen.findByText('Task added, due Thu 19 Nov')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Make it a task' })).toBeNull()
  }, 20_000)
})

describe('who may', () => {
  it('a Viewer reads it and can copy it: nothing to type in, no task and no Try again', async () => {
    const server = thankYouServer({
      role: 'viewer',
      draft: thankYou({ error: 'Something went wrong on our side.', can_try_again: true }),
    })
    show(server)
    expect(await screen.findByText('Thank you for your time today.')).toBeVisible()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Copy the email',
    ])
  })

  it('without the Meetings tick nothing is asked, and nothing shows', async () => {
    const { server, container } = show(thankYouServer({ features: ['companies.companies'] }))
    await waitFor(() => {
      expect(server.calls.some((call) => call.path === '/api/v1/auth/me')).toBe(true)
    })
    await pass(500)
    expect(server.sent('GET')).toHaveLength(0)
    expect(within(container).queryByRole('heading')).toBeNull()
  })
})
