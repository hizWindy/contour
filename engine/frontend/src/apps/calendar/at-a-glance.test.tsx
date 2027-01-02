/**
 * The line at the top of Calendar (PLAN-V41 T2-5, choice 17), against a fake backend. It is Tuesday
 * 8 December 2026, 10:15 am in Melbourne.
 *
 * - **The same numbers as Board and Table,** for this week and My meetings.
 * - **Always about me and now,** whatever days or people are on the screen.
 * - **Each fact is a link,** and none of them is kept as the browser's last choice.
 * - **A zero is good news,** and is left out when the server couldn't look at all of my meetings.
 * - **The page's description is in its place** without the Meetings tick, with Meetings off, and when
 *   our own read failed. While the first answer is on its way the line has its room.
 * - **On a phone** it has fewer words.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import {
  browserIn,
  calendarServer,
  RANGE_PATH,
  refused,
  sentTo,
  WITH_MEETINGS,
  type CalendarServerOptions,
} from './fake-server'
import { MELBOURNE, NOW } from './fixtures'
import {
  clientMeeting,
  LOGISTICS_MONDAY,
  LOGISTICS_WEDNESDAY,
  MEETINGS,
  rangeOf,
  TYPED_NEXT_WEEK,
} from './fixtures-meetings'
import CalendarPage from './index'

const DESCRIPTION = 'Your week in Outlook, with the client meetings booked here.'
const LAZY = { timeout: 5_000 }

function open(path = '/calendar', options: CalendarServerOptions = {}) {
  const server = calendarServer({ features: WITH_MEETINGS, ...options })
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router, server, search: () => router.state.location.search }
}

const line = (): Promise<HTMLElement> => screen.findByRole('list', { name: 'At a glance' })
/** The line's facts as it says them, without the dots between. */
const facts = async (): Promise<string[]> =>
  within(await line())
    .getAllByRole('listitem')
    .map((fact) => fact.textContent.replace(/^·/, ''))
const fact = async (name: string | RegExp): Promise<HTMLElement> =>
  within(await line()).findByRole('link', { name })
/** The number a fact starts with. */
const numberOf = async (words: RegExp): Promise<number> =>
  Number.parseInt((await fact(words)).textContent, 10)
/** My meetings were asked for and answered, and the description is in the line's place. */
async function noLine(server: ReturnType<typeof calendarServer>): Promise<void> {
  await waitFor(() => {
    expect(sentTo(server, 'GET', RANGE_PATH).length).toBeGreaterThan(0)
  })
  await waitFor(
    () => {
      expect(document.querySelector('[data-slot^="at-a-glance"]')).toBeNull()
      expect(screen.getByText(DESCRIPTION)).toBeInTheDocument()
    },
    { timeout: 10_000 },
  )
}
const boardCounts = (): number[] =>
  [...document.querySelectorAll('[data-slot="board-list"] h3 [aria-hidden]')].map((count) =>
    Number(count.textContent),
  )

const ALL_FOUR = [
  'Next: Sample Logistics, tomorrow 2:00 pm',
  '5 client meetings this week',
  '1 pre-read missing',
  '2 follow-ups waiting',
]

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
})

afterEach(() => {
  window.localStorage.clear()
})

