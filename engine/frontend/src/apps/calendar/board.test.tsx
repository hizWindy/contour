/**
 * The Board look (PLAN-V41 T2-4, choices 12, 14 and 15), against a fake backend that books too. It
 * is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * - **Three lists with their counts,** 8 cards each before "Show all", and "Needs follow-up" on any
 *   days.
 * - **Cards move by themselves,** with no reload: a pre-read that gets ready, a follow-up that is
 *   sent, a meeting that is called off, and one that is moved. Nothing can be dragged.
 * - **The focus** follows a card that moves, and J and K go through the lists.
 * - **On a phone** one list at a time, with a switch that has the counts.
 * - **Nothing to show,** other people, other days, and a read that failed.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { preReadHref } from '@/apps/companies/meetings/params'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { bookingServer, forgetBookings, type BookingServerOptions } from './booking/fake-server'
import {
  draftOut,
  FRI_1030,
  FRI_930,
  NORTHWIND_BOOKING,
  PAST_BOOKING,
  THU_2,
  THU_3,
  THU_LABEL,
} from './booking/fixtures'
import { UNDO_GUARD_MS } from './booking/hold-undo'
import { browserIn, RANGE_PATH, refused, sentTo, WITH_MEETINGS, type Sent } from './fake-server'
import { MELBOURNE, NOW } from './fixtures'
import {
  clientMeeting,
  HEALTH_MONDAY,
  LABS_LAST_FRIDAY,
  LABS_THURSDAY,
  LOGISTICS_WEDNESDAY,
  MEETINGS,
  NORTHWIND_TODAY,
} from './fixtures-meetings'
import CalendarPage from './index'

const BOARD = '/calendar?look=board&time=week'
const FORMS_PATH = '/api/v1/companies/meetings/forms'
const LAZY = { timeout: 5_000 }

function open(path = BOARD, options: BookingServerOptions = {}) {
  const server = bookingServer({
    features: [...WITH_MEETINGS, 'companies.call_logs'],
    bookings: [NORTHWIND_BOOKING, PAST_BOOKING],
    ...options,
  })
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

type ListName = 'To prepare' | 'Ready' | 'Needs follow-up'

const heading = (name: ListName): HTMLElement =>
  screen.getByRole('heading', { level: 3, name: new RegExp(`^${name}, \\d+ client`) })
function list(name: ListName): HTMLElement {
  const section = heading(name).closest('section')
  if (section === null) throw new Error(`No list for ${name}`)
  return section
}
/** A list's cards as their words, without one that is fading out. */
function cards(name: ListName): string[] {
  return [...list(name).querySelectorAll<HTMLElement>('li:not([inert])')].map((card) =>
    [...card.querySelectorAll('a[data-event-id], a[data-event-id] + span, [data-slot="next-step"]')]
      .map((part) => part.textContent.replace(/: .*/, ''))
      .join(' | '),
  )
}
const board = (): Record<ListName, string[]> => ({
  'To prepare': cards('To prepare'),
  Ready: cards('Ready'),
  'Needs follow-up': cards('Needs follow-up'),
})
/** Once the cards of the days on the screen are here. */
async function arrived(): Promise<void> {
  await waitFor(() => {
    expect(document.querySelectorAll('[data-slot="board-list"]').length).toBeGreaterThan(0)
    expect(document.querySelector('[data-slot="board-view"] [aria-busy]')).toBeNull()
  })
}
/** The three lists, once they are here. */
async function ready(): Promise<Record<ListName, string[]>> {
  await arrived()
  return board()
}
const card = (name: ListName, company: string): HTMLElement =>
  within(list(name)).getByRole('link', { name: company })

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** Everyone's meetings, with one of them changed. */
const withChanged = (key: string, changes: Partial<MeetingRangeItem>): MeetingRangeItem[] =>
  MEETINGS.map((item) => (item.key === key ? { ...item, ...changes } : item))

const PRE_READ = 'f0f0f0f0-0000-0000-0000-000000000005'
const DRAFTING = {
  pre_read: { id: PRE_READ, status: 'drafting', sent_at: null },
  button: 'open_pre_read',
} as const

