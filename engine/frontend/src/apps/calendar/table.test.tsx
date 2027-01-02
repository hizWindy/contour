/**
 * The Table look (PLAN-V41 T2-3, choices 11, 12, 14 and 15), against a fake backend, at a laptop's
 * width and a phone's. It is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * - **Each step says itself in the right words,** in the Pre-read and Follow-up columns.
 * - **Sort, filter and whose** are in the address, so a link opens the same rows, and the page opens
 *   on My meetings each time.
 * - **Opening a meeting** by a click, by Enter and with J and K, and where the focus goes after, also
 *   when its row has left.
 * - **Nothing to show:** an empty week, a filter that finds nothing, days our copy doesn't hold, and
 *   the server's own reason, each in its own words.
 * - **A switch of look asks for nothing,** and is kept. Without the Meetings tick there is none.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import {
  browserIn,
  calendarServer,
  RANGE_PATH,
  refused,
  sentTo,
  WEEK_PATH,
  WITH_MEETINGS,
  type CalendarServerOptions,
} from './fake-server'
import { MELBOURNE, NOT_CONNECTED, noWeek, NOW } from './fixtures'
import {
  clientMeeting,
  LABS_THURSDAY,
  LOGISTICS_WEDNESDAY,
  MEETINGS,
  TEAM_WEDNESDAY,
} from './fixtures-meetings'
import CalendarPage from './index'

const TABLE = '/calendar?look=table&time=week'

function open(path = TABLE, options: CalendarServerOptions = {}) {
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

/** The table once its rows are here: every row's cells as text, the header's first. */
async function table(): Promise<string[][]> {
  const box = await screen.findByRole('table')
  await waitFor(() => {
    expect(box).not.toHaveAttribute('aria-busy')
  })
  return within(box)
    .getAllByRole('row')
    .map((row) =>
      [...row.querySelectorAll('th, td')].map((cell) => cell.textContent.replace(/\s+/g, ' ')),
    )
}
const companies = async (): Promise<string[]> =>
  (await table()).slice(1).map((cells) => cells[1] ?? '')
const header = (name: string): HTMLElement => screen.getByRole('columnheader', { name })
const sortBy = (name: string): HTMLElement => within(header(name)).getByRole('button')
const chip = (name: string): HTMLElement =>
  within(screen.getByRole('group', { name: 'Show only' })).getByRole('button', { name })
const choice = (group: string, name: string): HTMLElement =>
  within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name })
const whose = (name: string): HTMLElement => choice('Whose meetings', name)
const look = (name: string): HTMLElement => choice('Show the meetings as', name)
const link = (name: string): HTMLElement => screen.getByRole('link', { name })
const panel = (): Promise<HTMLElement> => screen.findByRole('dialog')

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
})

afterEach(() => {
  window.localStorage.clear()
})

