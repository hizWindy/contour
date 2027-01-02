/**
 * Back, and what opens over the Calendar tab (PLAN-V41 T2-11, the browser round's 5), with the
 * browser's own history. It is Tuesday 8 December 2026, 10:15 am in Melbourne, and Home is the page
 * before Calendar.
 *
 * - **Each panel, in each look:** opening it is one step, so Back closes it. Closed any other way, no
 *   step is left: the next Back leaves the page.
 * - **What is on the screen stays** as it is when a panel closes: the days, and how far the page is
 *   scrolled.
 * - **From a link,** a panel has no step of ours under it, and closing it keeps the page.
 * - **From one panel to the next,** Back shows the one before, and closing closes both.
 * - **On a phone,** where the sheet has a step of its own on top.
 */
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { createBrowserRouter, Link, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onSheetStep } from '@/components/bottom-sheet/back-step'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { bookingServer, forgetBookings } from './booking/fake-server'
import { BOOKING_ID, NORTHWIND_BOOKING, PAST_BOOKING, PAST_BOOKING_ID } from './booking/fixtures'
import { browserIn, WITH_MEETINGS } from './fake-server'
import { MELBOURNE, NOW } from './fixtures'
import { dealsToMeet, NORTHWIND_DEAL } from './fixtures-deals'
import CalendarPage from './index'

const LAZY = { timeout: 5_000 }
const BRIEF_LINK = `/calendar?booking=${BOOKING_ID}`

const routers: ReturnType<typeof createBrowserRouter>[] = []
/** How far the page is scrolled: jsdom has no layout, so the router's own scrolling is kept here. */
let scrolled = 0

/** The site at the address the browser has, as a reload would draw it. */
function draw() {
  const router = createBrowserRouter([
    {
      element: (
        <>
          <Outlet />
          <ScrollRestoration />
        </>
      ),
      children: [
        {
          path: '/',
          element: (
            <>
              <h1>Home</h1>
              <Link to={BRIEF_LINK}>The brief</Link>
            </>
          ),
        },
        { path: '/calendar', element: <CalendarPage /> },
        { path: '/deals/:id', element: <h1>A deal</h1> },
      ],
    },
  ])
  routers.push(router)
  return renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
}

/**
 * As a reload does: the browser keeps its history, and the site starts again on it. An open sheet's
 * own step stays too: only a page that is still there can take it away.
 */
async function reload() {
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined)
  cleanup()
  await Promise.resolve()
  back.mockRestore()
  for (const router of routers.splice(0)) router.dispose()
  return draw()
}

/** Home, then this address of Calendar. */
async function visit(search = '') {
  window.history.pushState(null, '', '/')
  bookingServer({
    features: [...WITH_MEETINGS, 'companies.call_logs', 'companies.deals'],
    bookings: [NORTHWIND_BOOKING, PAST_BOOKING],
    deals: () => dealsToMeet([NORTHWIND_DEAL]),
    range: (_, answer) => ({ ...answer, top: { ...answer.top, deals_no_meeting: 1 } }),
  })
  const page = draw()
  if (search !== 'home') {
    act(() => {
      void routers.at(-1)?.navigate(`/calendar${search}`)
    })
    await screen.findByRole('heading', { name: 'Calendar', level: 1 }, LAZY)
  }
  return page
}

const address = (): string => `${window.location.pathname}${window.location.search}`
/** Where the browser is in the router's own count of its history. */
const place = (): unknown => (window.history.state as { idx?: unknown } | null)?.idx
const pressBack = (): void => {
  act(() => {
    window.history.back()
  })
}
/** Long enough for a step that shouldn't come. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 90))
  })
const panel = (name: string | RegExp): Promise<HTMLElement> =>
  screen.findByRole('dialog', { name }, LAZY)
const noPanel = (): Promise<void> =>
  waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
/** One Back leaves the page: nothing of a panel is under it. */
async function leavesWithOneBack(): Promise<void> {
  await settle()
  pressBack()
  expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  expect(address()).toBe('/')
}

async function press(user: UserEvent, selector: string): Promise<void> {
  const found = await waitFor(() => {
    const element = document.querySelector<HTMLElement>(selector)
    if (!element) throw new Error(`Nothing at ${selector}`)
    return element
  }, LAZY)
  await user.click(found)
}

/** A meeting's small card on the grid, and what is pressed in it. */
const fromCard =
  (selector: string, link: string) =>
  async (user: UserEvent): Promise<void> => {
    await press(user, selector)
    await press(user, `[data-slot="popover-content"] ${link}`)
  }
