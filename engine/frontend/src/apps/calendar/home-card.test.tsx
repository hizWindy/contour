/**
 * Calendar's card on Home and its line on the phone Home (PLAN-V35 T6-9, choice 47), against the
 * fake backend (`fake-server.ts`): the next few events (today's, else the next working day's), the
 * Connect prompt, and each other state, in a body that keeps its room. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import {
  calendarServer,
  outlookDown,
  sentTo,
  START_PATH,
  WEEK_PATH,
  type CalendarServerOptions,
} from './fake-server'
import {
  event,
  EVENTS,
  LAST_MONDAY,
  MICROSOFT_ADDRESS,
  NEXT_MONDAY,
  noWeek,
  NOW,
  SERVER_WORDS,
  THIS_MONDAY,
  weekOut,
} from './fixtures'
import { CalendarHomeCard } from './home-card'
import CalendarSummary from './summary'
import { connectingDone, outside } from './use-connect'

/** Tuesday 8 December, 6:00 pm in Melbourne: nothing is left today. */
const TUESDAY_EVENING = '2026-12-08T07:00:00Z'
/** Friday 11 December, 6:00 pm in Melbourne: the next working day is Monday, next week. */
const FRIDAY_EVENING = '2026-12-11T07:00:00Z'

function renderCard(options: CalendarServerOptions = {}, now = NOW) {
  vi.setSystemTime(new Date(now))
  const server = calendarServer(options)
  const view = renderWithProviders(<CalendarHomeCard />)
  return { ...view, server }
}

const card = (): HTMLElement => screen.getByRole('region', { name: 'Calendar' })

/** The card's rows as "time, name, second line". */
function rows(): string[][] {
  return within(card())
    .getAllByRole('listitem')
    .map((row) =>
      [...row.querySelectorAll('[aria-hidden="true"]')]
        .filter((node) => node.tagName === 'SPAN' && node.parentElement === row)
        .flatMap((node) =>
          node.children.length === 0
            ? [node.textContent]
            : [...node.children].map((child) => child.textContent),
        ),
    )
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  connectingDone()
})

afterEach(() => {
  connectingDone()
})