describe('the rows', () => {
  it('are my client meetings of the week, the soonest first', async () => {
    open()
    expect(await table()).toEqual([
      ['When', 'Company', 'Who', 'Where', 'Pre-read', 'Follow-up'],
      ['Mon 11:00 am', 'Sample Logistics', 'Sam, Priya', 'Teams', 'None', 'Done, notes logged'],
      [
        'Mon 3:00 pm',
        'Sample Health',
        'Priya',
        '12 Sample Street, Melbourne',
        'Sent',
        'Needs follow-up',
      ],
      ['Tue 10:00 am', 'Northwind', 'Sam', 'Level 3, 1 Sample Street', 'Ready', 'Not yet'],
      ['Wed 2:00 pm', 'Sample Logistics', 'Sam, Priya', 'Teams', 'Not started', 'Not yet'],
      [
        'Thu 11:00 am',
        'Sample Labs',
        'Priya, +2 more',
        'Level 2, 40 Sample Road',
        'Ready',
        'Not yet',
      ],
    ])
    expect(header('When')).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getByRole('table')).toHaveAccessibleName('Client meetings, 7 to 13 December 2026')
    expect(screen.getByText('5 client meetings')).toBeInTheDocument()
  })

  it.each<[string, Partial<MeetingRangeItem>, string, string]>([
    ['to prepare', {}, 'Not started', 'Not yet'],
    [
      'to prepare, being written',
      { pre_read: { id: 'f', status: 'drafting', sent_at: null }, button: 'open_pre_read' },
      'Drafting',
      'Not yet',
    ],
    [
      'ready',
      {
        step: 'ready',
        pre_read: { id: 'f', status: 'draft', sent_at: null },
        button: 'open_pre_read',
      },
      'Ready',
      'Not yet',
    ],
    [
      'needs a follow-up',
      { step: 'needs_follow_up', follow_up: 'waiting', button: 'log_meeting' },
      'None',
      'Needs follow-up',
    ],
    ['done', { step: 'done', follow_up: 'answered', button: null }, 'None', 'Done, answered'],
    ['no notes', { step: 'no_notes', follow_up: 'missed', button: null }, 'None', 'No notes'],
    ['cancelled', { step: 'cancelled', follow_up: 'none', button: null }, 'None', 'Cancelled'],
  ])('say the step in words: %s', async (_, item, preRead, followUp) => {
    const filter = item.step === 'cancelled' ? '&show=cancelled' : ''
    open(`${TABLE}${filter}`, { meetings: [clientMeeting({ key: 'meeting:1', ...item })] })
    const [, row] = await table()
    expect(row?.slice(-2)).toEqual([preRead, followUp])
  })

  it('a day has its own, and a month says each one’s date', async () => {
    open('/calendar?look=table&time=day')
    expect((await table()).slice(1).map((cells) => cells.slice(0, 2))).toEqual([
      ['10:00 am', 'Northwind'],
    ])
  })

  it('a month has its own days, not the ones of the weeks around it', async () => {
    const november = clientMeeting({
      key: 'meeting:1',
      company_name: 'In November',
      starts_at: '2026-11-30T03:00:00Z',
    })
    open('/calendar?look=table&time=month', { meetings: [november, ...MEETINGS] })
    const rows = (await table()).slice(1)
    expect(rows).toHaveLength(7)
    expect(rows[0]?.slice(0, 2)).toEqual(['Fri 4 Dec, 3:00 pm', 'Sample Labs'])
    expect(rows.at(-1)?.slice(0, 2)).toEqual(['Tue 15 Dec, 9:30 am', 'Northwind'])
  })

  it('say what isn’t known, and a title for a meeting with no company', async () => {
    open(TABLE, {
      meetings: [
        clientMeeting({
          key: 'meeting:1',
          title: 'Coffee',
          company_name: null,
          company_key: null,
          people: [],
          where: 'unknown',
          platform: null,
        }),
      ],
    })
    expect((await table())[1]?.slice(1, 4)).toEqual(['Coffee', 'Not known', 'Not known'])
  })

  it('work before Outlook is connected, with no line about it', async () => {
    open(TABLE, { connection: NOT_CONNECTED, week: noWeek('not_connected') })
    expect(await companies()).toHaveLength(5)
    expect(document.querySelector('[data-slot="calendar-line"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Connect Outlook' })).toBeInTheDocument()
  })
})

describe('the order', () => {
  it('is by any of four columns, both ways, and in the address', async () => {
    const { user, search, router } = open()
    await table()
    await user.click(sortBy('Company'))
    expect(await companies()).toEqual([
      'Northwind',
      'Sample Health',
      'Sample Labs',
      'Sample Logistics',
      'Sample Logistics',
    ])
    expect(header('Company')).toHaveAttribute('aria-sort', 'ascending')
    expect(header('When')).toHaveAttribute('aria-sort', 'none')
    expect(search()).toBe('?look=table&time=week&sort=company')
    expect(router.state.historyAction).toBe('REPLACE')

    await user.click(sortBy('Company'))
    expect((await companies())[0]).toBe('Sample Logistics')
    expect(search()).toBe('?look=table&time=week&sort=company&order=desc')

    await user.click(sortBy('Pre-read'))
    expect((await companies())[0]).toBe('Sample Logistics')
    expect((await table())[1]?.[4]).toBe('Not started')
    await user.click(sortBy('Follow-up'))
    expect((await table())[1]?.[5]).toBe('Needs follow-up')

    await user.click(sortBy('When'))
    expect(search()).toBe('?look=table&time=week')
    for (const name of ['Who', 'Where']) {
      expect(within(header(name)).queryByRole('button')).toBeNull()
    }
  })
})