/** What starting a pre-read for Wednesday's meeting answers: it is being written. */
function started({ method, path }: Sent): Response | undefined {
  if (method !== 'POST' || path !== FORMS_PATH) return undefined
  return Response.json(
    {
      id: PRE_READ,
      status: 'drafting',
      sent_at: null,
      sent_to: [],
      meeting: { meeting_id: LOGISTICS_WEDNESDAY.meeting_id },
    },
    { status: 201 },
  )
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
  forgetBookings()
})

afterEach(() => {
  window.localStorage.clear()
  forgetBookings()
  toast.dismiss()
})

describe('the three lists', () => {
  it('hold each meeting under what it needs next, with its one button', async () => {
    open()
    expect(await ready()).toEqual({
      'To prepare': ['Sample Logistics | Wed 2:00 pm | Draft it'],
      Ready: [
        'Northwind | Tue 10:00 am | Open the pre-read',
        'Sample Labs | Thu 11:00 am | Open the pre-read',
      ],
      'Needs follow-up': [
        'Sample Labs | Fri 4 Dec, 3:00 pm | Log meeting',
        'Sample Health | Mon 3:00 pm | How did it go?',
      ],
    })
    expect(heading('Ready')).toHaveAccessibleName('Ready, 2 client meetings')
    expect(within(list('Needs follow-up')).getByText('1 done this week.')).toBeInTheDocument()
    expect(
      within(list('Ready')).getByRole('link', {
        name: 'Open the pre-read: Northwind, Tue 10:00 am',
      }),
    ).toHaveAttribute('href', preReadHref(NORTHWIND_TODAY.pre_read?.id ?? ''))
  })

  it('nothing in them can be dragged', async () => {
    open()
    await ready()
    const view = document.querySelector('[data-slot="board-view"]')
    for (const link of view?.querySelectorAll('a') ?? []) {
      expect(link).toHaveAttribute('draggable', 'false')
    }
    expect(view?.querySelector('[draggable="true"]')).toBeNull()
  })

  it('on another week the first two are that week’s, and the third is still the last 7 days', async () => {
    const { user } = open()
    await ready()
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => {
      expect(cards('Ready')).toEqual(['Northwind | Tue 9:30 am | Open the pre-read'])
    })
    expect(board()).toMatchObject({
      'To prepare': [],
      'Needs follow-up': [
        'Sample Labs | Fri 4 Dec, 3:00 pm | Log meeting',
        'Sample Health | Mon 7 Dec, 3:00 pm | How did it go?',
      ],
    })
    expect(within(list('To prepare')).getByText('Nothing to prepare.')).toBeInTheDocument()
    expect(within(list('Needs follow-up')).getByText('1 done this week.')).toBeInTheDocument()
  })

  it('say so when they are empty, each in its own words', async () => {
    open(BOARD, { meetings: [] })
    await ready()
    expect(within(list('To prepare')).getByText('Nothing to prepare.')).toBeInTheDocument()
    expect(within(list('Ready')).getByText('Nothing ready yet.')).toBeInTheDocument()
    expect(within(list('Needs follow-up')).getByText('No follow-ups waiting.')).toBeInTheDocument()
    expect(heading('To prepare')).toHaveAccessibleName('To prepare, 0 client meetings')
    // Nothing is said about a count of none.
    expect(screen.queryByText(/done this week/)).toBeNull()
  })

  it('show 8 cards, then all of them, and the focus goes on from there', async () => {
    const many = Array.from({ length: 11 }, (_, index) =>
      clientMeeting({
        key: `meeting:${String(index + 1)}`,
        company_name: `Company ${String(index + 1)}`,
        starts_at: `2026-12-09T0${String(Math.floor(index / 2))}:${index % 2 ? '30' : '00'}:00Z`,
      }),
    )
    const { user } = open(BOARD, { meetings: many })
    expect((await ready())['To prepare']).toHaveLength(8)
    expect(heading('To prepare')).toHaveAccessibleName('To prepare, 11 client meetings')
    const all = screen.getByRole('button', { name: /^Show all\s*11 client meetings$/ })
    expect(all).toHaveAttribute('aria-expanded', 'false')
    await user.click(all)
    expect(cards('To prepare')).toHaveLength(11)
    expect(card('To prepare', 'Company 9')).toHaveFocus()
    await user.keyboard('j')
    expect(card('To prepare', 'Company 10')).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Show less' }))
    await waitFor(() => {
      expect(cards('To prepare')).toHaveLength(8)
    })
    expect(screen.getByRole('button', { name: /^Show all/ })).toHaveFocus()
  })

  it('say when a ready meeting needs no pre-read', async () => {
    open(BOARD, {
      meetings: [
        clientMeeting({
          key: 'booking:1',
          company_name: null,
          title: 'Coffee',
          step: 'ready',
          button: null,
        }),
      ],
    })
    await ready()
    const coffee = card('Ready', 'Coffee').closest('li')
    expect(coffee).toHaveTextContent('No pre-read needed')
    expect(coffee?.querySelector('[data-slot="next-step"]')).toBeNull()
  })
})