describe('Calendar on Home', () => {
  it('lists what is left of today, with the client of a meeting booked here', async () => {
    const { server } = renderCard()

    expect(within(card()).getByRole('link', { name: 'Open Calendar' })).toHaveAttribute(
      'href',
      '/calendar',
    )
    expect(await within(card()).findByRole('heading', { level: 3, name: 'Today' })).toBeVisible()
    // 10:15 am: the 10:00 meeting is still going, so it is first.
    expect(rows()).toEqual([
      ['10:00 am', 'Northwind fit-out meeting', 'Booked herefor Northwind'],
      ['10:30 am', 'Design review'],
      ['3:00 pm', 'Call back Sample Logistics Pty Ltd'],
    ])
    expect(within(card()).queryByText(/more\.$/)).toBeNull()
    // A screen reader hears each event in one line.
    expect(
      within(card()).getByText(
        'Northwind fit-out meeting, Tuesday 8 December, 10:00 to 11:00 am, Level 3, 1 Sample Street, Booked here for Northwind',
      ),
    ).toHaveClass('sr-only')
    // This week's read, the same as the tab's: no day asked for.
    expect(sentTo(server, 'GET', WEEK_PATH).map((call) => call.search.toString())).toEqual([''])
  })

  it('lists three and counts the rest', async () => {
    renderCard({
      week: weekOut([
        ...EVENTS,
        event({
          id: 'e-4',
          title: 'Pricing check',
          starts_at: '2026-12-08T05:00:00Z',
          ends_at: '2026-12-08T05:30:00Z',
        }),
        event({
          id: 'e-5',
          title: 'Wrap-up',
          starts_at: '2026-12-08T06:00:00Z',
          ends_at: '2026-12-08T06:30:00Z',
        }),
      ]),
    })

    await within(card()).findByRole('heading', { level: 3, name: 'Today' })
    expect(rows()).toHaveLength(3)
    expect(within(card()).getByText('And 2 more.')).toBeInTheDocument()
  })

  it('shows tomorrow when nothing is left today', async () => {
    const { server } = renderCard({}, TUESDAY_EVENING)

    expect(await within(card()).findByRole('heading', { level: 3, name: 'Tomorrow' })).toBeVisible()
    expect(rows()).toEqual([['12:30 pm', 'Lunch with Pat Sample', 'Tentative']])
    // Wednesday is in this week: no other week is asked for.
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(1)
  })

  it('asks for next week on a Friday evening, and shows Monday', async () => {
    const { server } = renderCard(
      {
        week: (start) =>
          start === NEXT_MONDAY
            ? weekOut(
                [
                  event({
                    id: 'e-mon',
                    title: 'Monday kick-off',
                    starts_at: '2026-12-13T22:00:00Z',
                    ends_at: '2026-12-13T22:30:00Z',
                  }),
                ],
                {},
                NEXT_MONDAY,
              )
            : weekOut(),
      },
      FRIDAY_EVENING,
    )

    expect(await within(card()).findByRole('heading', { level: 3, name: 'Monday' })).toBeVisible()
    expect(rows()).toEqual([['9:00 am', 'Monday kick-off']])
    expect(sentTo(server, 'GET', WEEK_PATH).map((call) => call.search.get('start'))).toEqual([
      null,
      NEXT_MONDAY,
    ])
  })

  it('lists an all-day event until the working day ends, then moves on', async () => {
    // Friday 2:00 pm: no timed event is left, and the all-day one still counts.
    const { server, unmount } = renderCard({}, '2026-12-11T03:00:00Z')

    await within(card()).findByRole('heading', { level: 3, name: 'Today' })
    expect(rows()).toEqual([['All day', 'Site visit day']])
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(1)
    unmount()

    // Friday 6:00 pm, past 5:30 pm: the card is about Monday now.
    renderCard({ week: () => weekOut() }, FRIDAY_EVENING)
    expect(
      await within(card()).findByText('Nothing left today, and nothing on Monday.'),
    ).toBeInTheDocument()
  })

  it('says so when nothing is left today and nothing is on the next working day', async () => {
    renderCard({ week: weekOut([]) }, TUESDAY_EVENING)

    expect(
      await within(card()).findByText('Nothing left today, and nothing tomorrow.'),
    ).toBeInTheDocument()
  })

  it('names the weekday when the next working day is not tomorrow', async () => {
    renderCard({ week: () => weekOut([]) }, FRIDAY_EVENING)

    expect(
      await within(card()).findByText('Nothing left today, and nothing on Monday.'),
    ).toBeInTheDocument()
  })

  it('asks for today’s own week when the week kept as this week is last week’s', async () => {
    const { server } = renderCard({
      week: (start) => (start === null ? weekOut([], {}, LAST_MONDAY) : weekOut()),
    })

    await within(card()).findByRole('heading', { level: 3, name: 'Today' })
    expect(rows()).toHaveLength(3)
    expect(sentTo(server, 'GET', WEEK_PATH).map((call) => call.search.get('start'))).toEqual([
      null,
      THIS_MONDAY,
    ])
  })

  it('asks someone not connected to connect, with an outline button', async () => {
    const go = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
    const { user, server } = renderCard({ week: noWeek('not_connected') })

    expect(
      await within(card()).findByText('Connect your Outlook calendar to see your day here.'),
    ).toBeInTheDocument()
    const connect = within(card()).getByRole('button', { name: 'Connect Outlook calendar' })
    expect(connect).toHaveAttribute('data-variant', 'outline')
    await user.click(connect)

    await waitFor(() => {
      expect(go).toHaveBeenCalledWith(MICROSOFT_ADDRESS)
    })
    expect(sentTo(server, 'POST', START_PATH)).toHaveLength(1)
  })

  it('offers a Viewer no Connect button', async () => {
    renderCard({ role: 'viewer', week: noWeek('not_connected') })

    expect(
      await within(card()).findByText(
        'Viewers can look but not change things. Ask Pat Sample if you need more.',
      ),
    ).toBeInTheDocument()
    expect(within(card()).queryByText(/Connect/)).toBeNull()
    expect(within(card()).queryByRole('button')).toBeNull()
  })

  it('says the server’s words when Microsoft refused the saved sign-in', async () => {
    renderCard({ week: noWeek('reconnect') })

    expect(await within(card()).findByText(SERVER_WORDS.reconnect)).toBeInTheDocument()
    expect(within(card()).getByRole('button', { name: 'Connect Outlook calendar' })).toBeEnabled()
  })

  it('says Calendar is not set up yet, with no button', async () => {
    renderCard({ week: noWeek('off') })

    expect(await within(card()).findByText(SERVER_WORDS.off)).toBeInTheDocument()
    expect(within(card()).queryByRole('button')).toBeNull()
  })

  it('points to the tab when the week could not be read', async () => {
    const { server } = renderCard({ week: () => outlookDown() })

    expect(
      await within(card()).findByText(
        "Your calendar couldn't be loaded. Open Calendar to try again.",
      ),
    ).toBeInTheDocument()
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(1)
  })

  it.each([
    ['a day of events', {}],
    ['the Connect prompt', { week: noWeek('not_connected') }],
    ['Calendar off', { week: noWeek('off') }],
  ] as [string, CalendarServerOptions][])(
    'keeps the same room for %s as while it loads',
    async (_, options) => {
      renderCard(options)

      // While it loads: one line for a screen reader, in the body's own room.
      const loading = within(card()).getByRole('status')
      expect(loading).toHaveTextContent('Loading your calendar.')
      expect(loading).toHaveClass('min-h-60')
      await waitFor(() => {
        expect(within(card()).queryByRole('status')).toBeNull()
      })
      expect(card().querySelector('.min-h-60')).not.toBeNull()
    },
  )
})