describe('the filters', () => {
  it('show one step at a time, and a second press lets go', async () => {
    const { user, search } = open()
    await table()
    await user.click(chip('Needs a pre-read'))
    expect((await table()).slice(1).map((cells) => cells[0])).toEqual(['Wed 2:00 pm'])
    expect(search()).toBe('?look=table&time=week&show=needs_pre_read')
    expect(screen.getByText('1 client meeting')).toBeInTheDocument()

    await user.click(chip('Needs follow-up'))
    expect(await companies()).toEqual(['Sample Labs', 'Sample Health'])
    expect(chip('Needs a pre-read')).toHaveAttribute('aria-pressed', 'false')

    await user.click(chip('Needs follow-up'))
    expect(await companies()).toHaveLength(5)
    expect(search()).toBe('?look=table&time=week')
  })

  it('"Needs follow-up" shows last week’s too while today is here, as Board and the line at the top', async () => {
    const { user } = open(`${TABLE}&show=needs_follow_up`)
    expect((await table()).slice(1).map((cells) => [cells[0], cells[1], cells[5]])).toEqual([
      ['Fri 4 Dec, 3:00 pm', 'Sample Labs', 'Needs follow-up'],
      ['Mon 3:00 pm', 'Sample Health', 'Needs follow-up'],
    ])
    // The same number three times.
    expect(screen.getByText('2 client meetings')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '2 follow-ups waiting' })).toBeInTheDocument()
    await user.click(look('Board'))
    expect(
      await screen.findByRole('list', { name: 'Needs follow-up, 2 client meetings' }),
    ).toBeInTheDocument()
    await user.click(look('Table'))
    await table()

    // Another week has its own only.
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(
      await screen.findByRole('heading', { name: 'No follow-ups waiting this week.' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    await waitFor(async () => {
      expect(await companies()).toEqual(['Sample Labs'])
    })
  })

  it('"Needs follow-up" with none waiting says what Board says', async () => {
    open(`${TABLE}&show=needs_follow_up`, { meetings: [LOGISTICS_WEDNESDAY] })
    expect(
      await screen.findByRole('heading', { name: 'No follow-ups waiting.' }),
    ).toBeInTheDocument()
  })

  it('cancelled meetings show only with their own', async () => {
    const { user } = open(`${TABLE}&show=cancelled`)
    expect((await table()).slice(1)).toEqual([
      ['Fri 9:00 am', 'Sample Health', 'Sam', 'Teams', 'None', 'Cancelled'],
    ])
    await user.click(chip('Cancelled'))
    expect(await companies()).toHaveLength(5)
    expect(screen.queryByText('Cancelled', { selector: 'td *' })).toBeNull()
  })

  it('a filter that finds nothing says so, and can be let go', async () => {
    const { user, search } = open('/calendar?look=table&time=day&show=cancelled')
    expect(
      await screen.findByRole('heading', { name: 'No cancelled meetings on this day.' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear the filter' }))
    expect(await companies()).toEqual(['Northwind'])
    expect(search()).toBe('?look=table&time=day')
  })
})

describe('whose meetings', () => {
  it('starts on mine, and My team and All say whose each one is', async () => {
    const { user, server, search } = open()
    await table()
    expect(whose('My meetings')).toHaveAttribute('aria-checked', 'true')
    await user.click(whose('All'))
    await waitFor(() => {
      expect(screen.getByRole('columnheader', { name: 'Whose' })).toBeInTheDocument()
    })
    const rows = await table()
    expect(rows[0]).toEqual(['When', 'Company', 'Who', 'Where', 'Whose', 'Pre-read', 'Follow-up'])
    expect(rows.map((cells) => cells[4])).toEqual([
      'Whose',
      'You',
      'You',
      'You',
      'Priya',
      'You',
      'You',
    ])
    expect(search()).toBe('?look=table&time=week&who=all')
    const asked = sentTo(server, 'GET', RANGE_PATH).map((call) => call.search.get('who'))
    expect(asked).toEqual([null, 'all'])
    // A link opens the same, and the browser keeps none of it.
    expect(window.localStorage.getItem('calendar.view')).toBeNull()

    await user.click(whose('My meetings'))
    expect(await companies()).toHaveLength(5)
    expect(search()).toBe('?look=table&time=week')
    expect(sentTo(server, 'GET', RANGE_PATH)).toHaveLength(2)
  })

  it('shows the shape of other people’s rows while they load, never mine', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((done) => {
      release = done
    })
    const { user } = open(TABLE, {
      routes: async (call) => {
        if (call.path === RANGE_PATH && call.search.get('who') === 'team') await held
        return undefined
      },
    })
    await table()
    await user.click(whose('My team'))
    expect(screen.queryByRole('link', { name: 'Northwind' })).toBeNull()
    expect(screen.getByText('Loading.')).toBeInTheDocument()
    release?.()
    expect(await companies()).toHaveLength(6)
  })

  it('has no My team when HubSpot has no teams', async () => {
    open(TABLE, { range: (_, answer) => ({ ...answer, team_state: 'none_in_hubspot' }) })
    await table()
    expect(screen.queryByRole('radio', { name: 'My team' })).toBeNull()
    expect(whose('All')).toBeInTheDocument()
  })

  it('says why My team is empty, in the server’s words', async () => {
    const why = "You aren't in a HubSpot team yet, so My team is empty. All shows everyone's."
    open(`${TABLE}&who=team`, {
      range: ({ who }, answer) =>
        who === 'team' ? { ...answer, items: [], team_state: 'no_team', sentence: why } : answer,
    })
    expect(
      await screen.findByRole('heading', { name: 'No client meetings to show yet.' }),
    ).toBeInTheDocument()
    expect(screen.getAllByText(why)).toHaveLength(1)
    expect(screen.queryByText(/No client meetings this week/)).toBeNull()
  })
})

describe('opening a meeting', () => {
  it('a click anywhere on its row opens its panel, once', async () => {
    const { user, search, router } = open()
    await table()
    await user.click(screen.getByText('Wed 2:00 pm'))
    expect(await panel()).toHaveAccessibleName('Sample Logistics')
    expect(search()).toBe('?look=table&time=week&meeting=meeting%3A9005')
    // Back closes it, as on a phone.
    await act(() => router.navigate(-1))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(search()).toBe('?look=table&time=week')
  })

  it('a click on the company opens it once too', async () => {
    const { user, router } = open()
    await table()
    await user.click(link('Northwind'))
    await panel()
    await act(() => router.navigate(-1))
    expect(router.state.location.search).toBe('?look=table&time=week')
  })

  it('J and K move through the rows, Enter opens one, and the focus comes back to it', async () => {
    const { user, search } = open()
    await table()
    await user.keyboard('jj')
    expect(screen.getAllByRole('link', { name: 'Sample Health' })[0]).toHaveFocus()
    expect(screen.getByRole('row', { name: /Mon 3:00 pm/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await user.keyboard('k')
    expect(screen.getAllByRole('link', { name: 'Sample Logistics' })[0]).toHaveFocus()
    await user.keyboard('jj{Enter}')
    expect(await panel()).toHaveAccessibleName('Northwind')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(search()).toBe('?look=table&time=week')
    await waitFor(() => {
      expect(link('Northwind')).toHaveFocus()
    })
    // And J goes on from there.
    await user.keyboard('j')
    expect(screen.getAllByRole('link', { name: 'Sample Logistics' })[1]).toHaveFocus()
  })

  it('a teammate’s opens from its link too', async () => {
    const { user, search } = open(`${TABLE}&who=all`)
    await table()
    await user.click(screen.getByText('Wed 10:00 am'))
    expect(await panel()).toHaveTextContent('Sample Health kick-off')
    expect(search()).toContain(`meeting=${encodeURIComponent(TEAM_WEDNESDAY.key)}`)
    expect(search()).toContain('on=2026-12-09')
  })
})

describe('a row that leaves', () => {
  const NEEDS = `${TABLE}&show=needs_pre_read`
  const LABS = {
    ...LABS_THURSDAY,
    step: 'to_prepare',
    pre_read: null,
    button: 'draft_it',
  } as const
  /** One whose pre-read got ready. */
  const done = (item: MeetingRangeItem): MeetingRangeItem => ({
    ...item,
    step: 'ready',
    pre_read: { id: 'f0f0f0f0-0000-0000-0000-000000000005', status: 'draft', sent_at: null },
    button: 'open_pre_read',
  })
  /** The next answer, a minute later. */
  async function later(server: ReturnType<typeof open>['server'], meetings: MeetingRangeItem[]) {
    server.set({ meetings })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000)
    })
  }

  it('hands its focus to the next one, then to the days when none are left', async () => {
    const { user, server } = open(NEEDS, { meetings: [LOGISTICS_WEDNESDAY, LABS] })
    await table()
    await user.keyboard('j')
    expect(link('Sample Logistics')).toHaveFocus()

    await later(server, [done(LOGISTICS_WEDNESDAY), LABS])
    expect(await companies()).toEqual(['Sample Labs'])
    expect(link('Sample Labs')).toHaveFocus()
    expect(screen.getByRole('row', { name: /Sample Labs/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    await later(server, [done(LOGISTICS_WEDNESDAY), done(LABS)])
    expect(
      await screen.findByRole('heading', { name: 'No pre-reads missing this week.' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '7 to 13 December 2026' })).toHaveFocus()
  })

  it('while its panel is open, the panel keeps the focus and gives it to the next one', async () => {
    const { user, server } = open(NEEDS, { meetings: [LOGISTICS_WEDNESDAY, LABS] })
    await table()
    await user.keyboard('j{Enter}')
    const box = await panel()
    await later(server, [done(LOGISTICS_WEDNESDAY), LABS])
    await waitFor(() => {
      expect(box).toHaveTextContent('Ready. Its pre-read is ready.')
    })
    expect(box).toContainElement(document.activeElement as HTMLElement)
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(link('Sample Labs')).toHaveFocus()
    })
  })

  it('on a phone’s cards too', async () => {
    asPhone()
    const { server } = open(NEEDS, { meetings: [LOGISTICS_WEDNESDAY, LABS] })
    const card = await screen.findByRole('link', { name: /^Sample Logistics/ })
    act(() => {
      card.focus()
    })
    await later(server, [done(LOGISTICS_WEDNESDAY), LABS])
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /^Sample Labs/ })).toHaveFocus()
    })
  })
})

