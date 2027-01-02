/**
 * Client meetings on the Calendar look (PLAN-V41 T2-2, choices 11 to 13), against a fake backend,
 * at a laptop's width. It is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * - **One meeting, one box:** joined with Outlook's, and drawn from our own copy when Outlook
 *   doesn't have it. It says its step in words, and its card has its next step.
 * - **Each state of its own:** Outlook not connected, sign in again, Contour's Microsoft app not
 *   there yet, Outlook not answering, our own read failing, Meetings off, a Viewer, an account with
 *   no HubSpot user, and someone without the Meetings tick (the rest of theirs is in
 *   `index.test.tsx`).
 * - **Sync** asks Outlook and HubSpot, each for who may.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import {
  browserIn,
  calendarServer,
  CONNECTION_PATH,
  MEETINGS_SYNC_PATH,
  outlookDown,
  RANGE_PATH,
  refused,
  sentTo,
  WEEK_PATH,
  WITH_MEETINGS,
  type CalendarServerOptions,
} from './fake-server'
import { MELBOURNE, NOT_CONNECTED, noWeek, NOW, OFF, PERTH, weekOut } from './fixtures'
import {
  clientMeeting,
  HEALTH_CANCELLED,
  LOGISTICS_WEDNESDAY,
  NOT_LINKED,
  TEAM_WEDNESDAY,
} from './fixtures-meetings'
import { noMeetings } from './fixtures-summary'
import CalendarPage from './index'

const LOGISTICS_LINE =
  'Sample Logistics growth plans, Wednesday 9 December, 2:00 to 3:00 pm, Teams, Client meeting with Sample Logistics, To prepare'

function open(options: CalendarServerOptions = {}, path = '/calendar') {
  const server = calendarServer({ features: WITH_MEETINGS, ...options })
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router, server }
}

const logistics = (): Promise<HTMLElement> => screen.findByRole('button', { name: LOGISTICS_LINE })
const line = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="calendar-line"]')
const lines = (): string[] =>
  [...document.querySelectorAll('[data-slot="calendar-line"]')].map((one) => one.textContent)
const buttonNames = (): (string | null)[] =>
  within(document.querySelector('header') ?? document.body)
    .queryAllByRole('button')
    .map((button) => button.textContent)
const boxes = (): string[] =>
  [...document.querySelectorAll('[data-calendar-event]')].map(
    (box) => box.getAttribute('aria-label')?.split(',')[0] ?? '',
  )

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
})

afterEach(() => {
  window.localStorage.clear()
  toast.dismiss()
})

describe('one meeting, one box', () => {
  it('shows each once, with its company and its step, among Outlook’s events', async () => {
    open()
    const box = await logistics()
    expect(box).toHaveTextContent('Sample Logistics')
    expect(box).toHaveTextContent('To prepare')
    expect(boxes()).toEqual([
      'Site visit day',
      'Team stand-up',
      'Lease dates',
      'Sample Health site meeting',
      'Northwind fit-out meeting',
      'Design review',
      'Call back Sample Logistics Pty Ltd',
      'Lunch with Pat Sample',
      'Sample Logistics growth plans',
      'Test fit for Sample Labs',
      'Focus time',
    ])
    // The one booked here is Outlook's event, with our step on it.
    expect(
      screen.getByRole('button', {
        name: 'Northwind fit-out meeting, Tuesday 8 December, 10:00 to 11:00 am, Level 3, 1 Sample Street, Booked here for Northwind, Ready',
      }),
    ).toHaveAttribute('data-step', 'ready')
    // Never told by colour alone: another event has no step and no client's bar.
    expect(screen.getByRole('button', { name: /^Team stand-up/ })).not.toHaveAttribute('data-step')
  })

  it('waits for both, so the days fill once', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((done) => {
      release = done
    })
    open({
      routes: async (call) => {
        if (call.path === RANGE_PATH) await held
        return undefined
      },
    })
    await waitFor(() => {
      expect(screen.getByText('Checked 10:15 am')).toBeInTheDocument()
    })
    expect(document.querySelector('[data-slot="week-grid"]')).toHaveAttribute('aria-busy', 'true')
    expect(boxes()).toEqual([])
    release?.()
    await logistics()
    expect(boxes()).toHaveLength(11)
  })

  it('a client meeting’s card says what it is, and has its next step and Open', async () => {
    const { user } = open()
    await user.click(await logistics())
    const card = await screen.findByRole('dialog')
    expect(card).toHaveTextContent('Sample Logistics growth plans')
    expect(card).toHaveTextContent('Wednesday 9 December, 2:00 to 3:00 pm')
    expect(card).toHaveTextContent("To prepare. Its pre-read isn't started.")
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Draft it: Sample Logistics growth plans'])
    expect(within(card).getByRole('link')).toHaveAttribute(
      'href',
      '/calendar?meeting=meeting%3A9005',
    )
  })

  it('its card opens with nothing over it, and one Escape closes it', async () => {
    const { user } = open()
    const box = await logistics()
    box.focus()
    await user.keyboard('{Enter}')
    // The card itself has the focus, not "Draft it", whose tooltip would open and take the Escape.
    const card = await screen.findByRole('dialog', { name: 'Sample Logistics growth plans' })
    expect(card).toHaveFocus()
    expect(screen.queryByRole('tooltip')).toBeNull()
    // It is there for someone who goes to the button.
    await user.tab()
    expect(within(card).getByRole('button', { name: /^Draft it/ })).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toBeInTheDocument()
    await user.keyboard('{Escape}{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await user.keyboard('{Enter}')
    expect(await screen.findByRole('dialog')).toHaveFocus()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(box).toHaveFocus()
  })

  it('a cancelled one isn’t drawn, and a teammate’s only shows for the team', async () => {
    open({ meetings: [HEALTH_CANCELLED, TEAM_WEDNESDAY, LOGISTICS_WEDNESDAY] })
    await logistics()
    expect(boxes()).not.toContain('Second site meeting')
    expect(boxes()).not.toContain('Sample Health kick-off')
  })
})

describe('without Outlook', () => {
  it('not connected: client meetings, one line, and Connect Outlook for the button', async () => {
    const { user, router, server } = open({
      week: noWeek('not_connected'),
      connection: NOT_CONNECTED,
    })
    await logistics()
    expect(line()).toHaveTextContent('Connect Outlook to see the rest of your week.')
    expect(buttonNames()).toEqual(['Summary', 'Connect Outlook'])
    expect(boxes()).toEqual([
      'Lease dates',
      'Sample Health site meeting',
      'Northwind fit-out meeting',
      'Sample Logistics growth plans',
      'Test fit for Sample Labs',
    ])
    // N has nothing to open, and the line says "your month" in Month.
    await user.keyboard('n')
    expect(router.state.location.search).toBe('')
    await user.keyboard('m')
    await waitFor(() => {
      expect(line()).toHaveTextContent('Connect Outlook to see the rest of your month.')
    })
    // Sync reads HubSpot's meetings, and leaves Outlook alone.
    const before = sentTo(server, 'GET', WEEK_PATH).length
    await user.click(screen.getByRole('button', { name: 'Sync' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', MEETINGS_SYNC_PATH)).toHaveLength(1)
    })
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(before)
  })

  it('a week with nothing says so of client meetings, not of Outlook', async () => {
    open({ week: noWeek('not_connected'), meetings: [] })
    expect(await screen.findByText('No client meetings this week.')).toBeInTheDocument()
    expect(screen.queryByText('Nothing in your Outlook this week.')).toBeNull()
  })

  it('sign in again: the same, with why', async () => {
    open({ week: noWeek('reconnect') })
    await logistics()
    expect(line()).toHaveTextContent(
      'Microsoft no longer accepts the saved sign-in. Connect Outlook to see the rest of your week.',
    )
    expect(buttonNames()).toEqual(['Summary', 'Connect Outlook'])
  })

  it('Contour’s Microsoft app isn’t there yet: the page works, with no button', async () => {
    open({ week: noWeek('off'), connection: OFF })
    await logistics()
    expect(line()).toHaveTextContent(
      "Only client meetings show here until an admin adds Contour's Microsoft app.",
    )
    expect(buttonNames()).toEqual(['Summary'])
    expect(screen.queryByRole('button', { name: /^(Connect|Book)\b/ })).toBeNull()
    expect(screen.queryByText("Calendar isn't set up yet.")).toBeNull()
  })

  it('a Viewer sees the meetings, is told who to ask, and gets no button', async () => {
    const { user, server } = open({ role: 'viewer', week: noWeek('not_connected') })
    await user.click(await logistics())
    // One plain line, which doesn't tell them to do what they can't.
    expect(lines()).toEqual([
      'Viewers can look but not change things. Ask Pat Sample if you need more.',
    ])
    expect(screen.queryByText(/Connect/)).toBeNull()
    expect(buttonNames()).toEqual(['Summary'])
    // Nothing to draft for them, and the meeting still opens.
    const card = await screen.findByRole('dialog')
    expect(within(card).queryByRole('button')).toBeNull()
    expect(within(card).getByRole('link')).toHaveTextContent('Open')
    // No Outlook, and no asking HubSpot: there is nothing to sync.
    expect(screen.queryByRole('button', { name: 'Sync' })).toBeNull()
    expect(sentTo(server, 'POST', MEETINGS_SYNC_PATH)).toHaveLength(0)
  })

  it.each(['not_connected', 'reconnect'] as const)(
    'a Viewer with nothing here isn’t told to connect Outlook either: %s',
    async (state) => {
      open({ role: 'viewer', features: ['calendar.book'], week: noWeek(state) })
      expect(
        await screen.findByRole('heading', { level: 2, name: 'Nothing to show yet.' }),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          'Viewers can look but not change things. Ask Pat Sample if you need more.',
        ),
      ).toBeInTheDocument()
      expect(screen.queryByText(/Connect|Sign in/)).toBeNull()
      expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull()
    },
  )

  describe('an account with no HubSpot user', () => {
    const unlinked: CalendarServerOptions = {
      meetings: [],
      range: (_, answer) => ({ ...answer, linked: false, sentence: NOT_LINKED }),
    }

    it('is told why there are no client meetings, never that there are none', async () => {
      open({ ...unlinked, week: noWeek('not_connected') })
      expect(await screen.findByText('No client meetings to show yet.')).toBeInTheDocument()
      expect(lines()).toEqual(['Connect Outlook to see the rest of your week.', NOT_LINKED])
      expect(screen.queryByText('No client meetings this week.')).toBeNull()
    })

    it('still has its own Outlook events', async () => {
      open(unlinked)
      expect(await screen.findByRole('button', { name: /^Team stand-up/ })).toBeInTheDocument()
      expect(lines()).toEqual([NOT_LINKED])
    })

    it('hears the same from Summary', async () => {
      const { user } = open({
        ...unlinked,
        week: noWeek('not_connected'),
        summary: (monday) => noMeetings(monday),
      })
      await screen.findByText(NOT_LINKED)
      await user.click(screen.getByRole('button', { name: 'Summary' }))
      // Its code is fetched as it opens.
      const box = await screen.findByRole(
        'dialog',
        { name: 'Your week, 7 to 13 Dec' },
        { timeout: 5_000 },
      )
      expect(
        await within(box).findByRole('heading', { name: 'No client meetings to show yet.' }),
      ).toBeInTheDocument()
      expect(within(box).getByText(NOT_LINKED)).toBeInTheDocument()
      expect(within(box).queryByText(/nothing to sum up/)).toBeNull()
    })
  })

  it('a Viewer with Outlook syncs Outlook only', async () => {
    const { user, server } = open({ role: 'viewer' })
    await logistics()
    await user.click(screen.getByRole('button', { name: 'Sync' }))
    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(2)
    })
    expect(sentTo(server, 'POST', MEETINGS_SYNC_PATH)).toHaveLength(0)
  })

  it('says whose clock it is when it isn’t this browser’s', async () => {
    browserIn(PERTH)
    open({ week: noWeek('not_connected'), connection: NOT_CONNECTED })
    await logistics()
    expect(document.querySelector('[data-slot="zone-note"]')).toHaveTextContent(
      'Times are in Melbourne time (AEDT).',
    )
  })
})

describe('when a read fails', () => {
  it('Outlook didn’t answer: client meetings show, and Try again brings the rest', async () => {
    const { user, server } = open({ week: () => outlookDown() })
    await logistics()
    expect(line()).toHaveTextContent("Outlook didn't answer, so only client meetings show.")
    expect(boxes()).not.toContain('Team stand-up')
    // Booking is still there: the card says what Outlook says.
    expect(buttonNames()).toEqual(['Summary', 'Book a meetingN'])

    server.set({ week: weekOut() })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: /^Team stand-up/ })).toBeInTheDocument()
    expect(line()).toBeNull()
  })

  it('our own read failed: Outlook’s events show, and Try again brings the rest', async () => {
    const { user, server } = open({
      range: () => refused(500, 'server_error', 'Something went wrong', 'Try again.'),
    })
    expect(await screen.findByRole('button', { name: /^Team stand-up/ })).toBeInTheDocument()
    await waitFor(
      () => {
        expect(line()).toHaveTextContent(
          "Your client meetings couldn't be loaded, so only Outlook's events show.",
        )
      },
      { timeout: 10_000 },
    )
    server.set({ range: undefined })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await logistics()
    expect(line()).toBeNull()
  }, 20_000)

  it('both failed: one message with Try again, and the days’ buttons stay', async () => {
    const { user, server } = open({
      week: () => outlookDown(),
      range: () => refused(500, 'server_error', 'Something went wrong', 'Try again.'),
    })
    expect(
      await screen.findByText("Your week couldn't be loaded.", undefined, { timeout: 10_000 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next week' })).toBeEnabled()
    server.set({ week: weekOut(), range: undefined })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await logistics()
    expect(await screen.findByRole('button', { name: /^Team stand-up/ })).toBeInTheDocument()
  }, 20_000)

  it('Meetings are turned off: the page is as it is without the tick', async () => {
    const off = () =>
      refused(409, 'meeting_forms_off', 'Meetings are off', 'An admin turns them on in Settings.')
    const { server } = open({ range: off })
    expect(await screen.findByRole('button', { name: /^Team stand-up/ })).toBeInTheDocument()
    expect(line()).toBeNull()
    expect(sentTo(server, 'GET', RANGE_PATH)).toHaveLength(1)
  })

  it('Meetings are turned off while the page is open: the same, from the next answer on', async () => {
    const { server } = open()
    await logistics()
    expect(screen.getByRole('radio', { name: 'Table' })).toBeInTheDocument()
    server.set({ range: () => refused(409, 'meeting_forms_off', 'Meetings are off', 'Off.') })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000)
    })
    await waitFor(() => {
      expect(screen.queryByRole('radio', { name: 'Table' })).toBeNull()
    })
    expect(screen.getByRole('button', { name: /^Team stand-up/ })).toBeInTheDocument()
  })

  it('Meetings are turned off and Outlook isn’t connected: the Connect prompt', async () => {
    open({
      week: noWeek('not_connected'),
      range: () => refused(409, 'meeting_forms_off', 'Meetings are off', 'Turned off.'),
    })
    expect(
      await screen.findByRole('heading', {
        name: 'Connect your Outlook calendar to see your week here.',
      }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next week' })).toBeNull()
    // The prompt's own button is the only Navy one.
    expect(screen.getAllByRole('button', { name: /Connect/ })).toHaveLength(1)
  })
})

describe('Sync', () => {
  it('asks Outlook for these days and HubSpot for its meetings', async () => {
    const { user, server } = open({
      routes: (call) =>
        call.path === MEETINGS_SYNC_PATH
          ? Response.json({ started: true }, { status: 202 })
          : undefined,
    })
    await logistics()
    await user.click(screen.getByRole('button', { name: 'Sync' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', MEETINGS_SYNC_PATH)).toHaveLength(1)
    })
    expect(sentTo(server, 'GET', WEEK_PATH).map(({ search }) => search.toString())).toEqual([
      '',
      'fresh=true',
    ])
  })

  it('is busy while a read of HubSpot runs, and keeps the focus', async () => {
    const { user, server } = open({ range: (_, answer) => ({ ...answer, syncing: true }) })
    await logistics()
    const sync = screen.getByRole('button', { name: 'Syncing' })
    expect(sync).toHaveAttribute('aria-disabled', 'true')
    sync.focus()
    await user.keyboard('{Enter}')
    expect(sentTo(server, 'POST', MEETINGS_SYNC_PATH)).toHaveLength(0)
    server.set({ range: undefined })
    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: 'Sync' })).not.toHaveAttribute('aria-disabled')
      },
      { timeout: 5_000 },
    )
    expect(document.activeElement).toBe(sync)
  }, 15_000)
})

it('asks for nothing it may not: no connection read from here, and no range without the tick', async () => {
  const { server } = open({ features: ['calendar.book'] })
  expect(await screen.findByRole('button', { name: /^Team stand-up/ })).toBeInTheDocument()
  expect(sentTo(server, 'GET', CONNECTION_PATH)).toHaveLength(0)
  expect(sentTo(server, 'GET', RANGE_PATH)).toHaveLength(0)
})

it('a meeting Outlook has under another company’s words still shows who it is with', async () => {
  open({
    meetings: [clientMeeting({ key: 'meeting:9050', company_name: null, title: 'Site questions' })],
  })
  expect(
    await screen.findByRole('button', {
      name: 'Site questions, Wednesday 9 December, 2:00 to 3:00 pm, Teams, Client meeting, To prepare',
    }),
  ).toHaveTextContent('Site questions')
})
