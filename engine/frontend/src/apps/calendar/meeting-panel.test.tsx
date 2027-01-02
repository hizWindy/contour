/**
 * One meeting's panel, from its address (PLAN-V41 T2-2): `/calendar?meeting=<key>`, as Table, the
 * line at the top, Today, Plan my day and a pasted link open it. It is Tuesday 8 December 2026,
 * 10:15 am in Melbourne.
 *
 * - **Each kind of key opens,** on the days on the screen and on any other day.
 * - **Its step and its one button,** and what each button does.
 * - **My thank-you email** after a held meeting, and nothing asked for any other (T3-4).
 * - **Each state:** not here any more, a failed read, and someone without the Meetings tick.
 * - **The focus** goes back, and the address is clean after it closes.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { preReadHref } from '@/apps/companies/meetings/params'
import {
  beingWritten,
  THANK_YOU_PATH,
  thankYou,
} from '@/apps/companies/meetings/thank-you-fixtures'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { meetingHref } from './address'
import { NORTHWIND_BOOKING } from './booking/fixtures'
import {
  browserIn,
  calendarServer,
  RANGE_PATH,
  refused,
  sentTo,
  WITH_MEETINGS,
  type CalendarServerOptions,
  type Sent,
} from './fake-server'
import { MELBOURNE, NORTHWIND, noWeek, NOW } from './fixtures'
import {
  clientMeeting,
  HEALTH_MONDAY,
  LABS_LAST_FRIDAY,
  LOGISTICS_MONDAY,
  LOGISTICS_WEDNESDAY,
  MEETINGS,
  NORTHWIND_TODAY,
  TEAM_WEDNESDAY,
  TYPED_NEXT_WEEK,
} from './fixtures-meetings'
import CalendarPage from './index'

const BOOKING_PATH = `/api/v1/calendar/bookings/${NORTHWIND_BOOKING.id}`
const FORMS_PATH = '/api/v1/companies/meetings/forms'

/** The records a meeting's day is looked up in, as their routes answer. */
function records(meetings: readonly MeetingRangeItem[]) {
  return ({ method, path }: Sent): Response | undefined => {
    if (method !== 'GET' || path === RANGE_PATH) return undefined
    const meeting = meetings.find(
      (item) => item.meeting_id && path === `/api/v1/companies/meetings/${item.meeting_id}`,
    )
    if (meeting) {
      return Response.json({
        company_name: meeting.company_name,
        form: null,
        meeting: { id: meeting.meeting_id, title: meeting.title, starts_at: meeting.starts_at },
      })
    }
    const form = meetings.find((item) => path === `${FORMS_PATH}/${item.key.replace('form:', '')}`)
    if (form) return Response.json({ meeting: { starts_at: form.starts_at }, status: 'draft' })
    return undefined
  }
}

function open(address: string, options: CalendarServerOptions = {}) {
  const own = options.routes
  const look = records(options.meetings ?? MEETINGS)
  const server = calendarServer({
    features: [...WITH_MEETINGS, 'companies.call_logs'],
    ...options,
    routes: async (call) => (await own?.(call)) ?? look(call),
  })
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [address] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router, server, search: () => router.state.location.search }
}

const panel = (name: string): Promise<HTMLElement> => screen.findByRole('dialog', { name })
/** The facts, by their names. */
function facts(box: HTMLElement): Record<string, string> {
  const names = [...box.querySelectorAll('dt')]
  return Object.fromEntries(
    names.map((name) => [name.textContent, name.nextElementSibling?.textContent ?? '']),
  )
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  browserIn(MELBOURNE)
  asLaptop()
})

afterEach(() => {
  window.localStorage.clear()
  toast.dismiss()
})