describe('whose meetings', () => {
  it('All says whose each one is, and a teammate’s has no follow-up button', async () => {
    const theirs = clientMeeting({
      ...HEALTH_MONDAY,
      key: 'booking:0f0f0f0f-1111-2222-3333-444444444444',
      booking_id: null,
      company_name: 'Northwind',
      mine: false,
      owner_name: 'Priya',
      button: null,
    })
    const { user, server, search } = open(BOARD, { meetings: [...MEETINGS, theirs] })
    await ready()
    expect(cards('Needs follow-up')).toHaveLength(2)
    await user.click(screen.getByRole('radio', { name: 'All' }))
    await waitFor(() => {
      expect(cards('Needs follow-up')).toHaveLength(3)
    })
    expect(search()).toBe('?look=board&time=week&who=all')
    expect(cards('Needs follow-up')).toEqual([
      'Sample Labs | Fri 4 Dec, 3:00 pm · You | Log meeting',
      'Sample Health | Mon 3:00 pm · You | How did it go?',
      'Northwind | Mon 3:00 pm · Priya',
    ])
    expect(cards('Ready')).toContain('Sample Health | Wed 10:00 am · Priya')
    expect(sentTo(server, 'GET', RANGE_PATH).map((call) => call.search.get('who'))).toEqual([
      null,
      'all',
    ])
  })

  it('a Viewer may open a pre-read, and nothing else', async () => {
    open(BOARD, { role: 'viewer' })
    await ready()
    const buttons = [...document.querySelectorAll('[data-slot="next-step"]')]
    expect(buttons.map((button) => button.getAttribute('data-button'))).toEqual([
      'open_pre_read',
      'open_pre_read',
    ])
  })
})