describe('nothing to show', () => {
  it('an empty week says so, with “Book a meeting”', async () => {
    const { user, search } = open(TABLE, { meetings: [] })
    expect(
      await screen.findByRole('heading', { name: 'No client meetings this week.' }),
    ).toBeInTheDocument()
    // The header's, then the table's own.
    const [, here] = screen.getAllByRole('button', { name: /^Book a meeting/ })
    await user.click(here)
    await waitFor(() => {
      expect(search()).toBe('?look=table&time=week&book=1')
    })
  })

  it('asks to connect Outlook first, where booking needs it', async () => {
    open(TABLE, {
      meetings: [],
      connection: NOT_CONNECTED,
      week: noWeek('not_connected'),
    })
    await screen.findByRole('heading', { name: 'No client meetings this week.' })
    expect(screen.getAllByRole('button', { name: 'Connect Outlook' })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /^Book a meeting/ })).toBeNull()
  })

  it('has no button for a Viewer', async () => {
    open(TABLE, { meetings: [], role: 'viewer' })
    await screen.findByRole('heading', { name: 'No client meetings this week.' })
    expect(screen.queryByRole('button', { name: /^(Book|Connect)/ })).toBeNull()
  })

  it.each([
    ['?look=table&time=month&month=2027-04', 'after the days we hold'],
    ['?look=table&time=week&week=2026-06-01', 'before them'],
    ['?look=table&time=month&month=2027-02', 'some of them'],
  ])('says which days Contour holds: %s (%s)', async (address) => {
    open(`/calendar${address}`)
    expect(
      await screen.findByRole('heading', {
        name: 'Contour holds meetings from 90 days back to 60 days ahead.',
      }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/^No client meetings/)).toBeNull()
  })

  it('says it over the rows when some of the days are held', async () => {
    open('/calendar?look=table&time=month', {
      range: (_, answer) => ({ ...answer, held_from: '2026-12-08' }),
    })
    expect(await companies()).not.toHaveLength(0)
    expect(
      screen.getByText('Contour holds meetings from 90 days back to 60 days ahead.'),
    ).toBeInTheDocument()
  })

  it('says why in the server’s words, over what it still has', async () => {
    const why = "HubSpot isn't connected. The ones booked or typed in here still show."
    open(TABLE, {
      range: (_, answer) => ({ ...answer, meetings_state: 'off', sentence: why }),
    })
    expect(await companies()).toHaveLength(5)
    expect(screen.getByText(why)).toBeInTheDocument()
  })

  it('says so when HubSpot didn’t answer last time', async () => {
    const why = "HubSpot didn't answer, so these are from 9:02 am."
    open(TABLE, { range: (_, answer) => ({ ...answer, sync_problem: why }) })
    await table()
    expect(screen.getByText(why)).toBeInTheDocument()
  })

  it('a read that failed says so, and Try again brings the rows', async () => {
    let down = true
    const { user } = open(TABLE, {
      range: (_, answer) =>
        down ? refused(500, 'broken', 'Broken', 'It broke on our side.') : answer,
    })
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 10_000 })
    expect(screen.getByText(/The client meetings couldn't be loaded\./)).toBeInTheDocument()
    // Whose meetings is still there, so someone else's can be tried.
    expect(whose('All')).toBeInTheDocument()
    down = false
    await user.click(again)
    expect(await companies()).toHaveLength(5)
  })
})

