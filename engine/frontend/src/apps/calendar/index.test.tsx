/**
 * The Calendar tab (PLAN-V35 T6-9, choices 44 and 47), against a fake backend that answers as the
 * routes do (`fake-server.ts`), at a laptop's width and a phone's. It is Tuesday 8 December 2026,
 * 10:15 am in Melbourne.
 *
 * - every state: loading (the grid's own shape, the same box before and after), a week with
 *   events, an empty week, not connected, sign in again, off, Outlook not answering (Try again),
 *   and no access;
 * - the week view: today, the time now, all-day, tentative, free and "Booked here" events,
 *   overlapping events side by side, the working hours, and the time zone's note;
 * - Previous week, Next week and This week, kept in the address;
 * - a week left open past Sunday night: today's own week is asked for;
 * - the keyboard: J and K between events, and an event's card;
 * - a phone: a list a day, with every word on screen.
 *
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import {
  calendarServer,
  CONNECTION_PATH,
  outlookDown,
  sentTo,
  START_PATH,
  WEEK_PATH,
  type CalendarServer,
} from './fake-server'
import {
  DESIGN_REVIEW,
  event,
  EVENTS,
  LAST_MONDAY,
  MELBOURNE,
  MICROSOFT_ADDRESS,
  NEXT_MONDAY,
  NORTHWIND,
  noWeek,
  NOW,
  PERTH,
  SERVER_WORDS,
  THIS_MONDAY,
  weekOut,
} from './fixtures'
import CalendarPage from './index'
import { connectingDone, outside } from './use-connect'

const NORTHWIND_LINE =
  'Northwind fit-out meeting, Tuesday 8 December, 10:00 to 11:00 am, Level 3, 1 Sample Street, Booked here for Northwind'

/**
 * The browser's own time zone, for the tests that need one. The real formatter's prototype is
 * kept from before the fake clock starts: the fake clock puts its own `Intl` in place, and its
 * formatters are still the real ones underneath.
 */
const realFormat = Intl.DateTimeFormat.prototype
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own formatter
const realOptions = realFormat.resolvedOptions

function browserIn(zone: string): void {
  vi.spyOn(realFormat, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...realOptions.call(this), timeZone: zone }
  })
}

function renderCalendar(path = '/calendar') {
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

const grid = (): HTMLElement => {
  const box = document.querySelector<HTMLElement>('[data-slot="week-grid"]')
  if (!box) throw new Error('No week grid')
  return box
}

/** The events on the grid, by their one-line names, in the order Tab reaches them. */
const eventNames = (): string[] =>
  [...document.querySelectorAll('[data-calendar-event]')].map(
    (button) => button.getAttribute('aria-label') ?? '',
  )

async function weekShown(): Promise<HTMLElement> {
  return screen.findByRole('button', { name: NORTHWIND_LINE })
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  connectingDone()
})

afterEach(() => {
  connectingDone()
  // A toast from one test must not be read by the next.
  toast.dismiss()
})