describe('a link opens its panel', () => {
  it('for a meeting on the days on the screen, with no more asked', async () => {
    const { server } = open(meetingHref(LOGISTICS_WEDNESDAY.key))
    const box = await panel('Sample Logistics')
    expect(box).toHaveTextContent('Wednesday 9 December, 2:00 to 3:00 pm')
    expect(box).toHaveTextContent('Sample Logistics growth plans')
    expect(box).toHaveTextContent("To prepare. Its pre-read isn't started.")
    expect(facts(box)).toEqual({
      Where: 'Teams',
      Who: 'Sam, Priya',
      Whose: 'You',
      'Pre-read': 'Not started',
      'Follow-up': 'Not yet',
    })
    await waitFor(() => {
      expect(screen.getAllByText('Sample Logistics growth plans').length).toBeGreaterThan(0)
    })
    // The days on the screen had it, or its own day was asked for while they were on their way.
    const asked = sentTo(server, 'GET', RANGE_PATH).map(({ search }) => search.toString())
    expect(asked[0]).toBe('')
  })

  it.each([
    ['from HubSpot, last week', LABS_LAST_FRIDAY, 'Friday 4 December, 3:00 to 4:00 pm'],
    ['typed by hand, next week', TYPED_NEXT_WEEK, 'Tuesday 15 December, 9:30 to 10:30 am'],
  ])('for one %s', async (_, item, when) => {
    open(meetingHref(item.key))
    const box = await panel(item.company_name ?? '')
    expect(box).toHaveTextContent(when)
    expect(box).toHaveTextContent(item.title)
  })

  it('for my own booking, by its booking, with its Brief, Move and Cancel', async () => {
    const later: MeetingRangeItem = {
      ...NORTHWIND_TODAY,
      starts_at: '2026-12-22T23:00:00Z',
      ends_at: '2026-12-23T00:00:00Z',
    }
    open(meetingHref(later.key), {
      meetings: [later],
      routes: ({ path }) =>
        path === BOOKING_PATH
          ? Response.json({
              ...NORTHWIND_BOOKING,
              starts_at: later.starts_at,
              ends_at: later.ends_at,
            })
          : undefined,
    })
    const box = await panel('Northwind')
    expect(box).toHaveTextContent('Wednesday 23 December, 10:00 to 11:00 am')
    expect(within(box).getByRole('link', { name: 'Open the pre-read: Northwind' })).toHaveAttribute(
      'href',
      preReadHref(NORTHWIND_TODAY.pre_read?.id ?? ''),
    )
    expect(within(box).getByRole('link', { name: /^Brief/ })).toHaveAttribute(
      'href',
      `/calendar?booking=${NORTHWIND_BOOKING.id}`,
    )
    expect(
      within(box)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(expect.arrayContaining([`Move: ${later.title}`, `Cancel meeting: ${later.title}`]))
  })

  it('for a teammate’s booking, by the day in its address, with no button for me', async () => {
    const { server } = open(meetingHref(TEAM_WEDNESDAY.key, '2026-12-09'))
    const box = await panel('Sample Health')
    expect(box).toHaveTextContent('Sample Health kick-off')
    expect(facts(box)).toMatchObject({ Whose: 'Priya', 'Pre-read': 'Sent' })
    expect(within(box).queryByRole('link')).toBeNull()
    expect(box.querySelector('[data-slot="next-step"]')).toBeNull()
    const asked = sentTo(server, 'GET', RANGE_PATH).map(({ search }) => search.toString())
    expect(asked).toContain('start=2026-12-09&days=1&who=all')
  })

  it('with Outlook not connected too', async () => {
    open(meetingHref(LABS_LAST_FRIDAY.key), { week: noWeek('not_connected') })
    expect(await panel('Sample Labs')).toHaveTextContent('Floor plan questions')
  })
})

describe('its next step', () => {
  it('Draft it stays on the page, says Drafting, then opens the pre-read in its place', async () => {
    let item: MeetingRangeItem = LOGISTICS_WEDNESDAY
    const { user, server, search } = open(meetingHref(item.key), {
      range: (_, answer) => ({
        ...answer,
        items: answer.items.map((one) => (one.key === item.key ? item : one)),
      }),
      routes: ({ method, path }) => {
        if (method !== 'POST' || path !== FORMS_PATH) return undefined
        item = {
          ...item,
          pre_read: {
            id: 'f0f0f0f0-0000-0000-0000-000000000005',
            status: 'drafting',
            sent_at: null,
          },
          button: 'open_pre_read',
        }
        return Response.json(
          {
            id: item.pre_read?.id,
            status: 'drafting',
            sent_at: null,
            sent_to: [],
            meeting: { meeting_id: item.meeting_id },
          },
          { status: 201 },
        )
      },
    })
    const box = await panel('Sample Logistics')
    const draft = within(box).getByRole('button', { name: 'Draft it: Sample Logistics' })
    expect(draft).toHaveAccessibleDescription(/./)
    draft.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(facts(box)['Pre-read']).toBe('Drafting')
    })
    expect(box).toHaveTextContent('To prepare. Its pre-read is being drafted.')
    expect(sentTo(server, 'POST', FORMS_PATH).map(({ body }) => body)).toEqual([
      { meeting_id: '9005', where: 'online' },
    ])
    expect(search()).toBe('?meeting=meeting%3A9005')
    // The button became the next one, and kept the focus.
    const openIt = await within(box).findByRole('link', {
      name: 'Open the pre-read: Sample Logistics',
    })
    expect(document.activeElement).toBe(openIt)

    item = {
      ...item,
      step: 'ready',
      pre_read: { id: 'f0f0f0f0-0000-0000-0000-000000000005', status: 'draft', sent_at: null },
    }
    await waitFor(
      () => {
        expect(box).toHaveTextContent('Ready. Its pre-read is ready.')
      },
      { timeout: 8_000 },
    )
  }, 20_000)

  it('a draft that could not start says why, and can be tried again', async () => {
    const { user } = open(meetingHref(LOGISTICS_WEDNESDAY.key), {
      routes: ({ method, path }) =>
        method === 'POST' && path === FORMS_PATH
          ? refused(409, 'ai_limit', "Today's AI limit is reached", 'Ask Pat Sample.')
          : undefined,
    })
    const box = await panel('Sample Logistics')
    await user.click(within(box).getByRole('button', { name: /^Draft it/ }))
    expect(await screen.findByText("Today's AI limit is reached")).toBeInTheDocument()
    expect(within(box).getByRole('button', { name: /^Draft it/ })).not.toHaveAttribute(
      'aria-disabled',
    )
  })

  it('How did it go? opens what it always did, in this panel’s place', async () => {
    const { user, search } = open(meetingHref(HEALTH_MONDAY.key))
    const box = await panel('Sample Health')
    expect(box).toHaveTextContent('Needs follow-up. It ended, and nothing is written about it yet.')
    await user.click(within(box).getByRole('link', { name: 'How did it go?: Sample Health' }))
    expect(search()).toBe(`?follow_up=${HEALTH_MONDAY.booking_id ?? ''}`)
  })

  it.each([
    ['needs_look', 'send_notes', '/assistant/call-logs?tab=needs-look'],
    ['teammate', null, null],
  ] as const)('notes that only wait to be sent say so: %s', async (where, button, href) => {
    const waiting = {
      ...LABS_LAST_FRIDAY,
      follow_up: 'not_sent',
      notes_wait: where,
      button,
    } as const
    open(meetingHref(waiting.key), { meetings: [waiting] })
    const box = await panel('Sample Labs')
    expect(box).toHaveTextContent("Needs follow-up. Its notes aren't in HubSpot yet.")
    expect(facts(box)['Follow-up']).toBe('Notes not sent yet')
    const send = within(box).queryByRole('link', { name: 'Check and send: Sample Labs' })
    expect(send?.getAttribute('href') ?? null).toBe(href)
  })

  it('Log meeting opens its own panel, and the focus comes back to the page', async () => {
    const { user, search } = open(meetingHref(LABS_LAST_FRIDAY.key))
    const box = await panel('Sample Labs')
    await user.click(within(box).getByRole('button', { name: 'Log meeting: Sample Labs' }))
    const log = await screen.findByRole('dialog', { name: /Log/ })
    expect(log).toHaveTextContent('Sample Labs')
    expect(search()).toBe('')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Book a meeting' }))
  })

  it('is not there for someone who may not do it', async () => {
    open(meetingHref(LABS_LAST_FRIDAY.key), { features: WITH_MEETINGS })
    const box = await panel('Sample Labs')
    // Logging a meeting needs the Call logs tick.
    expect(box.querySelector('[data-slot="next-step"]')).toBeNull()
  })
})