describe('Calendar’s line on the phone Home', () => {
  function renderLine(options: CalendarServerOptions = {}, now = NOW) {
    vi.setSystemTime(new Date(now))
    const server = calendarServer(options)
    const view = renderWithProviders(<CalendarSummary />)
    return { ...view, server }
  }

  it('counts the timed events left today', async () => {
    renderLine()

    await waitFor(() => {
      expect(document.querySelector('[data-slot="status-line"]')).toHaveTextContent(
        '3 events left today',
      )
    })
  })

  it('says one event as one', async () => {
    renderLine({}, '2026-12-08T03:00:00Z') // 2 pm: only the 3:00 pm call is left

    await waitFor(() => {
      expect(document.querySelector('[data-slot="status-line"]')).toHaveTextContent(
        '1 event left today',
      )
    })
  })

  it('says nothing is left, and never counts an all-day event', async () => {
    renderLine({}, FRIDAY_EVENING)

    await waitFor(() => {
      expect(document.querySelector('[data-slot="status-line"]')).toHaveTextContent(
        'Nothing left today',
      )
    })
  })

  it('says Outlook is not connected', async () => {
    renderLine({ week: noWeek('not_connected') })

    await waitFor(() => {
      expect(document.querySelector('[data-slot="status-line"]')).toHaveTextContent(
        "Outlook isn't connected",
      )
    })
  })

  it.each([
    ['Calendar is off', { week: noWeek('off') }],
    ['the week could not be read', { week: () => outlookDown() }],
  ] as [string, CalendarServerOptions][])('has no line when %s', async (_, options) => {
    const { server } = renderLine(options)

    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(document.querySelector('[data-slot="status-room"]')).toBeNull()
    })
    expect(document.querySelector('[data-slot="status-line"]')).toBeNull()
  })

  it('has no line, and asks for nothing, without the tick', async () => {
    const { server } = renderLine({ features: ['companies.companies'] })

    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me').length).toBeGreaterThan(0)
    })
    expect(document.querySelector('[data-slot="status-line"]')).toBeNull()
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(0)
  })
})