describe('a card moves by itself', () => {
  it('a second press on “Draft it” never opens the pre-read that took its place', async () => {
    const { user, server, search } = open()
    await ready()
    server.set({ routes: started, meetings: withChanged(LOGISTICS_WEDNESDAY.key, DRAFTING) })
    const draft = within(list('To prepare')).getByRole('button', { name: /^Draft it: Sample Log/ })
    draft.focus()
    await user.keyboard('{Enter}')
    const link = await within(list('To prepare')).findByRole('link', { name: /^Open the pre-read/ })
    await user.keyboard('{Enter}')
    await user.click(link)
    expect(search()).toBe('?look=board&time=week')
    expect(link).toBeInTheDocument()
    // Half a second later it is a link like any other.
    await pass(600)
    await user.click(link)
    await waitFor(() => {
      expect(link).not.toBeInTheDocument()
    })
  })

  it('“Draft it” stays on the page, says “Drafting”, and the card goes to Ready', async () => {
    const { user, server, search } = open()
    await ready()
    server.set({ routes: started, meetings: withChanged(LOGISTICS_WEDNESDAY.key, DRAFTING) })
    const draft = within(list('To prepare')).getByRole('button', {
      name: 'Draft it: Sample Logistics, Wed 2:00 pm',
    })
    draft.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(cards('To prepare')).toEqual([
        'Sample Logistics | Wed 2:00 pmDrafting | Open the pre-read',
      ])
    })
    expect(search()).toBe('?look=board&time=week')
    expect(
      within(list('To prepare')).getByRole('link', { name: /^Open the pre-read/ }),
    ).toHaveFocus()
    expect(screen.queryByText('Sample Logistics is ready.')).toBeNull()

    server.set({
      meetings: withChanged(LOGISTICS_WEDNESDAY.key, {
        step: 'ready',
        pre_read: { id: PRE_READ, status: 'draft', sent_at: null },
        button: 'open_pre_read',
      }),
    })
    // It is asked again every 3 seconds while one is being written.
    await pass(3_100)
    await waitFor(() => {
      expect(cards('To prepare')).toEqual([])
    })
    expect(cards('Ready')).toEqual([
      'Northwind | Tue 10:00 am | Open the pre-read',
      'Sample Logistics | Wed 2:00 pm | Open the pre-read',
      'Sample Labs | Thu 11:00 am | Open the pre-read',
    ])
    expect(await screen.findAllByText('Sample Logistics is ready.')).toHaveLength(1)
    // The focus went with it, on the same button.
    expect(
      within(list('Ready')).getByRole('link', {
        name: 'Open the pre-read: Sample Logistics, Wed 2:00 pm',
      }),
    ).toHaveFocus()
    // And it is said once: the next answer changes nothing.
    await pass(61_000)
    expect(screen.queryAllByText('Sample Logistics is ready.').length).toBeLessThanOrEqual(1)
  })

  it('a draft that failed stays where it is, and says so', async () => {
    open(BOARD, {
      meetings: withChanged(LOGISTICS_WEDNESDAY.key, {
        pre_read: { id: PRE_READ, status: 'failed', sent_at: null },
        button: 'open_pre_read',
      }),
    })
    expect((await ready())['To prepare']).toEqual([
      'Sample Logistics | Wed 2:00 pmDraft failed | Open the pre-read',
    ])
  })

  it('a draft that couldn’t start says why, and the card can be tried again', async () => {
    const { user, server } = open()
    await ready()
    server.set({
      routes: ({ method, path }) =>
        method === 'POST' && path === FORMS_PATH
          ? refused(409, 'ai_limit', "Today's AI limit is reached", 'Ask Pat Sample.')
          : undefined,
    })
    await user.click(within(list('To prepare')).getByRole('button', { name: /^Draft it/ }))
    expect(await screen.findByText("Today's AI limit is reached")).toBeInTheDocument()
    expect(cards('To prepare')).toEqual(['Sample Logistics | Wed 2:00 pm | Draft it'])
    expect(
      within(list('To prepare')).getByRole('button', { name: /^Draft it/ }),
    ).not.toHaveAttribute('aria-disabled')
  })

  it('a follow-up that is sent leaves its list, and the next card has the focus', async () => {
    const { user, server, search } = open()
    await ready()
    server.set({
      sendFollowUp: () => {
        server.set({
          meetings: withChanged(HEALTH_MONDAY.key, {
            step: 'done',
            follow_up: 'answered',
            button: null,
          }),
        })
        return {
          status: 'done',
          detail: null,
          booking: { ...PAST_BOOKING, follow_up: 'done' },
        }
      },
    })
    const ask = within(list('Needs follow-up')).getByRole('link', {
      name: 'How did it go?: Sample Health, Mon 3:00 pm',
    })
    ask.focus()
    await user.keyboard('{Enter}')
    const box = await screen.findByRole('dialog', {}, LAZY)
    expect(search()).toContain('follow_up=')
    await user.type(
      await within(box).findByLabelText('What happened, in your own words', {}, LAZY),
      'Went well.',
    )
    await user.click(within(box).getByRole('button', { name: 'Sort it' }))
    const send = await within(box).findByRole('button', { name: /^Send to HubSpot/ }, LAZY)
    // It takes no press for its first moment.
    await pass(UNDO_GUARD_MS)
    await user.click(send)
    await pass(5_000)
    expect(await screen.findByText('Follow-up sent to HubSpot.')).toBeVisible()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(cards('Needs follow-up')).toEqual(['Sample Labs | Fri 4 Dec, 3:00 pm | Log meeting'])
    })
    expect(within(list('Needs follow-up')).getByText('2 done this week.')).toBeInTheDocument()
    await waitFor(() => {
      expect(card('Needs follow-up', 'Sample Labs')).toHaveFocus()
    })
    expect(search()).toBe('?look=board&time=week')
  })

  it('a meeting that is called off leaves, after its panel asked once', async () => {
    const ahead = { starts_at: THU_2, ends_at: THU_3 }
    const { user, server } = open(BOARD, {
      meetings: withChanged(NORTHWIND_TODAY.key, ahead),
      bookings: [{ ...NORTHWIND_BOOKING, ...ahead, when_label: THU_LABEL }],
    })
    await ready()
    expect(cards('Ready')[1]).toBe('Northwind | Thu 2:00 pm | Open the pre-read')
    server.set({
      cancel: () => {
        server.set({
          meetings: withChanged(NORTHWIND_TODAY.key, {
            ...ahead,
            step: 'cancelled',
            follow_up: 'none',
            button: null,
          }),
        })
        return { ...NORTHWIND_BOOKING, ...ahead, status: 'cancelled' }
      },
    })
    await user.click(card('Ready', 'Northwind'))
    const box = await screen.findByRole('dialog', { name: 'Northwind' }, LAZY)
    await user.click(within(box).getByRole('button', { name: /^Cancel meeting/ }))
    const asks = await screen.findByRole('alertdialog', { name: 'Cancel this meeting?' }, LAZY)
    await user.click(await within(asks).findByRole('button', { name: 'Cancel the meeting' }))
    expect(await screen.findByText('Meeting cancelled.')).toBeVisible()
    await waitFor(() => {
      expect(cards('Ready')).toEqual(['Sample Labs | Thu 11:00 am | Open the pre-read'])
    })
  })

  it('a meeting that is moved shows at its new time, in its place', async () => {
    const ahead = { starts_at: THU_2, ends_at: THU_3 }
    const friday = { starts_at: FRI_930, ends_at: FRI_1030 }
    const { user, server } = open(BOARD, {
      meetings: [{ ...NORTHWIND_TODAY, ...ahead }, LABS_THURSDAY],
      bookings: [{ ...NORTHWIND_BOOKING, ...ahead, when_label: THU_LABEL }],
      draft: (body) =>
        draftOut(
          body.starts_at
            ? { ...friday, when_label: 'Fri 11 Dec, 9:30 am to 10:30 am' }
            : { ...ahead, when_label: THU_LABEL },
        ),
      move: () => {
        server.set({ meetings: [{ ...NORTHWIND_TODAY, ...friday }, LABS_THURSDAY] })
        return { ...NORTHWIND_BOOKING, ...friday, status: 'moved' }
      },
    })
    await ready()
    expect(cards('Ready')).toEqual([
      'Sample Labs | Thu 11:00 am | Open the pre-read',
      'Northwind | Thu 2:00 pm | Open the pre-read',
    ])
    await user.click(card('Ready', 'Northwind'))
    const box = await screen.findByRole('dialog', { name: 'Northwind' }, LAZY)
    await user.click(within(box).getByRole('button', { name: /^Move/ }))
    const moving = await screen.findByRole('dialog', { name: 'Move the meeting' }, LAZY)
    await user.click(
      await within(moving).findByRole('button', { name: 'Fri 11 Dec, 9:30 am' }, LAZY),
    )
    await within(moving).findByText('Fri 11 Dec, 9:30 am to 10:30 am')
    await user.click(within(moving).getByRole('button', { name: 'Move it' }))
    await pass(5_000)
    expect(await screen.findByText('Moved. Outlook told the guest.')).toBeVisible()
    await waitFor(() => {
      expect(cards('Ready')).toEqual([
        'Sample Labs | Thu 11:00 am | Open the pre-read',
        'Northwind | Fri 9:30 am | Open the pre-read',
      ])
    })
  })

  it('a pre-read that gets ready while its own panel is open says so there only', async () => {
    const { server } = open(`${BOARD}&meeting=${encodeURIComponent(LOGISTICS_WEDNESDAY.key)}`, {
      meetings: withChanged(LOGISTICS_WEDNESDAY.key, DRAFTING),
    })
    const box = await screen.findByRole('dialog', { name: 'Sample Logistics' }, LAZY)
    await waitFor(() => {
      expect(box).toHaveTextContent('Its pre-read is being drafted.')
    })
    server.set({
      meetings: withChanged(LOGISTICS_WEDNESDAY.key, {
        step: 'ready',
        pre_read: { id: PRE_READ, status: 'draft', sent_at: null },
        button: 'open_pre_read',
      }),
    })
    await pass(3_100)
    await waitFor(() => {
      expect(box).toHaveTextContent('Ready. Its pre-read is ready.')
    })
    expect(screen.queryByText('Sample Logistics is ready.')).toBeNull()
  })
})