describe('my thank-you email, after the meeting', () => {
  const email = (box: HTMLElement) => within(box).findByRole('region', { name: 'Thank-you email' })
  const answering = (answer: () => unknown): CalendarServerOptions => ({
    routes: ({ path }) => (path === THANK_YOU_PATH ? Response.json(answer()) : undefined),
  })

  it('shows under the facts, first being written and then ready to check', async () => {
    let now = beingWritten()
    const { server } = open(
      meetingHref(LOGISTICS_MONDAY.key),
      answering(() => now),
    )
    const box = await panel('Sample Logistics')
    const part = await email(box)
    expect(part).toHaveTextContent('Writing the thank-you email to Jo Sample')
    now = thankYou()
    expect(
      await within(part).findByRole('textbox', { name: 'Subject' }, { timeout: 8_000 }),
    ).toHaveValue('Thank you for your time on Tuesday 17 November')
    expect(within(part).getByRole('button', { name: 'Copy the email' })).toBeVisible()
    // By HubSpot's id, because this one wasn't booked here.
    const asked = sentTo(server, 'GET', THANK_YOU_PATH).map(({ search }) => search.toString())
    expect(new Set(asked)).toEqual(new Set(['meeting_id=9002']))
  }, 20_000)

  it('is asked for by my booking when I booked it, as "How did it go?" asks', async () => {
    const held: MeetingRangeItem = {
      ...HEALTH_MONDAY,
      follow_up: 'answered',
      step: 'done',
      button: null,
    }
    const { server } = open(meetingHref(held.key), {
      ...answering(() => thankYou()),
      meetings: MEETINGS.map((item) => (item.key === held.key ? held : item)),
    })
    await email(await panel('Sample Health'))
    expect(
      sentTo(server, 'GET', THANK_YOU_PATH).map(({ search }) => search.get('booking_id')),
    ).toContain(held.booking_id)
  })

  it('shows nothing when there is none', async () => {
    const { server } = open(
      meetingHref(LOGISTICS_MONDAY.key),
      answering(() => thankYou({ state: 'none', id: null, subject: null, body: null })),
    )
    const box = await panel('Sample Logistics')
    await waitFor(() => {
      expect(sentTo(server, 'GET', THANK_YOU_PATH)).toHaveLength(1)
    })
    expect(within(box).queryByText('Thank-you email')).toBeNull()
  })

  it.each([
    ['one that is still to come', LOGISTICS_WEDNESDAY],
    ['one with nothing written yet', LABS_LAST_FRIDAY],
    ["a teammate's", { ...LOGISTICS_MONDAY, mine: false, owner_name: 'Priya' }],
  ])('asks nothing for %s', async (_, item) => {
    const { server } = open(meetingHref(item.key), {
      ...answering(() => thankYou()),
      meetings: [...MEETINGS.filter((one) => one.key !== item.key), item],
    })
    const box = await panel(item.company_name ?? '')
    expect(within(box).queryByText('Thank-you email')).toBeNull()
    expect(sentTo(server, 'GET', THANK_YOU_PATH)).toHaveLength(0)
  })
})