describe('a switch of look', () => {
  it('asks for nothing, is in the address, and opens the page next time', async () => {
    const { user, server, search } = open('/calendar')
    await screen.findByRole('button', { name: /^Sample Logistics growth plans/ })
    const before = server.sent.length
    await user.click(look('Table'))
    expect(await companies()).toHaveLength(5)
    expect(search()).toBe('?look=table&time=week')
    expect(server.sent.slice(before).filter((call) => call.path !== WEEK_PATH)).toEqual([])
    expect(server.sent).toHaveLength(before)
    expect(JSON.parse(window.localStorage.getItem('calendar.view') ?? '')).toEqual({
      look: 'table',
      time: 'week',
    })

    await user.click(look('Calendar'))
    expect(
      await screen.findByRole('button', { name: /^Sample Logistics growth plans/ }),
    ).toBeInTheDocument()
    expect(server.sent).toHaveLength(before)
  })

  it('keeps whose meetings and the filter for when Table comes back', async () => {
    const { user } = open(`${TABLE}&who=all&show=needs_follow_up`)
    await table()
    await user.click(look('Calendar'))
    await waitFor(() => {
      expect(screen.queryByRole('table')).toBeNull()
    })
    await user.click(look('Table'))
    expect(await companies()).toEqual(['Sample Labs', 'Sample Health'])
    expect(whose('All')).toHaveAttribute('aria-checked', 'true')
  })

  it('dims the rows while other days load, and says the new days', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((done) => {
      release = done
    })
    const { user } = open(TABLE, {
      routes: async (call) => {
        if (call.path === RANGE_PATH && call.search.get('start') === '2026-12-14') await held
        return undefined
      },
    })
    await table()
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(await screen.findByRole('heading', { name: '14 to 20 December 2026' })).toBeVisible()
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
    // Still named for the days its rows are of.
    expect(screen.getByRole('table')).toHaveAccessibleName('Client meetings, 7 to 13 December 2026')
    release?.()
    expect((await table()).slice(1).map((cells) => cells.slice(0, 2))).toEqual([
      ['Tue 9:30 am', 'Northwind'],
    ])
  })

  it('isn’t there without the Meetings tick, and a link to Table opens Calendar', async () => {
    open(TABLE, { features: ['calendar.book'] })
    await screen.findByRole('button', { name: /^Team stand-up/ })
    expect(screen.queryByRole('radiogroup', { name: 'Show the meetings as' })).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('isn’t there while Meetings are turned off', async () => {
    open(TABLE, {
      range: () =>
        refused(409, 'meeting_forms_off', 'Off', 'Meetings are off. An admin turns them on.'),
    })
    await screen.findByRole('button', { name: /^Team stand-up/ })
    expect(screen.queryByRole('radiogroup', { name: 'Show the meetings as' })).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('Today, D, W and M work here too, and J moves nothing in an empty table', async () => {
    const { user, search } = open('/calendar?look=table&time=week&week=2026-12-14', {
      meetings: [],
    })
    await screen.findByRole('heading', { name: 'No client meetings this week.' })
    await user.keyboard('j')
    await user.keyboard('t')
    await waitFor(() => {
      expect(search()).toBe('?look=table&time=week')
    })
    await user.keyboard('m')
    await waitFor(() => {
      expect(search()).toBe('?look=table&time=month')
    })
    expect(
      await screen.findByRole('heading', { name: 'No client meetings this month.' }),
    ).toBeInTheDocument()
  })
})

describe('on a phone', () => {
  beforeEach(() => {
    asPhone()
  })

  it('each meeting is a card, and the whole of it opens the meeting', async () => {
    const { user } = open()
    const list = await screen.findByRole('list', { name: 'Client meetings, 7 to 13 December 2026' })
    const cards = within(list).getAllByRole('link')
    expect(cards.map((card) => card.getAttribute('data-event-id'))).toHaveLength(5)
    expect(screen.queryByRole('table')).toBeNull()
    const card = within(list).getByRole('link', { name: 'Sample Logistics Wed 2:00 pm' })
    expect(card).toHaveAccessibleDescription(
      'Sam, Priya · Teams Pre-read Not started Follow-up Not yet',
    )
    await user.click(card)
    expect(await panel()).toHaveTextContent('Sample Logistics growth plans')
  })

  it('says whose each one is on All', async () => {
    open(`${TABLE}&who=all`)
    const card = await screen.findByRole('link', { name: 'Sample Health Wed 10:00 am' })
    expect(card).toHaveTextContent('Sam · Teams · Priya')
  })

  it('has its order in a list, and the same filters', async () => {
    const { user, search } = open()
    await screen.findByRole('link', { name: 'Northwind Tue 10:00 am' })
    const sort = screen.getByRole('combobox', { name: 'Sort' })
    expect(sort).toHaveTextContent('Sort: Soonest first')
    fireEvent.keyDown(sort, { key: 'Enter' })
    await user.click(await screen.findByRole('option', { name: 'Company' }))
    await waitFor(() => {
      expect(search()).toBe('?look=table&time=week&sort=company')
    })
    expect(
      screen.getAllByRole('link').map((card) => card.getAttribute('aria-labelledby') !== null),
    ).toContain(true)
    expect(sort).toHaveTextContent('Sort: Company')
    await user.click(chip('Needs follow-up'))
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Northwind Tue 10:00 am' })).toBeNull()
    })
    expect(screen.getByRole('link', { name: 'Sample Health Mon 3:00 pm' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sample Labs Fri 4 Dec, 3:00 pm' })).toBeInTheDocument()
  })

  it('an empty week says so, with “Book a meeting”', async () => {
    open(TABLE, { meetings: [] })
    await screen.findByRole('heading', { name: 'No client meetings this week.' })
    expect(screen.getAllByRole('button', { name: /^Book a meeting/ })).toHaveLength(2)
  })
})

it('a meeting that changes changes in its row, where it is', async () => {
  const ready: MeetingRangeItem = {
    ...LOGISTICS_WEDNESDAY,
    step: 'ready',
    pre_read: { id: 'f0f0f0f0-0000-0000-0000-000000000005', status: 'draft', sent_at: null },
    button: 'open_pre_read',
  }
  const { server } = open()
  await table()
  server.set({
    meetings: MEETINGS.map((item) => (item.key === ready.key ? ready : item)),
  })
  // The steps are asked for again once a minute.
  await act(() => vi.advanceTimersByTimeAsync(61_000))
  await waitFor(() => {
    expect(screen.getByRole('row', { name: /Wed 2:00 pm/ })).toHaveTextContent('ReadyNot yet')
  })
})