describe('the Calendar tab on a laptop', () => {
  beforeEach(() => {
    asLaptop()
  })

  it('shows the week with its events, today and the time now', async () => {
    const server = calendarServer()
    renderCalendar()

    expect(await screen.findByRole('heading', { level: 1, name: 'Calendar' })).toBeInTheDocument()
    await weekShown()
    expect(screen.getByRole('heading', { level: 2, name: '7 to 13 December 2026' })).toBeVisible()
    expect(grid()).toHaveAccessibleName('Week of 7 to 13 December 2026, hour by hour')
    expect(grid()).not.toHaveAttribute('aria-busy')

    // Every event, a day at a time: the all-day one first, as it sits at the top.
    expect(eventNames()).toEqual([
      'Site visit day, All day, Friday 11 December',
      'Team stand-up, Monday 7 December, 9:00 to 9:30 am',
      NORTHWIND_LINE,
      'Design review, Tuesday 8 December, 10:30 to 11:30 am',
      'Call back Sample Logistics Pty Ltd, Tuesday 8 December, 3:00 to 3:30 pm',
      'Lunch with Pat Sample, Wednesday 9 December, 12:30 to 1:30 pm, Tentative',
      'Focus time, Thursday 10 December, 2:00 to 3:00 pm, Free',
    ])

    // Today is Tuesday the 8th: its date is marked, in words too, and the line is at 10:15 am.
    const marked = [...document.querySelectorAll('[data-today]')]
    expect(marked.map((node) => node.textContent)).toEqual(['8'])
    expect(
      screen.getByRole('heading', { level: 3, name: 'Tuesday 8 December, today' }),
    ).toBeVisible()
    const line = document.querySelector<HTMLElement>('[data-slot="now-line"]')
    expect(line?.closest('[data-day]')).toHaveAttribute('data-day', '2026-12-08')
    expect(line?.style.top).toBe('492px')

    // One read of the week, with no day: the server says which week this is.
    expect(sentTo(server, 'GET', WEEK_PATH).map((call) => call.search.toString())).toEqual([''])
  })

  it('marks a client meeting booked here, a tentative event and a free one, each in words', async () => {
    calendarServer()
    renderCalendar()

    const booked = await weekShown()
    expect(booked).toHaveAttribute('data-booked')
    // On its box: its name, then the client.
    expect(within(booked).getByText('Northwind')).toBeInTheDocument()
    expect(document.querySelectorAll('[data-booked]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-tentative]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-free]')).toHaveLength(1)

    // Under the week: what each mark means, only for the marks this week has.
    expect([...document.querySelectorAll('[data-mark]')].map((node) => node.textContent)).toEqual([
      'Booked here: A client meeting booked in Contour.',
      'Tentative: Not confirmed yet in Outlook.',
      'Free: Outlook shows this time as free.',
    ])
  })

  it('leaves out the marks a week does not have', async () => {
    calendarServer({ week: weekOut([DESIGN_REVIEW]) })
    renderCalendar()

    await screen.findByRole('button', { name: /^Design review/ })
    expect(document.querySelectorAll('[data-mark]')).toHaveLength(0)
  })

  it('puts two events at the same time side by side, and an all-day event at the top', async () => {
    calendarServer()
    renderCalendar()

    const northwind = (await weekShown()).closest('li') as HTMLElement
    const review = screen
      .getByRole('button', { name: /^Design review/ })
      .closest('li') as HTMLElement
    expect([northwind.style.left, northwind.style.width]).toEqual(['0%', '50%'])
    expect([review.style.left, review.style.width]).toEqual(['50%', '50%'])
    // 10:00 am is 480px down (48px an hour), and an hour is 48px tall.
    expect([northwind.style.top, northwind.style.height]).toEqual(['480px', '48px'])
    // An event on its own has the whole column.
    const standUp = screen.getByRole('button', { name: /^Team stand-up/ }).closest('li')
    expect(standUp?.style.width).toBe('100%')

    const allDay = screen.getByRole('list', { name: 'All day' })
    const bar = within(allDay)
      .getByRole('button', { name: /^Site visit day/ })
      .closest('li')
    // Friday is the fifth day.
    expect(bar?.style.gridColumn).toBe('5 / span 1')
  })

  it('shades the hours outside the working day, and the weekend', async () => {
    calendarServer({ week: weekOut(EVENTS, { day_start: '08:30', day_end: '17:30' }) })
    renderCalendar()
    await weekShown()

    const monday = document.querySelector('[data-day="2026-12-07"]') as HTMLElement
    const shades = [...monday.querySelectorAll<HTMLElement>('[data-slot="outside-hours"]')]
    // Before 8:30 am (408px) and after 5:30 pm (840px).
    expect(shades.map((shade) => [shade.style.height, shade.style.top])).toEqual([
      ['408px', ''],
      ['', '840px'],
    ])
    const saturday = document.querySelector('[data-day="2026-12-12"]') as HTMLElement
    expect(saturday.querySelectorAll('[data-slot="outside-hours"]')).toHaveLength(1)
  })

  it('keeps the same box while the week loads: its shape first, grey after a moment, then the events', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const real = weekOut()
    calendarServer()
    const fetchNow = globalThis.fetch
    vi.stubGlobal('fetch', async (request: Request) => {
      if (new URL(request.url).pathname === WEEK_PATH) await held
      return fetchNow(request)
    })
    renderCalendar()

    const before = await waitFor(grid)
    expect(before).toHaveAttribute('aria-busy', 'true')
    expect(within(before).getByRole('status')).toHaveTextContent('Loading your week.')
    // The week's own shape, from the clock here: its heading and seven days.
    expect(screen.getByRole('heading', { level: 2, name: '7 to 13 December 2026' })).toBeVisible()
    expect(within(before).getAllByRole('heading', { level: 3 })).toHaveLength(7)
    expect(document.querySelectorAll('[data-calendar-event]')).toHaveLength(0)
    // Nothing grey for a quick answer; still blocks after 200 ms.
    expect(document.querySelectorAll('[data-slot="pending-block"]')).toHaveLength(0)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250)
    })
    expect(document.querySelectorAll('[data-slot="pending-block"]').length).toBeGreaterThan(0)
    expect(document.querySelector('[data-slot="pending-block"]')?.className).not.toMatch(
      /pulse|spin|shimmer/,
    )

    release?.()
    await weekShown()
    // The same box, not a new one: nothing on the page moved.
    expect(grid()).toBe(before)
    expect(grid()).not.toHaveAttribute('aria-busy')
    expect(document.querySelectorAll('[data-slot="pending-block"]')).toHaveLength(0)
    expect(real.events).toHaveLength(document.querySelectorAll('[data-calendar-event]').length)
  })

  it('says so when the week has nothing in it, and keeps the grid', async () => {
    calendarServer({ week: weekOut([]) })
    renderCalendar()

    expect(await screen.findByText('Nothing in your Outlook this week.')).toBeInTheDocument()
    expect(grid()).toBeInTheDocument()
    expect(document.querySelectorAll('[data-calendar-event]')).toHaveLength(0)
  })

  it('asks someone not connected to connect, and sends them to Microsoft only', async () => {
    const server = calendarServer({ week: noWeek('not_connected') })
    const go = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
    const { user } = renderCalendar()

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Connect your Outlook calendar to see your week here.',
      }),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-slot="week-grid"]')).toBeNull()
    const connect = screen.getByRole('button', { name: 'Connect Outlook calendar' })
    await user.click(connect)

    await waitFor(() => {
      expect(go).toHaveBeenCalledWith(MICROSOFT_ADDRESS)
    })
    expect(sentTo(server, 'POST', START_PATH)).toHaveLength(1)
    // Busy until the page is left: a second press starts nothing.
    const busy = screen.getByRole('button', { name: 'Opening Microsoft' })
    expect(busy).toBeDisabled()
    await user.click(busy)
    expect(sentTo(server, 'POST', START_PATH)).toHaveLength(1)
  })

  it.each([
    ['another site', 'https://login.microsoftonline.com.example.test/authorize'],
    ['plain http', 'http://login.microsoftonline.com/sample/oauth2/v2.0/authorize'],
    ['a script', 'javascript:alert(1)'],
    ['nothing', ''],
  ])('never opens %s as Microsoft’s sign-in', async (_, address) => {
    calendarServer({
      week: noWeek('not_connected'),
      start: () => Response.json({ address }),
    })
    const go = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
    const { user } = renderCalendar()

    await user.click(await screen.findByRole('button', { name: 'Connect Outlook calendar' }))

    expect(await screen.findByText("Microsoft's sign-in couldn't be opened")).toBeInTheDocument()
    expect(screen.getByText('Nothing was connected. Tell an admin.')).toBeInTheDocument()
    expect(go).not.toHaveBeenCalled()
    // The button works again.
    expect(screen.getByRole('button', { name: 'Connect Outlook calendar' })).toBeEnabled()
  })

  it('says the server’s words when connecting is refused', async () => {
    calendarServer({
      week: noWeek('not_connected'),
      start: () =>
        Response.json(
          {
            title: "Calendar can't connect here",
            status: 409,
            detail: SERVER_WORDS.signInFirst,
            code: 'calendar_sign_in_off',
          },
          { status: 409, headers: { 'content-type': 'application/problem+json' } },
        ),
    })
    const go = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
    const { user } = renderCalendar()

    await user.click(await screen.findByRole('button', { name: 'Connect Outlook calendar' }))

    expect(await screen.findByText(SERVER_WORDS.signInFirst)).toBeInTheDocument()
    expect(go).not.toHaveBeenCalled()
  })

  it('asks for a new sign-in when Microsoft refused the saved one', async () => {
    calendarServer({ week: noWeek('reconnect') })
    renderCalendar()

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Sign in to Microsoft again.' }),
    ).toBeInTheDocument()
    expect(screen.getByText(SERVER_WORDS.reconnect)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Connect Outlook calendar' })).toBeEnabled()
  })

  it('says Calendar is not set up yet in plain words, with no button that could not work', async () => {
    calendarServer({ week: noWeek('off') })
    renderCalendar()

    expect(
      await screen.findByRole('heading', { level: 2, name: "Calendar isn't set up yet." }),
    ).toBeInTheDocument()
    // The server's words, without the sentence the title already says.
    expect(screen.getByText("An admin needs to add Contour's Microsoft app.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sync' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Next week' })).toBeNull()
  })

  it('lets a Viewer look, and never offers them Connect', async () => {
    const server = calendarServer({ role: 'viewer', week: noWeek('not_connected') })
    renderCalendar()

    await screen.findByRole('heading', {
      level: 2,
      name: 'Connect your Outlook calendar to see your week here.',
    })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Connect Outlook calendar' })).toBeNull()
    })
    expect(screen.getByText(/Viewer/)).toBeInTheDocument()
    expect(sentTo(server, 'POST', START_PATH)).toHaveLength(0)
  })

  it('says when Outlook did not answer, asks once, and Try again loads the week', async () => {
    const server = calendarServer({ week: () => outlookDown() })
    const { user } = renderCalendar()

    expect(await screen.findByText("Your week couldn't be loaded.")).toBeInTheDocument()
    expect(screen.getByText(/Outlook didn't answer just now/)).toBeInTheDocument()
    // The server already asked Outlook again: the website doesn't ask a second and third time.
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(1)
    // The week's buttons stay, so another week can be tried.
    expect(screen.getByRole('button', { name: 'Next week' })).toBeEnabled()

    server.set({ week: weekOut() })
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    await weekShown()
    expect(screen.queryByText("Your week couldn't be loaded.")).toBeNull()
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(2)
  })

  it('is not open to someone without the tick, and asks for nothing', async () => {
    const server = calendarServer({ features: ['companies.companies'] })
    renderCalendar()

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Not open to you' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(0)
    expect(sentTo(server, 'GET', CONNECTION_PATH)).toHaveLength(0)
  })

  it('moves a week at a time, keeps the week in the address, and comes back with This week', async () => {
    const server = calendarServer()
    const { user, router } = renderCalendar()
    await weekShown()

    const thisWeek = screen.getByRole('button', { name: 'This week' })
    expect(thisWeek).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(
      await screen.findByRole('heading', { level: 2, name: '14 to 20 December 2026' }),
    ).toBeInTheDocument()
    expect(router.state.location.search).toBe(`?week=${NEXT_MONDAY}`)
    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH).at(-1)?.search.get('start')).toBe(NEXT_MONDAY)
    })
    // Today isn't in that week: no date is marked, and there is no line for now.
    await waitFor(() => {
      expect(grid()).not.toHaveAttribute('aria-busy')
    })
    expect(document.querySelectorAll('[data-today]')).toHaveLength(0)
    expect(document.querySelector('[data-slot="now-line"]')).toBeNull()
    expect(thisWeek).toBeEnabled()

    await user.click(thisWeek)
    await weekShown()
    expect(router.state.location.search).toBe('')
    expect(thisWeek).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(
      await screen.findByRole('heading', { level: 2, name: '30 November to 6 December 2026' }),
    ).toBeInTheDocument()
    expect(router.state.location.search).toBe(`?week=${LAST_MONDAY}`)
    // Each change replaced the address: Back leaves the page, it doesn't step through weeks.
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('opens on the week in the address, from its Monday, whatever day it names', async () => {
    const server = calendarServer()
    renderCalendar('/calendar?week=2026-12-16')

    expect(
      await screen.findByRole('heading', { level: 2, name: '14 to 20 December 2026' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH).at(-1)?.search.get('start')).toBe(NEXT_MONDAY)
    })
    expect(screen.getByRole('button', { name: 'This week' })).toBeEnabled()
  })

  it('reads a week that is not a day as this week', async () => {
    const server = calendarServer()
    renderCalendar('/calendar?week=soon')

    await weekShown()
    expect(sentTo(server, 'GET', WEEK_PATH).map((call) => call.search.toString())).toEqual([''])
  })

  it('asks for today’s own week when the week kept as this week is last week’s', async () => {
    // A tab left open past Sunday night: the answer kept under "this week" is the week before.
    const server = calendarServer({
      week: (start) =>
        start === null
          ? weekOut([event({ id: 'e-old', title: 'Last week’s event' })], {}, LAST_MONDAY)
          : weekOut(),
    })
    renderCalendar()

    await weekShown()
    expect(screen.getByRole('heading', { level: 2, name: '7 to 13 December 2026' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Last week/ })).toBeNull()
    expect(sentTo(server, 'GET', WEEK_PATH).map((call) => call.search.get('start'))).toEqual([
      null,
      THIS_MONDAY,
    ])
    expect(screen.getByRole('button', { name: 'This week' })).toBeDisabled()
  })

  it('reads the week again with Sync, and says when it was last read', async () => {
    const server = calendarServer()
    const { user } = renderCalendar()
    await weekShown()

    expect(screen.getByText('Checked 10:15 am')).toBeInTheDocument()
    server.set({ week: weekOut([DESIGN_REVIEW]) })
    await user.click(screen.getByRole('button', { name: 'Sync' }))

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: NORTHWIND_LINE })).toBeNull()
    })
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Sync' })).toBeEnabled()
  })

  it('asks Outlook itself with Sync, and only with Sync (PLAN-V41 T1-3)', async () => {
    const server = calendarServer()
    const { user, queryClient } = renderCalendar()
    await weekShown()
    // What the booking card read from Outlook a moment ago.
    const CLASH = ['calendar', 'clash', { starts_at: 'then' }]
    const FREE = ['calendar', 'free-times', null, 'their_office']
    queryClient.setQueryData(CLASH, {})
    queryClient.setQueryData(FREE, {})

    await user.click(screen.getByRole('button', { name: 'Sync' }))
    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(2)
    })
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(3)
    })
    await user.click(screen.getByRole('button', { name: 'Sync' }))
    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(4)
    })
    expect(
      sentTo(server, 'GET', WEEK_PATH).map(({ search }) => Object.fromEntries(search)),
    ).toEqual([
      {},
      { fresh: 'true' },
      { start: '2026-12-14' },
      { start: '2026-12-14', fresh: 'true' },
    ])
    await waitFor(() => {
      expect(queryClient.getQueryState(CLASH)?.isInvalidated).toBe(true)
    })
    expect(queryClient.getQueryState(FREE)?.isInvalidated).toBe(true)
  })

  it('a Sync that Outlook didn’t answer says so, and the week on the screen stays', async () => {
    const server = calendarServer()
    const { user, queryClient } = renderCalendar()
    await weekShown()
    server.set({ week: () => outlookDown() })
    await user.click(screen.getByRole('button', { name: 'Sync' }))

    expect(await screen.findByText(/Outlook didn't answer just now/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: NORTHWIND_LINE })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sync' })).toBeEnabled()
    // The next read is a plain one again.
    server.set({ week: weekOut() })
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['calendar', 'week'] })
    })
    expect(sentTo(server, 'GET', WEEK_PATH).map(({ search }) => search.get('fresh'))).toEqual([
      null,
      'true',
      null,
    ])
  })

  it('says which time zone the times are in when it is not this browser’s', async () => {
    // Outlook is on Perth time; the browser is in Melbourne. 11 pm UTC is 7 am in Perth.
    calendarServer({
      week: weekOut([NORTHWIND], {
        time_zone: PERTH,
        starts_at: '2026-12-06T16:00:00Z',
        ends_at: '2026-12-13T16:00:00Z',
      }),
    })
    renderCalendar()

    expect(
      await screen.findByRole('button', {
        name: 'Northwind fit-out meeting, Tuesday 8 December, 7:00 to 8:00 am, Level 3, 1 Sample Street, Booked here for Northwind',
      }),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-slot="zone-note"]')).toHaveTextContent(
      "Times are in Perth time (AWST), your Outlook's time zone.",
    )
  })

  it.each([MELBOURNE, 'Australia/Sydney'])(
    'says nothing about the zone when the browser in %s shows the same clock',
    async (zone) => {
      browserIn(zone)
      calendarServer()
      renderCalendar()

      await weekShown()
      expect(document.querySelector('[data-slot="zone-note"]')).toBeNull()
    },
  )

  it('moves between events with J and K, in order', async () => {
    calendarServer()
    const { user } = renderCalendar()
    await weekShown()
    const names = eventNames()

    await user.keyboard('j')
    expect(document.activeElement).toHaveAccessibleName(names[0])
    await user.keyboard('j')
    expect(document.activeElement).toHaveAccessibleName(names[1])
    await user.keyboard('j')
    expect(document.activeElement).toHaveAccessibleName(NORTHWIND_LINE)
    await user.keyboard('k')
    expect(document.activeElement).toHaveAccessibleName(names[1])
    // K at the first event stays there; J at the last stays there.
    await user.keyboard('kkk')
    expect(document.activeElement).toHaveAccessibleName(names[0])
    await user.keyboard('jjjjjjjjj')
    expect(document.activeElement).toHaveAccessibleName(names.at(-1))
  })

  it('opens an event’s card with Enter, with everything about it, and Escape closes it', async () => {
    calendarServer()
    const { user } = renderCalendar()
    const northwind = await weekShown()

    northwind.focus()
    await user.keyboard('{Enter}')
    const card = await screen.findByRole('dialog')
    expect(within(card).getByText('Northwind fit-out meeting')).toBeInTheDocument()
    expect(within(card).getByText('Tuesday 8 December, 10:00 to 11:00 am')).toBeInTheDocument()
    expect(within(card).getByText('Level 3, 1 Sample Street')).toBeInTheDocument()
    expect(within(card).getByText('Booked here')).toBeInTheDocument()
    expect(card).toHaveTextContent('Booked here for Northwind. A client meeting booked in Contour.')
    // A meeting booked here has its brief, and Move and Cancel while it is still to come
    // (`booking/booked.test.tsx`).
    expect(
      within(card)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Brief: Northwind fit-out meeting'])
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Move: Northwind fit-out meeting', 'Cancel meeting: Northwind fit-out meeting'])

    // J and K wait while a card is open.
    await user.keyboard('j')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.activeElement).toBe(northwind)
  })

  it('shows Outlook’s words as text only', async () => {
    calendarServer({
      week: weekOut([
        event({
          id: 'e-odd',
          title: '<img src=x onerror=alert(1)> Catch-up',
          place: 'https://example.test/join',
          starts_at: '2026-12-07T23:00:00Z',
          ends_at: '2026-12-08T00:00:00Z',
        }),
      ]),
    })
    renderCalendar()

    const odd = await screen.findByRole('button', { name: /Catch-up/ })
    expect(within(odd).getByText('<img src=x onerror=alert(1)> Catch-up')).toBeInTheDocument()
    expect(document.querySelector('[data-slot="week-grid"] img')).toBeNull()
    expect(document.querySelector('[data-slot="week-grid"] a')).toBeNull()
  })
})