describe('closing it', () => {
  it('cleans the address, keeps the view, and gives the focus back to what opened it', async () => {
    const { user, search } = open('/calendar?look=calendar&time=week', {
      meetings: [clientMeeting({ key: 'meeting:9005', company_name: 'Sample Logistics' })],
    })
    const event = await screen.findByRole('button', { name: /^Fit-out meeting/ })
    await user.click(event)
    await user.click(within(await screen.findByRole('dialog')).getByRole('link', { name: /^Open/ }))
    await panel('Sample Logistics')
    expect(search()).toBe('?look=calendar&time=week&meeting=meeting%3A9005')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(search()).toBe('?look=calendar&time=week')
    expect(document.activeElement).toBe(event)
  })
})

describe('when there is nothing to show', () => {
  it('a meeting that isn’t there any more says so', async () => {
    open('/calendar?meeting=meeting%3A404404')
    const box = await panel('Client meeting')
    expect(await within(box).findByText("This meeting isn't here.")).toBeInTheDocument()
    expect(box).toHaveTextContent('It may have been deleted in HubSpot, or moved to another day.')
  })

  it('a teammate’s booking that left its day says so too', async () => {
    open(meetingHref(TEAM_WEDNESDAY.key, '2026-12-17'))
    expect(await screen.findByText("This meeting isn't here.")).toBeInTheDocument()
  })

  it('a read that failed says so, and can be tried again', async () => {
    let down = true
    const { user } = open(meetingHref(LABS_LAST_FRIDAY.key), {
      routes: ({ path }) =>
        down && path === `/api/v1/companies/meetings/${LABS_LAST_FRIDAY.meeting_id ?? ''}`
          ? refused(500, 'server_error', 'Something went wrong', 'Try again in a minute.')
          : undefined,
      // The page doesn't have it among its follow-ups, so its own record is asked for.
      range: (_, answer) => ({ ...answer, follow_ups: [] }),
    })
    const box = await panel('Client meeting')
    expect(
      await within(box).findByText("The meeting couldn't be loaded.", undefined, {
        timeout: 15_000,
      }),
    ).toBeInTheDocument()
    down = false
    await user.click(within(box).getByRole('button', { name: 'Try again' }))
    expect(await panel('Sample Labs')).toHaveTextContent('Floor plan questions')
  }, 25_000)

  it('without the Meetings tick it says who to ask, and asks for nothing', async () => {
    const { server } = open(meetingHref(LOGISTICS_WEDNESDAY.key), { features: ['calendar.book'] })
    const box = await panel('Client meeting')
    expect(box).toHaveTextContent(
      "You don't have access to Meetings. Ask Pat Sample to turn it on.",
    )
    expect(sentTo(server, 'GET', RANGE_PATH)).toHaveLength(0)
  })

  it('an address with no meeting in it opens nothing', async () => {
    open('/calendar?meeting=../auth/me')
    await screen.findByRole('button', { name: new RegExp(`^${NORTHWIND.title}`) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