describe('the keys', () => {
  it('J and K go through the cards, list by list, and on from a card’s button', async () => {
    const { user } = open()
    await ready()
    await user.keyboard('j')
    expect(card('To prepare', 'Sample Logistics')).toHaveFocus()
    await user.keyboard('j')
    expect(card('Ready', 'Northwind')).toHaveFocus()
    await user.tab()
    expect(
      within(list('Ready')).getByRole('link', { name: /^Open the pre-read: Northwind/ }),
    ).toHaveFocus()
    await user.keyboard('j')
    expect(card('Ready', 'Sample Labs')).toHaveFocus()
    await user.keyboard('j')
    expect(card('Needs follow-up', 'Sample Labs')).toHaveFocus()
    await user.keyboard('kk')
    expect(card('Ready', 'Northwind')).toHaveFocus()
  })

  it('Enter opens a card’s meeting, and Escape comes back to it', async () => {
    const { user, search } = open()
    await ready()
    await user.keyboard('jj{Enter}')
    expect(await screen.findByRole('dialog', { name: 'Northwind' }, LAZY)).toBeVisible()
    expect(search()).toBe(
      `?look=board&time=week&meeting=${encodeURIComponent(NORTHWIND_TODAY.key)}`,
    )
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(card('Ready', 'Northwind')).toHaveFocus()
    })
    expect(search()).toBe('?look=board&time=week')
  })
})