describe('the facts', () => {
  it('are four: my next meeting, this week’s, the pre-reads missing and the follow-ups waiting', async () => {
    open()
    expect(await facts()).toEqual(ALL_FOUR)
    // It takes the description's place.
    expect(screen.queryByText(DESCRIPTION)).not.toBeInTheDocument()
  })

  it('have the numbers of Board and Table, for this week and My meetings', async () => {
    const more = (n: number, step: 'to_prepare' | 'ready' | 'needs_follow_up') =>
      clientMeeting({
        key: `meeting:95${String(n).padStart(2, '0')}`,
        title: `Visit ${String(n)}`,
        starts_at:
          step === 'needs_follow_up'
            ? `2026-12-07T0${String(n % 6)}:10:00Z`
            : `2026-12-1${String(n % 2)}T0${String(n % 6)}:10:00Z`,
        step,
      })
    const { user } = open('/calendar?look=board&time=week', {
      meetings: [
        ...MEETINGS,
        ...[1, 2, 3, 4, 5].map((n) => more(n, 'to_prepare')),
        ...[6, 7].map((n) => more(n, 'ready')),
        ...[8, 9, 10].map((n) => more(n, 'needs_follow_up')),
      ],
    })
    await waitFor(() => {
      expect(boardCounts()).toEqual([6, 4, 5])
    }, LAZY)
    const [toPrepare, , followUps] = boardCounts()
    expect(await numberOf(/pre-reads missing$/)).toBe(toPrepare)
    expect(await numberOf(/follow-ups waiting$/)).toBe(followUps)

    await user.click(screen.getByRole('radio', { name: 'Table' }))
    const table = await screen.findByRole('table', undefined, LAZY)
    // Table holds the cancelled ones back, and the line doesn't count them.
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 15)
    expect(await numberOf(/client meetings this week$/)).toBe(15)
  })

  it('stay about me and now on other days and other people', async () => {
    const { user, server } = open('/calendar?look=board&time=week')
    expect(await facts()).toEqual(ALL_FOUR)
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => {
      expect(sentTo(server, 'GET', RANGE_PATH).at(-1)?.search.get('start')).toBe('2026-12-14')
    })
    expect(await facts()).toEqual(ALL_FOUR)
    await user.click(await screen.findByRole('radio', { name: 'All' }, LAZY))
    await waitFor(() => {
      expect(sentTo(server, 'GET', RANGE_PATH).at(-1)?.search.get('who')).toBe('all')
    })
    expect(await facts()).toEqual(ALL_FOUR)
  })

  it('stay while the next days’ answer fails', async () => {
    const { user } = open('/calendar?look=board&time=week', {
      range: ({ start }, answer) =>
        start ? refused(500, 'internal', 'Something went wrong', 'No.') : answer,
    })
    expect(await facts()).toEqual(ALL_FOUR)
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    await screen.findByRole('button', { name: 'Try again' }, { timeout: 10_000 })
    expect(await facts()).toEqual(ALL_FOUR)
  })
})