const at = (selector: string) => (user: UserEvent) => press(user, selector)

const MEETING_LINK = 'a[href*="meeting=meeting%3A9005"]'
/** Each thing that opens a panel: where it is, what is pressed, the panel's name. */
const PANELS: [string, string, (user: UserEvent) => Promise<void>, string | RegExp][] = [
  ['a meeting in Table', '?look=table', at(`[data-slot=table-view] ${MEETING_LINK}`), /Logistics/],
  ['a meeting on Board', '?look=board', at(`[data-slot=board-view] ${MEETING_LINK}`), /Logistics/],
  [
    'a meeting in Calendar',
    '?look=calendar',
    fromCard('[data-step=to_prepare]', MEETING_LINK),
    /Logistics/,
  ],
  [
    'the brief in Calendar',
    '?look=calendar',
    fromCard(`[data-booked]`, 'a[href*="booking="]'),
    /^Before the meeting/,
  ],
  [
    '"How did it go?" on Board',
    // On a phone Board shows one list at a time, and the address says which.
    '?look=board&list=needs_follow_up',
    at(`[data-slot=board-view] a[href*="follow_up=${PAST_BOOKING_ID}"]`),
    'How did it go?',
  ],
  ['the next meeting in the line at the top', '', at(`${MEETING_LINK}`), /Logistics/],
  [
    'the deals with no next meeting',
    '?look=table',
    at('a[href*="deals="]'),
    'Deals with no next meeting',
  ],
  [
    'the Summary',
    '',
    (user) => user.click(screen.getByRole('button', { name: 'Summary' })),
    /week/,
  ],
]
const WAYS: [string, (user: UserEvent, box: HTMLElement) => Promise<void> | void][] = [
  ['Back', () => pressBack()],
  ['Esc', (user) => user.keyboard('{Escape}')],
  ['its X', (user, box) => user.click(within(box).getByRole('button', { name: 'Close' }))],
]

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
  forgetBookings()
  scrolled = 0
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrolled)
  vi.spyOn(window, 'scrollTo').mockImplementation((...to: unknown[]) => {
    scrolled = typeof to[1] === 'number' ? to[1] : 0
  })
})