describe('the Calendar tab on a phone', () => {
  let server: CalendarServer

  beforeEach(() => {
    asPhone()
    server = calendarServer()
  })

  it('is a list a day, with every word on screen and no grid', async () => {
    renderCalendar()

    const list = await screen.findByRole('list', { name: '7 to 13 December 2026' })
    expect(document.querySelector('[data-slot="week-grid"]')).toBeNull()
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual([
      'Monday 7 December',
      'Tuesday 8 DecemberToday',
      'Wednesday 9 December',
      'Thursday 10 December',
      'Friday 11 December',
      'Saturday 12 December',
      'Sunday 13 December',
    ])

    const tuesday = within(list).getByRole('list', { name: /^Tuesday 8 December/ })
    const rows = within(tuesday).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    const [northwind] = rows
    expect(northwind).toHaveAttribute('data-booked')
    expect(northwind).toHaveTextContent('10:00 to 11:00 am')
    expect(northwind).toHaveTextContent('Northwind fit-out meeting')
    expect(northwind).toHaveTextContent('Level 3, 1 Sample Street')
    expect(northwind).toHaveTextContent('Booked here')
    expect(northwind).toHaveTextContent('for Northwind')

    const friday = within(list).getByRole('list', { name: 'Friday 11 December' })
    expect(within(friday).getByRole('listitem')).toHaveTextContent('All daySite visit day')
    expect(within(list).getByText('Tentative')).toBeInTheDocument()
    expect(within(list).getByText('Free')).toBeInTheDocument()
    // A day with nothing says so.
    expect(within(list).getByText('Nothing on Saturday.')).toBeInTheDocument()
    expect(within(list).getByText('Nothing on Sunday.')).toBeInTheDocument()
  })

  it('says so when the week has nothing in it', async () => {
    server.set({ week: weekOut([]) })
    renderCalendar()

    expect(
      await screen.findByRole('heading', { level: 3, name: 'Nothing in your Outlook this week.' }),
    ).toBeInTheDocument()
  })

  it('keeps the week’s buttons within reach, each with a name', async () => {
    renderCalendar()
    await screen.findByRole('list', { name: '7 to 13 December 2026' })

    const change = screen.getByRole('group', { name: 'Change week' })
    expect(
      within(change)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Previous week', 'This week', 'Next week'])
  })
})