describe('each fact is a link', () => {
  it('the next meeting opens over the days on the screen', async () => {
    const { user, search, router } = open('/calendar?week=2026-12-14')
    await user.click(await fact('Next: Sample Logistics, tomorrow 2:00 pm'))
    const panel = await screen.findByRole('dialog', undefined, LAZY)
    expect(within(panel).getByText('Sample Logistics growth plans')).toBeInTheDocument()
    expect(search()).toBe('?week=2026-12-14&meeting=meeting%3A9005')
    // Back closes it: a link is a step of its own.
    expect(router.state.historyAction).toBe('PUSH')
  })

  it.each([
    ['5 client meetings this week', '?look=table&time=week', 'Table'],
    ['1 pre-read missing', '?look=board&time=week', 'Board'],
    ['2 follow-ups waiting', '?look=board&time=week&list=needs_follow_up', 'Board'],
  ])('“%s” opens this week of mine where that number is', async (name, address, look) => {
    window.localStorage.setItem(
      'calendar.view',
      JSON.stringify({ look: 'calendar', span: 'month' }),
    )
    const { user, search } = open('/calendar?look=table&time=month&month=2027-01&who=all')
    await user.click(await fact(name))
    expect(search()).toBe(address)
    expect(screen.getByRole('radio', { name: look })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Week' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: 'Today' })).toBeDisabled()
    expect(await screen.findByRole('radio', { name: 'My meetings' }, LAZY)).toHaveAttribute(
      'aria-checked',
      'true',
    )
    // One visit's: the browser still opens on what was picked with the switches.
    expect(window.localStorage.getItem('calendar.view')).toContain('month')
  })
})

describe('with nothing to count', () => {
  it('a zero reads as good news', async () => {
    open('/calendar', { meetings: [LOGISTICS_MONDAY, TYPED_NEXT_WEEK] })
    expect(await facts()).toEqual([
      'Next: Northwind, Tue 15 Dec, 9:30 am',
      '1 client meeting this week',
      'All pre-reads ready',
      'No follow-ups waiting',
    ])
  })

  it('with no meetings at all, there are no pre-reads to speak of', async () => {
    open('/calendar', { meetings: [] })
    expect(await facts()).toEqual([
      'Next: nothing booked',
      'No client meetings this week',
      'No follow-ups waiting',
    ])
    expect(within(await line()).getAllByRole('link')).toHaveLength(2)
  })

  it('a zero nobody can be sure of is left out, and what is known stays', async () => {
    const notLinked = {
      sentence: 'Your account isn’t linked to a HubSpot owner yet.',
      linked: false,
    }
    open('/calendar', {
      meetings: [LOGISTICS_WEDNESDAY],
      range: (_, answer) => ({ ...answer, ...notLinked }),
    })
    expect(await facts()).toEqual([
      'Next: Sample Logistics, tomorrow 2:00 pm',
      '1 client meeting this week',
      '1 pre-read missing',
    ])
  })

  it('and with nothing known at all, the page’s description is there', async () => {
    const { server } = open('/calendar', {
      meetings: [],
      range: (_, answer) => ({ ...answer, sentence: 'HubSpot’s meetings aren’t read yet.' }),
    })
    await noLine(server)
  })
})

describe('without the line', () => {
  it('someone without the Meetings tick has the description', async () => {
    const { server } = open('/calendar', { features: ['calendar.book'] })
    expect(await screen.findByText(DESCRIPTION)).toBeInTheDocument()
    await screen.findByRole('button', { name: /^Team stand-up/ })
    expect(document.querySelector('[data-slot^="at-a-glance"]')).toBeNull()
    expect(sentTo(server, 'GET', RANGE_PATH)).toHaveLength(0)
  })

  it('so does everyone while Meetings are turned off', async () => {
    const { server } = open('/calendar', {
      range: () => refused(409, 'meeting_forms_off', 'Meetings are off', 'Turned off.'),
    })
    await noLine(server)
  })

  it('and when our own read failed: the line over the days says that', async () => {
    const { server } = open('/calendar', {
      range: () => refused(500, 'internal', 'Something went wrong', 'No.'),
    })
    await noLine(server)
    expect(
      screen.getByText("Your client meetings couldn't be loaded, so only Outlook's events show."),
    ).toBeInTheDocument()
  })

  it.each([
    ['the four', WITH_MEETINGS, 4],
    ['the fifth too, with the Deals tick', [...WITH_MEETINGS, 'companies.deals'], 5],
  ])('has room for %s while the first answer is on its way', async (_, features, room) => {
    let release: (() => void) | undefined
    const held = new Promise<void>((done) => {
      release = done
    })
    open('/calendar', {
      features,
      routes: async ({ path }) => {
        if (path === RANGE_PATH) await held
        return undefined
      },
    })
    await waitFor(() => {
      expect(document.querySelector('[data-slot="at-a-glance-pending"]')).not.toBeNull()
    })
    const waiting = document.querySelector('[data-slot="at-a-glance-pending"]')
    expect(waiting).toHaveAttribute('aria-hidden', 'true')
    expect(waiting?.querySelectorAll('li')).toHaveLength(room)
    expect(screen.queryByText(DESCRIPTION)).not.toBeInTheDocument()
    release?.()
    expect(await facts()).toEqual(ALL_FOUR)
    expect(document.querySelector('[data-slot="at-a-glance-pending"]')).toBeNull()
  })
})

describe('on a phone', () => {
  beforeEach(() => {
    asPhone()
  })

  it('has the next meeting first, then the counts in Board’s own few words', async () => {
    const { user, search } = open()
    expect(await facts()).toEqual([
      'Next: Sample Logistics, tomorrow 2:00 pm',
      '5 this week',
      '1 to prepare',
      '2 to follow up',
    ])
    // Board shows one list there: the one the number is of.
    await user.click(await fact('2 to follow up'))
    expect(search()).toBe('?look=board&time=week&list=needs_follow_up')
    expect(await screen.findByRole('radio', { name: 'Needs follow-up 2' }, LAZY)).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await user.click(await fact('1 to prepare'))
    expect(await screen.findByRole('radio', { name: 'To prepare 1' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('says a zero in a few words too', async () => {
    open('/calendar', { meetings: [] })
    expect(await facts()).toEqual(['Next: nothing booked', 'None this week', 'No follow-ups'])
  })
})

it('the stand-in counts as the server does: the cancelled ones aren’t in the week', () => {
  expect(rangeOf().top).toMatchObject({
    this_week: 5,
    pre_reads_missing: 1,
    follow_ups_waiting: 2,
  })
})
