/**
 * Booking from an empty time (PLAN-V41 T2-10, choice 26), against a fake backend, at a laptop's
 * width and a phone's. It is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * - **Day and Week:** a click opens the form on that half hour. Nothing opens for a time that has
 *   passed, and the pointer shows the time first.
 * - **Month:** a click on a day's empty room opens the form on that day.
 * - **Each day's "Book"** does it with a keyboard, in the grid and in the list by day.
 * - **Only an empty time does it:** an event keeps its own click, a click that closes an event's
 *   card only does that, and a double click opens one form that stays.
 * - **Only for someone who can book,** once their days are known.
 *
 * Made-up names only: Northwind, Sample Logistics, Jo Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { bookingServer, forgetBookings, type BookingServerOptions } from './booking/fake-server'
import { BOOKING_WORDS, draftFor, inMelbourne } from './booking/fixtures'
import { browserIn, outlookDown, WITH_MEETINGS } from './fake-server'
import { event, EVENTS, MELBOURNE, NOT_CONNECTED, NOW, noWeek, weekOut } from './fixtures'
import CalendarPage from './index'

function open(path = '/calendar', options: BookingServerOptions = {}) {
  const server = bookingServer({ features: WITH_MEETINGS, draft: draftFor, ...options })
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

const settled = (slot: string): Promise<HTMLElement> =>
  waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)
    if (!found || found.getAttribute('aria-busy')) throw new Error('Not settled')
    return found
  })

/** A day's empty times on the grid. */
function emptyOn(day: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-day="${day}"] [data-slot="empty-times"]`)
  if (!found) throw new Error(`No empty times on ${day}`)
  return found
}

/** Where a time is in its day's column: 48px an hour, and a little under the line. */
const at = (time: string): { clientY: number } => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return { clientY: (hours + minutes / 60) * 48 + 3 }
}

/** A press with a mouse, as a browser tells it. */
function press(target: HTMLElement, where: { clientY: number } = { clientY: 0 }): void {
  fireEvent.pointerDown(target, where)
  fireEvent.pointerUp(target, where)
  fireEvent.click(target, where)
}

const form = (): Promise<HTMLElement> => screen.findByRole('dialog', { name: 'Book a meeting' })
const noForm = (): void => {
  expect(screen.queryByRole('dialog', { name: 'Book a meeting' })).toBeNull()
}
const mark = (): string | null =>
  document.querySelector('[data-slot="empty-time"]')?.textContent ?? null
const bookButtons = (): string[] =>
  screen.queryAllByRole('button', { name: /^Book on / }).map((button) => button.textContent)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
  forgetBookings()
})

afterEach(() => {
  forgetBookings()
  window.localStorage.clear()
})

describe('a click on an empty time in Week', () => {
  it('opens the form on that half hour, and the address says it', async () => {
    const { server, search } = open()
    await settled('week-grid')
    // Twenty minutes past two is in the half hour from two.
    press(emptyOn('2026-12-11'), at('14:20'))

    const card = await form()
    expect(search()).toBe('?book=2026-12-11T14%3A00')
    await waitFor(() => {
      expect(server.drafts()).toEqual([{ day: '2026-12-11', time: '14:00' }])
    })
    expect(await within(card).findByLabelText('Day')).toHaveValue('2026-12-11')
    expect(within(card).getByLabelText('Time')).toHaveValue('14:00')
    expect(server.booked()).toEqual([])
  })

  it.each([
    ['on a day that has passed', '2026-12-07', '16:00'],
    ['earlier today', '2026-12-08', '8:00'],
    ['in the half hour it is now', '2026-12-08', '10:10'],
  ])('does nothing %s', async (_name, day, time) => {
    const { search } = open()
    await settled('week-grid')
    fireEvent.pointerMove(emptyOn(day), at(time))
    expect(mark()).toBeNull()
    press(emptyOn(day), at(time))
    expect(search()).toBe('')
    noForm()
  })

  it('opens the next half hour of today', async () => {
    const { search } = open()
    await settled('week-grid')
    press(emptyOn('2026-12-08'), at('11:30'))
    await form()
    expect(search()).toBe('?book=2026-12-08T11%3A30')
  })

  it('the pointer shows the time a click would book, and lets go of it', async () => {
    open()
    await settled('week-grid')
    const friday = emptyOn('2026-12-11')
    fireEvent.pointerMove(friday, at('14:20'))
    expect(mark()).toBe('Book 2:00 pm')
    fireEvent.pointerMove(friday, at('14:40'))
    expect(mark()).toBe('Book 2:30 pm')
    fireEvent.pointerLeave(friday)
    expect(mark()).toBeNull()
  })

  it('a time that passes while the pointer rests on it is let go of', async () => {
    open()
    await settled('week-grid')
    fireEvent.pointerMove(emptyOn('2026-12-08'), at('10:30'))
    expect(mark()).toBe('Book 10:30 am')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16 * 60_000)
    })
    expect(mark()).toBeNull()
  })

  it('a finger sees no mark: its tap opens the form at once', async () => {
    const { search } = open()
    await settled('week-grid')
    const friday = emptyOn('2026-12-11')
    fireEvent.pointerMove(friday, { ...at('14:20'), pointerType: 'touch' })
    expect(mark()).toBeNull()
    press(friday, at('14:20'))
    await form()
    expect(search()).toBe('?book=2026-12-11T14%3A00')
  })

  it('another empty time after Escape is another form', async () => {
    const { user, server, search } = open()
    await settled('week-grid')
    press(emptyOn('2026-12-11'), at('14:00'))
    await form()
    await user.keyboard('{Escape}')
    await waitFor(noForm)
    expect(search()).toBe('')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    press(emptyOn('2026-12-11'), at('15:30'))
    expect(await within(await form()).findByLabelText('Time')).toHaveValue('15:30')
    expect(server.drafts().at(-1)).toEqual({ day: '2026-12-11', time: '15:30' })
  })
})

describe('only an empty time does it', () => {
  it('an event keeps its own click, and a click that closes its card only does that', async () => {
    const { user, search } = open()
    await settled('week-grid')
    await user.click(screen.getByRole('button', { name: /^Team stand-up/ }))
    await screen.findByRole('dialog')
    expect(search()).toBe('')

    // The press closes the small card as it goes down. The click that follows opens nothing.
    press(emptyOn('2026-12-11'), at('14:00'))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(search()).toBe('')

    press(emptyOn('2026-12-11'), at('14:00'))
    await form()
  })

  it('a double click opens one form, and it stays', async () => {
    const { server } = open()
    await settled('week-grid')
    press(emptyOn('2026-12-11'), at('14:00'))
    const card = await form()
    // The second press lands on what is round the card by now.
    fireEvent.pointerDown(document.body)
    fireEvent.click(document.body)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(card).toBeVisible()
    expect(server.drafts()).toHaveLength(1)
  })
})

describe('Day', () => {
  it('has the same empty times', async () => {
    const { search } = open('/calendar?time=day&day=2026-12-09')
    await settled('week-grid')
    press(emptyOn('2026-12-09'), at('9:30'))
    await form()
    expect(search()).toBe('?time=day&day=2026-12-09&book=2026-12-09T09%3A30')
  })
})

describe('each day’s own "Book"', () => {
  it('is in the heading of each day from today on, and opens the form on that day', async () => {
    const { user, server, search } = open()
    await settled('week-grid')
    expect(bookButtons()).toEqual([
      'Book on Tuesday 8 December',
      'Book on Wednesday 9 December',
      'Book on Thursday 10 December',
      'Book on Friday 11 December',
      'Book on Saturday 12 December',
      'Book on Sunday 13 December',
    ])
    act(() => {
      screen.getByRole('button', { name: 'Book on Wednesday 9 December' }).focus()
    })
    await user.keyboard('{Enter}')

    const card = await form()
    expect(search()).toBe('?book=2026-12-09')
    // The day is there and the time isn't: nobody guesses one.
    expect(await within(card).findByText(BOOKING_WORDS.timeMissing)).toBeVisible()
    expect(within(card).getByLabelText('Day')).toHaveValue('2026-12-09')
    expect(within(card).getByLabelText('Time')).toHaveValue('')
    expect(server.drafts()).toEqual([{ day: '2026-12-09' }])

    // The focus goes back to the day it came from.
    await user.keyboard('{Escape}')
    await waitFor(noForm)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Book on Wednesday 9 December' })).toHaveFocus()
    })
  })

  it('is in the list by day on a phone too, where there is no grid', async () => {
    asPhone()
    const { user, search } = open()
    await screen.findByRole('list', { name: '7 to 13 December 2026' })
    await waitFor(() => {
      expect(bookButtons()).toHaveLength(6)
    })
    expect(document.querySelector('[data-slot="empty-times"]')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Book on Friday 11 December' }))
    await form()
    expect(search()).toBe('?book=2026-12-11')
  })
})

describe('Month', () => {
  const dayBox = (day: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(
      `[data-slot="month-grid"] [data-day="${day}"]`,
    )
    if (!found) throw new Error(`No ${day}`)
    return found
  }

  it('a click on a day’s empty room opens the form on that day', async () => {
    const { server, search } = open('/calendar?time=month')
    await settled('month-grid')
    press(dayBox('2026-12-16'))
    await form()
    expect(search()).toBe('?time=month&book=2026-12-16')
    await waitFor(() => {
      expect(server.drafts()).toEqual([{ day: '2026-12-16' }])
    })
  })

  it('does nothing on a day that has passed, and “+2 more” still opens its day', async () => {
    const many = [11, 12, 13, 14, 15].map((hour) =>
      event({
        id: `e-many-${String(hour)}`,
        title: `Call ${String(hour)}`,
        starts_at: inMelbourne('2026-12-16', `${String(hour)}:00`),
        ends_at: inMelbourne('2026-12-16', `${String(hour)}:30`),
      }),
    )
    const { user, search } = open('/calendar?time=month', { week: weekOut([...EVENTS, ...many]) })
    await settled('month-grid')
    press(dayBox('2026-12-07'))
    expect(search()).toBe('?time=month')
    await user.click(screen.getByRole('button', { name: '+2 more on Wednesday 16 December' }))
    await waitFor(() => {
      expect(search()).toContain('time=day')
    })
    expect(search()).not.toContain('book=')
    noForm()
  })

  it('an event’s own card, and a press inside it, open no form', async () => {
    const { user, search } = open('/calendar?time=month')
    await settled('month-grid')
    await user.click(within(dayBox('2026-12-09')).getByRole('button', { name: /^Lunch with Pat/ }))
    const card = await screen.findByRole('dialog')
    // React tells the day's box of it, though the card is drawn elsewhere on the page.
    fireEvent.click(card)
    expect(search()).toBe('?time=month')
    noForm()
  })

  it('adds no stop for the keyboard: N books, and Day has the headings’ buttons', async () => {
    open('/calendar?time=month')
    await settled('month-grid')
    expect(bookButtons()).toEqual([])
    expect(dayBox('2026-12-16')).not.toHaveAttribute('tabindex')
  })
})

describe('the address', () => {
  it('opens the same form again after a reload', async () => {
    const { server } = open('/calendar?book=2026-12-11T14:00')
    expect(await within(await form()).findByLabelText('Time')).toHaveValue('14:00')
    expect(server.drafts()).toEqual([{ day: '2026-12-11', time: '14:00' }])
  })

  it('with a time that is no time opens an empty form', async () => {
    const { server } = open('/calendar?book=2026-12-11T25:99')
    await form()
    await waitFor(() => {
      expect(server.drafts()).toEqual([{}])
    })
  })
})

describe('only for someone who can book', () => {
  const nothingToPress = (): void => {
    expect(document.querySelector('[data-slot="empty-times"]')).toBeNull()
    expect(bookButtons()).toEqual([])
  }

  it('not for a Viewer', async () => {
    const { search } = open('/calendar?book=2026-12-11T14:00', { role: 'viewer' })
    await settled('week-grid')
    nothingToPress()
    noForm()
    expect(search()).toContain('book=')
  })

  it('not without Outlook', async () => {
    open('/calendar', { connection: NOT_CONNECTED, week: noWeek('not_connected') })
    await settled('week-grid')
    nothingToPress()
  })

  it('not while the days load, nor when Outlook didn’t answer: a busy hour would look empty', async () => {
    const { server } = open('/calendar', { week: () => outlookDown() })
    nothingToPress()
    await screen.findByText(/Outlook/, { selector: '[data-slot="line"] *, p' })
    await settled('week-grid')
    nothingToPress()
    expect(server.drafts()).toEqual([])
  })
})