describe('on a phone', () => {
  beforeEach(() => {
    asPhone()
  })

  it('shows one list at a time, with a switch that has the counts', async () => {
    const { user, search, router } = open()
    await arrived()
    const lists = screen.getByRole('radiogroup', { name: 'Show the list' })
    expect(
      within(lists)
        .getAllByRole('radio')
        .map((one) => one.textContent),
    ).toEqual(['To prepare 1', 'Ready 2', 'Needs follow-up 2'])
    expect(document.querySelectorAll('[data-slot="board-list"]')).toHaveLength(1)
    expect(cards('To prepare')).toEqual(['Sample Logistics | Wed 2:00 pm | Draft it'])

    await user.click(within(lists).getByRole('radio', { name: 'Needs follow-up 2' }))
    expect(cards('Needs follow-up')).toHaveLength(2)
    expect(screen.getByText('1 done this week.')).toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot="board-list"]')).toHaveLength(1)
    expect(search()).toBe('?look=board&time=week&list=needs_follow_up')
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('a link opens on its list', async () => {
    open(`${BOARD}&list=ready`)
    await arrived()
    expect(screen.getByRole('radio', { name: 'Ready 2' })).toHaveAttribute('aria-checked', 'true')
    expect(cards('Ready')).toHaveLength(2)
  })
})

describe('with nothing to show, or not yet', () => {
  it('says which days Contour holds, and the last 7 days still show', async () => {
    open('/calendar?look=board&time=month&month=2027-04')
    await ready()
    expect(
      screen.getByText('Contour holds meetings from 90 days back to 60 days ahead.'),
    ).toBeInTheDocument()
    expect(within(list('To prepare')).getByText('Nothing to show for these days.')).toBeVisible()
    expect(within(list('Ready')).getByText('Nothing to show for these days.')).toBeVisible()
    expect(cards('Needs follow-up')).toHaveLength(2)
  })

  it('says why once, in the server’s words, when it has nothing at all', async () => {
    const why = "HubSpot isn't connected. The ones booked or typed in here still show."
    const { user, search } = open(BOARD, {
      meetings: [],
      range: (_, answer) => ({ ...answer, meetings_state: 'off', sentence: why }),
    })
    expect(
      await screen.findByRole('heading', { name: 'No client meetings to show yet.' }),
    ).toBeInTheDocument()
    expect(screen.getAllByText(why)).toHaveLength(1)
    expect(document.querySelector('[data-slot="board-list"]')).toBeNull()
    const [, here] = screen.getAllByRole('button', { name: /^Book a meeting/ })
    await user.click(here)
    await waitFor(() => {
      expect(search()).toBe('?look=board&time=week&book=1')
    })
  })

  it('says it over the lists when some of them have cards', async () => {
    const why = "HubSpot isn't connected. The ones booked or typed in here still show."
    open(BOARD, {
      meetings: [NORTHWIND_TODAY],
      range: (_, answer) => ({ ...answer, meetings_state: 'off', sentence: why }),
    })
    await ready()
    expect(screen.getByText(why)).toBeInTheDocument()
    expect(within(list('To prepare')).getByText('Nothing to show yet.')).toBeInTheDocument()
    expect(cards('Ready')).toHaveLength(1)
  })

  it('dims the days’ lists while others load, and never the last 7 days', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((done) => {
      release = done
    })
    const { user } = open(BOARD, {
      range: (_, answer) => answer,
    })
    await ready()
    const fetched = globalThis.fetch
    vi.stubGlobal('fetch', async (request: Request) => {
      if (request.url.includes('start=2026-12-14') && request.url.includes('/range')) await held
      return fetched(request)
    })
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => {
      expect(list('To prepare').querySelector('ul')).toHaveAttribute('aria-busy', 'true')
    })
    expect(list('Needs follow-up').querySelector('ul')).not.toHaveAttribute('aria-busy')
    // Still the days their cards are of.
    expect(cards('To prepare')).toEqual(['Sample Logistics | Wed 2:00 pm | Draft it'])
    release?.()
    expect((await ready()).Ready).toEqual(['Northwind | Tue 9:30 am | Open the pre-read'])
  })

  it('a read that failed says so, and Try again brings the cards', async () => {
    let down = true
    const { user } = open(BOARD, {
      range: (_, answer) =>
        down ? refused(500, 'broken', 'Broken', 'It broke on our side.') : answer,
    })
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 10_000 })
    expect(screen.getByText(/The client meetings couldn't be loaded\./)).toBeInTheDocument()
    expect(document.querySelector('[data-slot="board-list"]')).toBeNull()
    down = false
    await user.click(again)
    expect((await ready()).Ready).toHaveLength(2)
  })
})

it('a switch to Board asks for nothing, and is kept for next time', async () => {
  const { user, server, search } = open('/calendar')
  await screen.findByRole('button', { name: /^Sample Logistics growth plans/ })
  const before = server.sent.length
  await user.click(screen.getByRole('radio', { name: 'Board' }))
  expect((await ready())['Needs follow-up'][0]).toContain(LABS_LAST_FRIDAY.company_name)
  expect(search()).toBe('?look=board&time=week')
  expect(server.sent).toHaveLength(before)
  expect(JSON.parse(window.localStorage.getItem('calendar.view') ?? '')).toEqual({
    look: 'board',
    time: 'week',
  })
})
