/**
 * Calendar's two switches and its days (PLAN-V41 T2-2, choices 10, 16 and 28), against a fake
 * backend, at a laptop's width and a phone's. It is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * - **The view is in the address:** a reload and a link open the same one, an old `?week=` link
 *   still opens its week, and the last choice is kept in the browser.
 * - **Each time:** the grid of a day and of a week, a month with "+2 more", and a list by day on a
 *   phone. Previous, Next and Today in each.
 * - **The keys** N, T, D, W, M, J, K and Enter, and when they do nothing.
 * - **A switch asks for nothing** when the same days are here already.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import {
  browserIn,
  calendarServer,
  RANGE_PATH,
  sentTo,
  WEEK_PATH,
  WITH_MEETINGS,
  type CalendarServerOptions,
} from './fake-server'
import { event, EVENTS, MELBOURNE, noWeek, NOW, weekOut } from './fixtures'
import { MEETINGS } from './fixtures-meetings'
import CalendarPage from './index'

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

const days = (name: string): Promise<HTMLElement> =>
  screen.findByRole('heading', { level: 2, name })
const time = (name: string): HTMLElement =>
  within(screen.getByRole('radiogroup', { name: 'Show a day, a week or a month' })).getByRole(
    'radio',
    { name },
  )
const press = (name: string): HTMLElement => screen.getByRole('button', { name })
const settled = async (slot: string): Promise<HTMLElement> => {
  const box = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)
    if (!found || found.getAttribute('aria-busy')) throw new Error('Not settled')
    return found
  })
  return box
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
})

afterEach(() => {
  window.localStorage.clear()
})

describe('the view in the address', () => {
  it('opens on the week, and a switch of time is in the address and kept', async () => {
    const { user, search, router } = open()
    await settled('week-grid')
    expect(search()).toBe('')
    expect(time('Week')).toHaveAttribute('aria-checked', 'true')

    await user.click(time('Month'))
    expect(await days('December 2026')).toBeInTheDocument()
    expect(search()).toBe('?look=calendar&time=month')
    expect(router.state.historyAction).toBe('REPLACE')
    expect(JSON.parse(window.localStorage.getItem('calendar.view') ?? '')).toEqual({
      look: 'calendar',
      time: 'month',
    })
  })

  it.each([
    ['?time=day', 'Tuesday 8 December 2026', 'Day'],
    ['?look=calendar&time=day&day=2026-12-10', 'Thursday 10 December 2026', 'Day'],
    ['?day=2026-12-10', 'Thursday 10 December 2026', 'Day'],
    ['?look=calendar&time=week&week=2026-12-14', '14 to 20 December 2026', 'Week'],
    ['?look=calendar&time=month&month=2027-01', 'January 2027', 'Month'],
    // An old link, as it always was.
    ['?week=2026-12-16', '14 to 20 December 2026', 'Week'],
  ])('a link opens the same view: %s', async (address, heading, name) => {
    // Whatever this browser kept.
    window.localStorage.setItem('calendar.view', '{"look":"calendar","time":"month"}')
    const { search } = open(`/calendar${address}`)
    expect(await days(heading)).toBeInTheDocument()
    expect(time(name)).toHaveAttribute('aria-checked', 'true')
    expect(search()).toBe(address)
  })

  it('a plain address opens on the last choice, and says it, so a copy of it opens the same', async () => {
    window.localStorage.setItem('calendar.view', '{"look":"calendar","time":"month"}')
    const { search } = open()
    expect(await days('December 2026')).toBeInTheDocument()
    await waitFor(() => {
      expect(search()).toBe('?look=calendar&time=month')
    })
  })

  it('keeps what else the address asks for', async () => {
    window.localStorage.setItem('calendar.view', '{"look":"calendar","time":"day"}')
    const { search } = open('/calendar?book=1', { features: ['calendar.book'] })
    await waitFor(() => {
      expect(search()).toBe('?book=1&look=calendar&time=day')
    })
  })

  it('a second press goes on from the first, before the page is drawn again', async () => {
    const { search } = open()
    await settled('week-grid')
    // In one step, as two fast presses on a slow phone are.
    act(() => {
      screen.getByRole('radio', { name: 'Table' }).click()
      time('Month').click()
    })
    expect(search()).toBe('?look=table&time=month')
    act(() => {
      press('Next month').click()
      press('Next month').click()
      press('Next month').click()
    })
    expect(search()).toBe('?look=table&time=month&month=2027-03')
    // The same by key, and back to now.
    act(() => {
      fireEvent.keyDown(document.body, { key: 't' })
      fireEvent.keyDown(document.body, { key: 'd' })
      fireEvent.keyDown(document.body, { key: 'w' })
    })
    expect(search()).toBe('?look=table&time=week')
  })

  it('two quick presses both count, before the page has drawn the first', async () => {
    const { search } = open()
    await settled('week-grid')
    act(() => {
      fireEvent.click(screen.getByRole('radio', { name: 'Board' }))
      fireEvent.keyDown(document.body, { key: 'd' })
    })
    await waitFor(() => {
      expect(document.querySelector('[data-slot="board-view"]')).not.toBeNull()
    })
    expect(search()).toBe('?look=board&time=day')
    expect(JSON.parse(window.localStorage.getItem('calendar.view') ?? '')).toEqual({
      look: 'board',
      time: 'day',
    })
    act(() => {
      fireEvent.click(press('Next day'))
      fireEvent.click(press('Next day'))
    })
    expect(await days('Thursday 10 December 2026')).toBeInTheDocument()
    expect(search()).toBe('?look=board&time=day&day=2026-12-10')
  })

  it('a look this person can’t have opens as Calendar', async () => {
    open('/calendar?look=table&time=week', { features: ['calendar.book'] })
    expect(await settled('week-grid')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup', { name: 'Show the meetings as' })).toBeNull()
  })
})

describe('Previous, Next and Today', () => {
  it('move a day at a time in Day, and a switch back to Week stays there', async () => {
    const { user, search, server } = open('/calendar?time=day')
    await settled('week-grid')
    expect(press('Today')).toBeDisabled()

    await user.click(press('Next day'))
    expect(await days('Wednesday 9 December 2026')).toBeInTheDocument()
    expect(search()).toBe('?time=day&look=calendar&day=2026-12-09')
    // The same week: nothing more is asked for.
    expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(1)
    expect(sentTo(server, 'GET', RANGE_PATH)).toHaveLength(1)

    for (let times = 0; times < 5; times += 1) await user.click(press('Next day'))
    expect(await days('Monday 14 December 2026')).toBeInTheDocument()
    await user.click(time('Week'))
    expect(await days('14 to 20 December 2026')).toBeInTheDocument()
    await user.click(time('Day'))
    expect(await days('Monday 14 December 2026')).toBeInTheDocument()

    await user.click(press('Today'))
    expect(await days('Tuesday 8 December 2026')).toBeInTheDocument()
    expect(press('Today')).toBeDisabled()
  })

  it('move a month at a time in Month, across a year', async () => {
    const { user, search, server } = open('/calendar?time=month')
    await settled('month-grid')
    await user.click(press('Next month'))
    expect(await days('January 2027')).toBeInTheDocument()
    expect(search()).toBe('?time=month&look=calendar&month=2027-01')
    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH).at(-1)?.search.toString()).toBe(
        'start=2026-12-28&days=35',
      )
    })
    expect(sentTo(server, 'GET', RANGE_PATH).at(-1)?.search.toString()).toBe(
      'start=2026-12-28&days=35',
    )
    await user.click(press('Previous month'))
    await user.click(press('Previous month'))
    expect(await days('November 2026')).toBeInTheDocument()
    await user.click(press('Today'))
    expect(await days('December 2026')).toBeInTheDocument()
  })
})

describe('Day', () => {
  it('is the week’s grid with one column, on today', async () => {
    open('/calendar?time=day')
    const grid = await settled('week-grid')
    expect(grid).toHaveAccessibleName('Tuesday 8 December 2026, hour by hour')
    expect(within(grid).getAllByRole('heading', { level: 3 })).toHaveLength(1)
    const names = [...document.querySelectorAll('[data-calendar-event]')].map((button) =>
      button.getAttribute('aria-label'),
    )
    // Tuesday's own events only, the client meeting with its step.
    expect(names).toHaveLength(3)
    expect(names[0]).toMatch(/^Northwind fit-out meeting, .*Booked here for Northwind, Ready$/)
  })

  it('an empty day says so', async () => {
    open('/calendar?time=day&day=2026-12-12')
    await settled('week-grid')
    expect(screen.getByText('Nothing in your Outlook on this day.')).toBeInTheDocument()
  })
})

describe('Month', () => {
  it('is five weeks for December, with three events a day, then how many more', async () => {
    const many = [8, 9, 10, 11, 12].map((hour) => {
      const at = Date.UTC(2026, 11, 16, hour - 11)
      return event({
        id: `e-many-${String(hour)}`,
        title: `Call ${String(hour)}`,
        starts_at: new Date(at).toISOString(),
        ends_at: new Date(at + 30 * 60_000).toISOString(),
      })
    })
    const { user, router, search } = open('/calendar?time=month', {
      week: weekOut([...EVENTS, ...many]),
    })
    const grid = await settled('month-grid')
    expect(grid).toHaveAccessibleName('December 2026, day by day')
    expect(within(grid).getAllByRole('heading', { level: 3 })).toHaveLength(35)
    const more = within(grid).getByRole('button', { name: '+2 more on Wednesday 16 December' })

    // It opens that day, and that isn't a choice to keep.
    await user.click(more)
    // The button has gone, so the day's own heading has the focus.
    expect(await days('Wednesday 16 December 2026')).toHaveFocus()
    expect(search()).toBe('?time=day&look=calendar&day=2026-12-16')
    expect(window.localStorage.getItem('calendar.view')).toBeNull()

    // Another day is no step, and Back goes to the month.
    await user.click(press('Next day'))
    expect(await days('Thursday 17 December 2026')).not.toHaveFocus()
    await act(() => router.navigate(-1))
    expect(await days('December 2026')).toBeInTheDocument()
    expect(search()).toBe('?time=month')
  })

  it('has six weeks for a month that needs them, and says what is empty', async () => {
    open('/calendar?time=month&month=2027-05', { meetings: [] })
    const grid = await settled('month-grid')
    expect(within(grid).getAllByRole('heading', { level: 3 })).toHaveLength(42)
    expect(screen.getByText('Nothing in your Outlook this month.')).toBeInTheDocument()
  })
})

describe('the keys', () => {
  it('D, W, M and T change the days, and N books', async () => {
    const { user, search } = open()
    await settled('week-grid')
    await user.keyboard('m')
    expect(await days('December 2026')).toBeInTheDocument()
    await user.keyboard('d')
    expect(await days('Tuesday 8 December 2026')).toBeInTheDocument()
    await user.click(press('Next day'))
    expect(await days('Wednesday 9 December 2026')).toBeInTheDocument()
    await user.keyboard('t')
    expect(await days('Tuesday 8 December 2026')).toBeInTheDocument()
    await user.keyboard('w')
    expect(await days('7 to 13 December 2026')).toBeInTheDocument()
    await user.keyboard('n')
    await waitFor(() => {
      expect(search()).toContain('book=1')
    })
  })

  it('are shown on the buttons', async () => {
    open()
    await settled('week-grid')
    expect(press('Book a meeting')).toHaveAttribute('aria-keyshortcuts', 'N')
    expect(press('Today')).toHaveAttribute('aria-keyshortcuts', 'T')
    expect(time('Day')).toHaveAttribute('aria-keyshortcuts', 'D')
    expect(time('Week')).toHaveAttribute('aria-keyshortcuts', 'W')
    expect(time('Month')).toHaveAttribute('aria-keyshortcuts', 'M')
    expect([...document.querySelectorAll('kbd')].map((key) => key.textContent)).toEqual([
      'N',
      'D',
      'W',
      'M',
      'T',
      'J',
      'K',
      'Enter',
    ])
  })

  it('do nothing with Ctrl, while a card is open, or for a Viewer’s N', async () => {
    const { user, search } = open('/calendar', { role: 'viewer' })
    await settled('week-grid')
    await user.keyboard('n')
    await user.keyboard('{Control>}m{/Control}')
    expect(search()).toBe('')

    await user.click(screen.getByRole('button', { name: /^Team stand-up/ }))
    await screen.findByRole('dialog')
    await user.keyboard('m')
    expect(search()).toBe('')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await user.keyboard('m')
    expect(await days('December 2026')).toBeInTheDocument()
  })

  it('do nothing while someone types', async () => {
    const { search } = open()
    await settled('week-grid')
    const box = document.createElement('textarea')
    document.body.append(box)
    box.focus()
    fireEvent.keyDown(box, { key: 'm' })
    fireEvent.keyDown(box, { key: 'd' })
    expect(search()).toBe('')
    box.remove()
  })

  it('J and K reach “+2 more” in no one’s place: they move between events', async () => {
    const { user } = open('/calendar?time=month')
    await settled('month-grid')
    await user.keyboard('j')
    const first = document.activeElement
    expect(first).toHaveAttribute('data-calendar-event')
    await user.keyboard('jk')
    expect(document.activeElement).toBe(first)
  })
})

describe('what is asked for', () => {
  it('this week once, for Calendar’s three times of the same days', async () => {
    const { user, server } = open()
    await settled('week-grid')
    await user.click(time('Day'))
    await days('Tuesday 8 December 2026')
    await user.click(time('Week'))
    await days('7 to 13 December 2026')
    expect(sentTo(server, 'GET', WEEK_PATH).map(({ search }) => search.toString())).toEqual([''])
    expect(sentTo(server, 'GET', RANGE_PATH).map(({ search }) => search.toString())).toEqual([''])
  })

  it('client meetings are never asked for without the Meetings tick', async () => {
    const { server } = open('/calendar', { features: ['calendar.book'] })
    await settled('week-grid')
    expect(sentTo(server, 'GET', RANGE_PATH)).toHaveLength(0)
  })
})

describe('on a phone', () => {
  beforeEach(() => {
    asPhone()
  })

  it('a day, a week and a month are each a list by day', async () => {
    const { user } = open()
    const week = await screen.findByRole('list', { name: '7 to 13 December 2026' })
    expect(within(week).getAllByRole('heading', { level: 3 })).toHaveLength(7)

    await user.click(time('Month'))
    const month = await screen.findByRole('list', { name: 'December 2026' })
    await waitFor(() => {
      expect(within(month).getByText('Coffee with Sam')).toBeInTheDocument()
    })
    // A month's list has only the days with something on them, and today.
    const headings = within(month)
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent)
    expect(headings).toContain('Tuesday 8 DecemberToday')
    expect(headings).toContain('Tuesday 15 December')
    expect(headings).not.toContain('Saturday 12 December')

    await user.click(time('Day'))
    const day = await screen.findByRole('list', { name: 'Tuesday 8 December 2026' })
    expect(within(day).getAllByRole('heading', { level: 3 })).toHaveLength(1)
    expect(document.querySelector('[data-slot="week-grid"]')).toBeNull()
  })

  it('Today brings today to the top of a list, from these days and from others', async () => {
    const { user } = open('/calendar?time=month')
    await screen.findByRole('list', { name: 'December 2026' })
    const brought = vi.spyOn(Element.prototype, 'scrollIntoView')
    await user.click(press('Today'))
    expect(document.activeElement).toHaveTextContent('Tuesday 8 December')
    expect(brought).toHaveBeenCalledTimes(1)

    await user.click(press('Next month'))
    await days('January 2027')
    expect(brought).toHaveBeenCalledTimes(1)
    await user.click(press('Today'))
    await screen.findByRole('list', { name: 'December 2026' })
    await waitFor(() => {
      expect(document.activeElement).toHaveTextContent('Tuesday 8 December')
    })
    expect(brought).toHaveBeenCalledTimes(2)
    // One day is all there is in Day.
    await user.click(time('Day'))
    expect(press('Today')).toBeDisabled()
  })

  it('each client meeting’s row has its step and its next step', async () => {
    open()
    const week = await screen.findByRole('list', { name: '7 to 13 December 2026' })
    await waitFor(() => {
      expect(week).toHaveTextContent('To prepare')
    })
    const row = within(week)
      .getAllByRole('listitem')
      .find((item) => item.getAttribute('data-step') === 'to_prepare')
    if (!row) throw new Error('No row to prepare')
    expect(row).toHaveTextContent('Sample Logistics growth plans')
    expect(
      within(row)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Draft it: Sample Logistics growth plans'])
    expect(within(row).getByRole('link', { name: /^Open/ })).toHaveAttribute(
      'href',
      '/calendar?meeting=meeting%3A9005',
    )
  })
})

it('a reload opens the same view (the address is all of it)', async () => {
  const first = open('/calendar?time=month&month=2027-01')
  await settled('month-grid')
  const address = `/calendar${first.search()}`
  act(() => {
    first.unmount()
  })
  open(address)
  expect(await days('January 2027')).toBeInTheDocument()
})

it('without Outlook, the same switches and days', async () => {
  const { user } = open('/calendar', { week: noWeek('not_connected'), meetings: MEETINGS })
  await settled('week-grid')
  await user.click(time('Month'))
  expect(await settled('month-grid')).toBeInTheDocument()
})