afterEach(async () => {
  cleanup()
  // A sheet that was still open takes its step away.
  await new Promise((done) => setTimeout(done, 30))
  for (const router of routers.splice(0)) router.dispose()
  forgetBookings()
  toast.dismiss()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('a panel that opens over the page', () => {
  describe.each(PANELS)('%s', (_name, search, open, name) => {
    it.each(WAYS)('is one step, and %s leaves none', async (_way, close) => {
      const { user } = await visit(search)
      const before = { address: address(), place: place() }
      await open(user)
      const box = await panel(name)
      expect(place()).toBe(Number(before.place) + 1)
      await close(user, box)
      await noPanel()
      expect({ address: address(), place: place() }).toEqual(before)
      await leavesWithOneBack()
    })
  })

  it('opens again with Forward, and closes with no step left then too', async () => {
    const { user } = await visit('?look=table')
    const before = address()
    await press(user, `[data-slot=table-view] ${MEETING_LINK}`)
    await panel(/Logistics/)
    await user.keyboard('{Escape}')
    await noPanel()
    act(() => {
      window.history.forward()
    })
    await panel(/Logistics/)
    await user.keyboard('{Escape}')
    await noPanel()
    expect(address()).toBe(before)
    await leavesWithOneBack()
  })

  it('goes back one step only, however often Esc is pressed', async () => {
    const { user } = await visit('?look=board')
    const before = { address: address(), place: place() }
    await press(user, `[data-slot=board-view] ${MEETING_LINK}`)
    await panel(/Logistics/)
    await user.keyboard('{Escape}{Escape}{Escape}')
    await noPanel()
    await settle()
    expect({ address: address(), place: place() }).toEqual(before)
  })
})

describe('what is on the screen', () => {
  it.each(WAYS)('stays as it is when a panel closes with %s', async (_way, close) => {
    const { user } = await visit('?look=table')
    scrolled = 120
    await press(user, `[data-slot=table-view] ${MEETING_LINK}`)
    const box = await panel(/Logistics/)
    // Beside the panel: another week, further down the page.
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => {
      expect(address()).toContain('week=2026-12-14')
    })
    scrolled = 480
    await close(user, box)
    await noPanel()
    expect(address()).toBe('/calendar?look=table&time=week&week=2026-12-14')
    expect(screen.getByRole('heading', { name: /14 to 20 Dec/ })).toBeInTheDocument()
    expect(scrolled).toBe(480)
    await leavesWithOneBack()
  })
})

describe('a panel a link opened', () => {
  it('has no step of ours under it: closing it keeps the page, and Back goes where it came from', async () => {
    const { user } = await visit('home')
    await user.click(screen.getByRole('link', { name: 'The brief' }))
    await panel(/^Before the meeting/)
    const before = place()
    await user.keyboard('{Escape}')
    await noPanel()
    expect({ address: address(), place: place() }).toEqual({ address: '/calendar', place: before })
    await leavesWithOneBack()
  })

  it('goes back to that page with Back', async () => {
    const { user } = await visit('home')
    await user.click(screen.getByRole('link', { name: 'The brief' }))
    await panel(/^Before the meeting/)
    pressBack()
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })
})

describe('from one to the next', () => {
  it('Back shows the Summary again, and closing the meeting closes both', async () => {
    const { user } = await visit()
    const before = { address: address(), place: place() }
    await user.click(screen.getByRole('button', { name: 'Summary' }))
    const summary = await panel(/week/)
    await user.click(await within(summary).findByRole('link', { name: 'Sample Logistics' }))
    await panel(/Logistics/)
    pressBack()
    await panel(/week/)
    await settle()
    expect(screen.getByRole('dialog', { name: /week/ })).toBeInTheDocument()

    await user.click(
      within(screen.getByRole('dialog')).getByRole('link', { name: 'Sample Logistics' }),
    )
    await user.click(
      within(await panel(/^Sample Logistics/)).getByRole('button', { name: 'Close' }),
    )
    await noPanel()
    expect({ address: address(), place: place() }).toEqual(before)
    await leavesWithOneBack()
  })

  it('a second press on Summary adds nothing', async () => {
    const { user } = await visit()
    const button = screen.getByRole('button', { name: 'Summary' })
    await user.click(button)
    await panel(/week/)
    const open = place()
    await user.click(button)
    await settle()
    expect(place()).toBe(open)
  })

  it('leads to a deal’s page, and Back from it shows the panel again', async () => {
    const { user } = await visit()
    const before = { address: address(), place: place() }
    await press(user, 'a[href*="deals="]')
    await user.click(
      await within(await panel(/^Deals/)).findByRole('link', { name: 'Head office fit-out' }),
    )
    await screen.findByRole('heading', { name: 'A deal' })
    pressBack()
    await panel(/^Deals/)
    await user.keyboard('{Escape}')
    await noPanel()
    expect({ address: address(), place: place() }).toEqual(before)
    await leavesWithOneBack()
  })

  it('after a reload a panel still knows the step under it', async () => {
    const { user } = await visit('?look=table')
    const before = { address: address(), place: place() }
    await press(user, `[data-slot=table-view] ${MEETING_LINK}`)
    await panel(/Logistics/)
    const again = await reload()
    await panel(/Logistics/)
    await again.user.keyboard('{Escape}')
    await noPanel()
    expect({ address: address(), place: place() }).toEqual(before)
    await leavesWithOneBack()
  })
})

describe('the focus', () => {
  it('stays in a meeting that opens from the Summary', async () => {
    const { user } = await visit()
    await user.click(screen.getByRole('button', { name: 'Summary' }))
    await user.click(
      await within(await panel(/week/)).findByRole('link', { name: 'Sample Logistics' }),
    )
    const meeting = await panel(/^Sample Logistics/)
    await settle()
    expect(meeting).toContainElement(document.activeElement as HTMLElement)
    // And in the Summary that Back shows again.
    pressBack()
    const summary = await panel(/week/)
    await settle()
    expect(summary).toContainElement(document.activeElement as HTMLElement)
    await user.keyboard('{Escape}')
    await noPanel()
    await settle()
    expect(screen.getByRole('button', { name: 'Summary' })).toHaveFocus()
  })

  it.each([
    ['on a laptop', asLaptop],
    ['on a phone', asPhone],
  ])('goes back to Summary from a meeting that opened in it, %s', async (_name, as) => {
    as()
    const { user } = await visit()
    await user.click(screen.getByRole('button', { name: 'Summary' }))
    const openMeeting = async (): Promise<HTMLElement> => {
      const summary = await panel(/week/)
      await settle()
      await user.click(await within(summary).findByRole('link', { name: 'Sample Logistics' }))
      const meeting = await panel(/^Sample Logistics/)
      await settle()
      return meeting
    }
    await openMeeting()
    pressBack()
    const meeting = await openMeeting()
    await user.click(within(meeting).getByRole('button', { name: 'Close' }))
    await noPanel()
    await settle()
    expect(screen.getByRole('button', { name: 'Summary' })).toHaveFocus()
  })

  it('stays in Log meeting, which takes the meeting’s place', async () => {
    const { user } = await visit('?look=board')
    await press(user, '[data-slot=board-view] a[href*="meeting=meeting%3A9001"]')
    await user.click(
      await within(await panel(/./)).findByRole('button', { name: /^Log meeting/ }, LAZY),
    )
    const log = await panel('Log meeting')
    await settle()
    expect(within(log).getByRole('textbox')).toHaveFocus()
    await user.keyboard('{Escape}')
    await noPanel()
    await settle()
    expect(document.activeElement).toHaveAttribute('href', expect.stringContaining('9001'))
  })
})

describe('on a phone', () => {
  beforeEach(() => {
    asPhone()
    // As in a real browser: what Back shows is drawn, with its own sheet's step, before the page
    // hears that it went back.
    const later = window.setTimeout.bind(window)
    vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void, ms?: number) =>
      later(run, ms === undefined || ms === 0 ? 50 : ms)) as typeof window.setTimeout)
  })

  const PHONE_PANELS = PANELS.filter(([name]) => !name.includes('in Calendar'))
  const PHONE_WAYS = WAYS.filter(([way]) => way !== 'Esc')

  describe.each(PHONE_PANELS)('%s', (_name, search, open, name) => {
    it.each(PHONE_WAYS)('closes with %s, and no step is left', async (_way, close) => {
      const { user } = await visit(search)
      const before = { address: address(), place: place() }
      await open(user)
      const box = await panel(name)
      await settle()
      await close(user, box)
      await noPanel()
      await waitFor(() => {
        expect({ address: address(), place: place() }).toEqual(before)
      })
      await leavesWithOneBack()
    })
  })

  it('Back from a meeting shows the Summary again, and its X closes both', async () => {
    const { user } = await visit()
    const before = { address: address(), place: place() }
    await user.click(screen.getByRole('button', { name: 'Summary' }))
    await user.click(
      await within(await panel(/week/)).findByRole('link', { name: 'Sample Logistics' }),
    )
    await panel(/^Sample Logistics/)
    await settle()
    pressBack()
    await panel(/week/)
    await settle()
    // The Summary's sheet has its own step again, and keeps it.
    expect(onSheetStep()).toBe(true)

    await user.click(
      within(screen.getByRole('dialog', { name: /week/ })).getByRole('link', {
        name: 'Sample Logistics',
      }),
    )
    const meeting = await panel(/^Sample Logistics/)
    await settle()
    await user.click(within(meeting).getByRole('button', { name: 'Close' }))
    await noPanel()
    await waitFor(() => {
      expect({ address: address(), place: place() }).toEqual(before)
    })
    await leavesWithOneBack()
  })

  it('a deal’s page opens from its sheet, and Back from it shows the sheet again', async () => {
    const { user } = await visit()
    const before = { address: address(), place: place() }
    await press(user, 'a[href*="deals="]')
    await user.click(
      await within(await panel(/^Deals/)).findByRole('link', { name: 'Head office fit-out' }),
    )
    await screen.findByRole('heading', { name: 'A deal' })
    await settle()
    expect(address()).toBe('/deals/7001')
    pressBack()
    await panel(/^Deals/)
    await settle()
    pressBack()
    await noPanel()
    await waitFor(() => {
      expect({ address: address(), place: place() }).toEqual(before)
    })
    await leavesWithOneBack()
  })

  it.each(PHONE_WAYS)('after a reload, %s leaves no step either', async (_way, close) => {
    const { user } = await visit('?look=board')
    const before = { address: address(), place: place() }
    await press(user, `[data-slot=board-view] ${MEETING_LINK}`)
    await panel(/Logistics/)
    await settle()
    // The step of the sheet that was open stays in the browser's history.
    const again = await reload()
    const sheet = await panel(/Logistics/)
    await settle()
    await close(again.user, sheet)
    await noPanel()
    await waitFor(() => {
      expect({ address: address(), place: place() }).toEqual(before)
    })
    await leavesWithOneBack()
  })

  it('Back closes only Log meeting, and its words wait for that meeting', async () => {
    const { user } = await visit('?look=board&list=needs_follow_up')
    const before = { address: address(), place: place() }
    const openLog = async (): Promise<HTMLElement> => {
      await press(user, '[data-slot=board-view] a[href*="meeting=meeting%3A9001"]')
      await user.click(
        await within(await panel(/./)).findByRole('button', { name: /^Log meeting/ }, LAZY),
      )
      const log = await panel('Log meeting')
      await settle()
      return within(log).getByRole('textbox')
    }
    await user.type(await openLog(), 'They like the first option.')
    pressBack()
    await noPanel()
    await settle()
    expect({ address: address(), place: place() }).toEqual(before)
    expect(await openLog()).toHaveValue('They like the first option.')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await noPanel()
    await settle()
    await leavesWithOneBack()
  })

  it.each(PHONE_WAYS)(
    'a panel that a link opened, and two reloads: %s leaves no step',
    async (_way, close) => {
      const { user } = await visit('home')
      await user.click(screen.getByRole('link', { name: 'The brief' }))
      await panel(/^Before the meeting/)
      await settle()
      await reload()
      await panel(/^Before the meeting/)
      await settle()
      const again = await reload()
      const sheet = await panel(/^Before the meeting/)
      await settle()
      await close(again.user, sheet)
      await noPanel()
      await waitFor(() => {
        expect(address()).toBe('/calendar')
      })
      await leavesWithOneBack()
    },
  )

  describe('a link opened the Summary, and a meeting opens from it', () => {
    async function fromALink(): Promise<{ user: UserEvent; meeting: HTMLElement }> {
      const { user } = await visit('?summary=2026-12-07')
      const summary = await panel(/week/)
      await settle()
      await user.click(await within(summary).findByRole('link', { name: 'Sample Logistics' }))
      const meeting = await panel(/^Sample Logistics/)
      await settle()
      return { user, meeting }
    }

    it('Back shows the Summary again, and one more closes it', async () => {
      await fromALink()
      pressBack()
      await panel(/week/)
      await settle()
      await settle()
      expect(screen.getByRole('dialog', { name: /week/ })).toBeInTheDocument()
      expect(address()).toBe('/calendar?summary=2026-12-07')
      pressBack()
      await noPanel()
      await waitFor(() => {
        expect(address()).toBe('/calendar')
      })
      await leavesWithOneBack()
    })

    it('its X closes both, and the next Back leaves the page', async () => {
      const { user, meeting } = await fromALink()
      await user.click(within(meeting).getByRole('button', { name: 'Close' }))
      await waitFor(() => {
        expect(address()).toBe('/calendar')
      })
      await noPanel()
      await leavesWithOneBack()
    })
  })

  it('keeps how far the page is scrolled from one panel to the next, and after its X', async () => {
    const { user } = await visit('?look=board&list=needs_follow_up')
    scrolled = 480
    await press(user, `[data-slot=board-view] a[href*="meeting=booking%3A${PAST_BOOKING_ID}"]`)
    const meeting = await panel(/Health/)
    await settle()
    await user.click(await within(meeting).findByRole('link', { name: /^How did it go/ }, LAZY))
    const next = await panel('How did it go?')
    await settle()
    expect(scrolled).toBe(480)
    await user.click(within(next).getByRole('button', { name: 'Close' }))
    await noPanel()
    await waitFor(() => {
      expect(address()).toBe('/calendar?look=board&list=needs_follow_up')
    })
    await settle()
    expect(scrolled).toBe(480)
    await leavesWithOneBack()
  })

  it('a link to the page opens a sheet that Back closes, and the page stays', async () => {
    const { user } = await visit('home')
    await user.click(screen.getByRole('link', { name: 'The brief' }))
    await panel(/^Before the meeting/)
    await settle()
    pressBack()
    await noPanel()
    await settle()
    expect(address()).toBe('/calendar')
    await leavesWithOneBack()
  })

  it('"Move" in the brief opens its card, and neither comes back once it is closed', async () => {
    const { user } = await visit('?look=calendar')
    const before = { address: address(), place: place() }
    await press(user, 'li[data-booked] a[href*="booking="]')
    const brief = await panel(/^Before the meeting/)
    await settle()
    await user.click(await within(brief).findByRole('button', { name: 'Move' }))
    const card = await panel('Move the meeting')
    expect({ address: address(), place: place() }).toEqual(before)
    await settle()
    await user.click(within(card).getByRole('button', { name: 'Close' }))
    await noPanel()
    await settle()
    expect({ address: address(), place: place() }).toEqual(before)
    await leavesWithOneBack()
  })

  it.each(PHONE_WAYS)(
    'the booking card closes with %s, and doesn’t come back',
    async (_, close) => {
      const { user } = await visit()
      const before = { address: address(), place: place() }
      await user.click(await screen.findByRole('button', { name: /^Book a meeting/ }))
      const card = await panel('Book a meeting')
      await settle()
      await close(user, card)
      await noPanel()
      await waitFor(() => {
        expect({ address: address(), place: place() }).toEqual(before)
      })
      await leavesWithOneBack()
    },
  )
})
