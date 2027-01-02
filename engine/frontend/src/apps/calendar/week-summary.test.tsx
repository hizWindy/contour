/**
 * The week's Summary (PLAN-V41 T2-7, choices 18 and 19): the button in Calendar's header, and the
 * panel at `/calendar?summary=<the week's Monday>`. It is Tuesday 8 December 2026, 10:15 am in
 * Melbourne.
 *
 * - **It opens with no wait:** read before the press, and nothing is asked of AI.
 * - **What it says:** the week's line, when AI wrote it, and each meeting with its time, its
 *   company, what it's about, one suggestion, where each line comes from, and its one next button.
 * - **Each state:** being written over code's own lines, AI off, meetings that changed, a week with
 *   none, a failed read, and someone without the Meetings tick.
 * - **"Write it again":** once a press, its refusal in words, and its limit for the day.
 * - **The focus** goes back to Summary, and the address is clean after it closes.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { summaryPollMs, type MyWeekSummary } from '@/api/hooks/week-summary'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import {
  browserIn,
  calendarServer,
  refused,
  sentTo,
  SUMMARY_PATH,
  WITH_MEETINGS,
  type CalendarServerOptions,
} from './fake-server'
import { MELBOURNE, NOW, noWeek, PERTH, THIS_MONDAY } from './fixtures'
import { HEALTH_MONDAY, LOGISTICS_WEDNESDAY } from './fixtures-meetings'
import { AI_OFF, LOGISTICS_SUMMED, noMeetings, ownSummary, summaryOut } from './fixtures-summary'
import CalendarPage from './index'

const SUMMARY_LINK = `/calendar?summary=${THIS_MONDAY}`
const THIS_WEEK = 'Your week, 7 to 13 Dec'
const WRITING = 'Writing your summary for the week of 7 December'

function open(address: string, options: CalendarServerOptions = {}) {
  const server = calendarServer({ features: WITH_MEETINGS, hubspot: 'linked', ...options })
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/companies/:key', element: <h1>A company</h1> },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [address] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router, server, search: () => router.state.location.search }
}

const panel = (name = THIS_WEEK): Promise<HTMLElement> => screen.findByRole('dialog', { name })
const summaryButton = (): Promise<HTMLElement> => screen.findByRole('button', { name: 'Summary' })

/** One meeting of the summary, as a person reads it: its heading, then each line and its sources. */
function read(
  box: HTMLElement,
): { heading: string; lines: Record<string, string>; from: string }[] {
  return [...box.querySelectorAll<HTMLElement>('[data-slot="summary-meeting"]')].map((item) => ({
    heading: within(item).getByRole('heading').textContent,
    lines: Object.fromEntries(
      [...item.querySelectorAll('dt')].map((name) => [
        name.textContent,
        name.nextElementSibling?.firstElementChild?.textContent ?? '',
      ]),
    ),
    from: [...item.querySelectorAll('[data-slot="summary-sources"]')]
      .map((sources) => [...sources.children].map((one) => one.textContent).join(' | '))
      .join(' / '),
  }))
}

/** Each meeting's one next button, by its words: a tooltip's words are beside it. */
function steps(box: HTMLElement): (string | null | undefined)[] {
  return [...box.querySelectorAll('[data-slot="next-step"]')].map(
    (step) => step.querySelector('a, button')?.textContent,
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

describe('the button', () => {
  it('opens this week’s summary, read before the press, and asks AI nothing', async () => {
    const { user, server, search } = open('/calendar')
    const button = await summaryButton()
    await user.hover(button)
    await waitFor(() => {
      expect(sentTo(server, 'GET', SUMMARY_PATH)).toHaveLength(1)
    })
    await user.click(button)
    const box = await panel()
    // It was there already: the panel's first paint has it.
    expect(within(box).queryByText('Getting your summary ready')).toBeNull()
    expect(box).toHaveTextContent('4 client meetings. One is with a new client.')
    expect(search()).toBe(`?summary=${THIS_MONDAY}`)
    const asked = sentTo(server, 'GET', SUMMARY_PATH).map((call) => call.search.toString())
    expect(new Set(asked)).toEqual(new Set([`week_start=${THIS_MONDAY}`]))
    expect(server.sent.filter(({ method }) => method !== 'GET')).toEqual([])
  })

  it('is read while the page is quiet, with no hover at all', async () => {
    const { server } = open('/calendar')
    await summaryButton()
    await waitFor(
      () => {
        expect(sentTo(server, 'GET', SUMMARY_PATH)).toHaveLength(1)
      },
      { timeout: 6_000 },
    )
  }, 12_000)

  it('sits before "Book a meeting", and another week opens that week’s', async () => {
    const { user, search } = open('/calendar?week=2026-12-14')
    const button = await summaryButton()
    const book = screen.getByRole('button', { name: 'Book a meeting' })
    expect(button.compareDocumentPosition(book)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    await user.click(button)
    const box = await panel('Your week, 14 to 20 Dec')
    expect(search()).toBe('?week=2026-12-14&summary=2026-12-14')
    expect(box).toHaveTextContent("No client meetings that week, so there's nothing to sum up.")
  })

  it.each([
    ['this month', '/calendar?time=month', THIS_MONDAY],
    ['another month', '/calendar?month=2027-02', '2027-02-01'],
    ['a month that starts on a weekend', '/calendar?month=2027-05', '2027-05-03'],
    ['another day', '/calendar?day=2026-12-16', '2026-12-14'],
  ])('sums up the week a person is looking at: %s', async (_, address, week) => {
    const { user, router } = open(address)
    await user.click(await summaryButton())
    await waitFor(() => {
      expect(new URLSearchParams(router.state.location.search).get('summary')).toBe(week)
    })
  })

  it('is there without Outlook too: client meetings don’t need it', async () => {
    open('/calendar', { week: noWeek('not_connected') })
    expect(await summaryButton()).toBeInTheDocument()
  })

  it('is not there without the Meetings tick', async () => {
    const { server } = open('/calendar', { features: ['calendar.book'] })
    await screen.findByRole('button', { name: 'Book a meeting' })
    expect(screen.queryByRole('button', { name: 'Summary' })).toBeNull()
    expect(sentTo(server, 'GET', SUMMARY_PATH)).toEqual([])
  })
})

describe('what it says', () => {
  it('each meeting: when, who, what it’s about, one suggestion, and where each line is from', async () => {
    open(SUMMARY_LINK)
    const box = await panel()
    await within(box).findByText('4 client meetings. One is with a new client.')
    expect(
      within(box).getByText('Written by AI at 6:41 am from your calls, meetings and deals.'),
    ).toBeInTheDocument()
    expect(read(box)).toEqual([
      {
        heading: 'Mon 3:00 pmSample Health',
        lines: { "What it's about": 'A first look at the Melbourne floor.' },
        from: '',
      },
      {
        heading: 'Tue 10:00 amNorthwind',
        lines: { "What it's about": 'Agreeing the scope of the fit-out.' },
        from: 'Meeting, 20 Nov(app.hubspot.com) (opens in a new tab)',
      },
      {
        heading: 'Wed 2:00 pmSample Logistics',
        lines: {
          "What it's about": 'Choosing between the two test fits you sent.',
          Suggestion: 'Ask who signs off. Jo says the CFO decides.',
        },
        from:
          'Meeting, 20 Nov(app.hubspot.com) (opens in a new tab) / ' +
          "Call, 27 Nov(app.hubspot.com) (opens in a new tab) | Call, 30 Nov (on the client's page)",
      },
      {
        heading: 'Thu 11:00 amSample Labs',
        lines: {
          "What it's about": 'A bigger floor, after the new hires.',
          'What we know': 'Last contact 4 Dec, a meeting.',
        },
        from: 'News, 1 Dec(news.example.com) (opens in a new tab)',
      },
    ])
  })

  it('a company opens its meeting, and each meeting has its one next button', async () => {
    const { user, search } = open(SUMMARY_LINK, {
      features: [...WITH_MEETINGS, 'companies.call_logs'],
    })
    const box = await panel()
    await within(box).findByRole('link', { name: 'Sample Logistics' })
    expect(steps(box)).toEqual([
      'How did it go?: Sample Health, Mon 3:00 pm',
      'Open the pre-read: Northwind, Tue 10:00 am',
      'Draft it: Sample Logistics, Wed 2:00 pm',
      'Open the pre-read: Sample Labs, Thu 11:00 am',
    ])
    await user.click(within(box).getByRole('link', { name: 'Sample Logistics' }))
    expect(search()).toBe(`?meeting=${encodeURIComponent(LOGISTICS_WEDNESDAY.key)}`)
    expect(await panel('Sample Logistics')).toHaveTextContent('Sample Logistics growth plans')
  })

  it.each([
    ['a promise', { kind: 'promise', label: 'Promise, 2 Jan' }],
    ['a call', { kind: 'call', label: 'Call, 30 Nov' }],
    ['a meeting', { kind: 'meeting', label: 'Meeting, 20 Nov' }],
  ] as const)(
    '%s with no page in HubSpot opens its client’s page, in the same tab',
    async (_, source) => {
      const { user, router } = open(SUMMARY_LINK, {
        // For everyone: nothing of HubSpot's is needed.
        hubspot: 'none',
        summary: () =>
          summaryOut({
            meetings: [{ ...LOGISTICS_SUMMED, suggestion_sources: [{ ...source, url: null }] }],
          }),
      })
      const link = await within(await panel()).findByRole('link', {
        name: new RegExp(`^${source.label}.*on the client's page`),
      })
      expect(link).toHaveAttribute('href', `/companies/${LOGISTICS_WEDNESDAY.company_key ?? ''}`)
      expect(link).not.toHaveAttribute('target')
      await user.click(link)
      expect(await screen.findByRole('heading', { name: 'A company' })).toBeInTheDocument()
      expect(router.state.historyAction).toBe('PUSH')
    },
  )

  it.each<[string, Partial<CalendarServerOptions>, string | null]>([
    ['a meeting with no company', {}, null],
    [
      'someone who can’t open Companies',
      { features: ['calendar.book', 'companies.meetings'] },
      LOGISTICS_WEDNESDAY.company_key,
    ],
  ])('a source with nowhere to go is words only: %s', async (_, options, companyKey) => {
    open(SUMMARY_LINK, {
      ...options,
      summary: () =>
        summaryOut({
          meetings: [
            { ...LOGISTICS_SUMMED, meeting: { ...LOGISTICS_WEDNESDAY, company_key: companyKey } },
          ],
        }),
    })
    const box = await panel()
    await within(box).findByText('Call, 30 Nov')
    expect(within(box).queryByRole('link', { name: /30 Nov/ })).toBeNull()
  })

  it('keeps HubSpot’s links for someone with a HubSpot user, and news for everyone', async () => {
    open(SUMMARY_LINK, { hubspot: 'none' })
    const box = await panel()
    await within(box).findByText('Call, 27 Nov')
    expect(within(box).queryByRole('link', { name: /hubspot/ })).toBeNull()
    expect(within(box).getByRole('link', { name: /News, 1 Dec/ })).toHaveAttribute(
      'href',
      'https://news.example.com/sample-labs-hires',
    )
  })

  it('a link that isn’t a web address is words only', async () => {
    open(SUMMARY_LINK, {
      summary: () =>
        summaryOut({
          meetings: [
            {
              ...LOGISTICS_SUMMED,
              about_sources: [{ kind: 'news', label: 'News, 1 Dec', url: 'javascript:alert(1)' }],
              suggestion_sources: [],
            },
          ],
        }),
    })
    const box = await panel()
    await within(box).findByText(/News, 1 Dec/)
    expect(within(box).queryByRole('link', { name: /News/ })).toBeNull()
  })

  it('times are in the person’s own zone, and a day it was not written today is said', async () => {
    open('/calendar?summary=2026-12-09', {
      summary: () =>
        summaryOut({
          time_zone: PERTH,
          written_at: '2026-12-06T22:50:00Z',
          meetings: [LOGISTICS_SUMMED],
        }),
    })
    const box = await panel()
    expect(
      await within(box).findByText(
        'Written by AI on Mon 7 Dec at 6:50 am from your calls, meetings and deals.',
      ),
    ).toBeInTheDocument()
    expect(within(box).getByRole('heading', { level: 3 })).toHaveTextContent('Wed 11:00 am')
  })
})

describe('while AI writes it', () => {
  it('shows code’s own lines under its steps, then AI’s, and says it is ready', async () => {
    let answer: MyWeekSummary = ownSummary({ state: 'writing', stage: 1, can_write: false })
    const { server } = open(SUMMARY_LINK, { summary: () => answer })
    const box = await panel()
    expect(await within(box).findByText(WRITING)).toBeInTheDocument()
    // What is known already is there meanwhile.
    expect(box).toHaveTextContent('Last contact 27 Nov, a call.')
    expect(within(box).queryByRole('button', { name: /^Write it/ })).toBeNull()
    expect(within(box).queryByText(/Written by AI/)).toBeNull()

    answer = summaryOut()
    expect(
      await within(box).findByText('Ask who signs off. Jo says the CFO decides.', undefined, {
        timeout: 6_000,
      }),
    ).toBeInTheDocument()
    expect(within(box).queryByText(WRITING)).toBeNull()
    expect(within(box).getByText('The summary is ready.')).toHaveAttribute('aria-live', 'polite')
    expect(sentTo(server, 'GET', SUMMARY_PATH).length).toBeGreaterThan(1)
  }, 12_000)

  it('is there at once when it is opened again once it is written (T3-9)', async () => {
    let answer: MyWeekSummary = ownSummary({ state: 'writing', stage: 1, can_write: false })
    const { queryClient, router } = open(SUMMARY_LINK, { summary: () => answer })
    // As in the app, where an answer counts as fresh for a while.
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 15_000 } })
    await within(await panel()).findByText(WRITING)
    await act(() => router.navigate('/calendar'))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    answer = summaryOut()
    await act(() => router.navigate(SUMMARY_LINK))
    // Not 2 seconds later, as while it is open.
    expect(
      await within(await panel()).findByText('Ask who signs off. Jo says the CFO decides.'),
    ).toBeInTheDocument()
  })

  it('says nothing is ready when AI could not write it, and why instead', async () => {
    let answer: MyWeekSummary = ownSummary({ state: 'writing', stage: 1, can_write: false })
    open(SUMMARY_LINK, { summary: () => answer })
    const box = await panel()
    await within(box).findByText(WRITING)
    answer = ownSummary({ notes: ["Claude was busy. Here's what we know."] })
    expect(
      await within(box).findByText("Claude was busy. Here's what we know.", undefined, {
        timeout: 6_000,
      }),
    ).toBeInTheDocument()
    expect(within(box).queryByText('The summary is ready.')).toBeNull()
    expect(within(box).getByRole('button', { name: 'Write it now' })).toBeInTheDocument()
  }, 12_000)
})

describe('writing it again', () => {
  it('says so when meetings changed, and one press starts it once', async () => {
    let answer: MyWeekSummary = summaryOut({ changed: true })
    const { user, server } = open(SUMMARY_LINK, {
      summary: () => answer,
      routes: ({ method, path }) => {
        if (method !== 'POST' || path !== SUMMARY_PATH) return undefined
        answer = summaryOut({ state: 'writing', stage: 0, can_write: false, writes_left: 5 })
        return Response.json(answer, { status: 202 })
      },
    })
    const box = await panel()
    expect(
      await within(box).findByText('Meetings changed since this was written.'),
    ).toBeInTheDocument()
    const again = within(box).getByRole('button', { name: 'Write it again' })
    again.focus()
    await user.keyboard('{Enter}')
    await user.keyboard('{Enter}')
    expect(await within(box).findByText(WRITING)).toBeInTheDocument()
    // The summary from before stays under it.
    expect(box).toHaveTextContent('Ask who signs off. Jo says the CFO decides.')
    expect(within(box).queryByText('Meetings changed since this was written.')).toBeNull()
    expect(
      sentTo(server, 'POST', SUMMARY_PATH).map(({ search: asked }) => asked.toString()),
    ).toEqual([`week_start=${THIS_MONDAY}`])

    answer = summaryOut({ writes_left: 5, written_at: '2026-12-07T23:16:00Z' })
    expect(
      await within(box).findByText(/^Written by AI at 10:16 am/, undefined, { timeout: 6_000 }),
    ).toBeInTheDocument()
    // Nothing left to press, so a keyboard goes on from the panel itself.
    expect(within(box).queryByRole('button', { name: /^Write it/ })).toBeNull()
    await waitFor(() => {
      expect(document.activeElement).toBe(box)
    })
  }, 15_000)

  it('a try that went wrong brings the button back, with the focus on it', async () => {
    let answer: MyWeekSummary = ownSummary()
    const { user } = open(SUMMARY_LINK, {
      summary: () => answer,
      routes: ({ method, path }) => {
        if (method !== 'POST' || path !== SUMMARY_PATH) return undefined
        answer = ownSummary({ state: 'writing', can_write: false, writes_left: 5 })
        return Response.json(answer, { status: 202 })
      },
    })
    const box = await panel()
    await user.click(await within(box).findByRole('button', { name: 'Write it now' }))
    await within(box).findByText(WRITING)
    answer = ownSummary({ notes: ["Claude was busy. Here's what we know."], writes_left: 5 })
    await within(box).findByText("Claude was busy. Here's what we know.", undefined, {
      timeout: 6_000,
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(within(box).getByRole('button', { name: 'Write it now' }))
    })
  }, 15_000)

  it('has nothing to press while the summary is still right', async () => {
    open(SUMMARY_LINK)
    const box = await panel()
    await within(box).findByText('4 client meetings. One is with a new client.')
    expect(within(box).queryByRole('button', { name: /^Write it/ })).toBeNull()
  })

  it('a refusal is told in the server’s words, and the button is there to try again', async () => {
    const { user } = open(SUMMARY_LINK, {
      summary: () => summaryOut({ changed: true }),
      routes: ({ method, path }) =>
        method === 'POST' && path === SUMMARY_PATH
          ? refused(
              409,
              'week_summary_ai_limit',
              "AI can't write this now",
              "The week's summary has reached its AI limit for today.",
            )
          : undefined,
    })
    const box = await panel()
    await user.click(await within(box).findByRole('button', { name: 'Write it again' }))
    expect(await screen.findByText("AI can't write this now")).toBeInTheDocument()
    await waitFor(() => {
      expect(within(box).getByRole('button', { name: 'Write it again' })).not.toHaveAttribute(
        'aria-disabled',
      )
    })
  })

  it('at the day’s limit it says so in place of the button', async () => {
    const why = "You've had this written 6 times today. That is the most for one day."
    open(SUMMARY_LINK, {
      summary: () => summaryOut({ changed: true, can_write: false, writes_left: 0, why_not: why }),
    })
    const box = await panel()
    expect(await within(box).findByText(why)).toBeInTheDocument()
    expect(within(box).queryByRole('button', { name: /^Write it/ })).toBeNull()
    // The line that says it changed is still there.
    expect(box).toHaveTextContent('Meetings changed since this was written.')
  })

  it('a Viewer reads it, with no button that starts something', async () => {
    open(SUMMARY_LINK, { role: 'viewer', summary: () => summaryOut({ changed: true }) })
    const box = await panel()
    await within(box).findByText('4 client meetings. One is with a new client.')
    expect(
      within(box)
        .queryAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Close'])
    expect(steps(box)).toEqual([
      'Open the pre-read: Northwind, Tue 10:00 am',
      'Open the pre-read: Sample Labs, Thu 11:00 am',
    ])
  })
})

describe('when there is no summary from AI', () => {
  it('AI off: code’s own lines, and it says so once', async () => {
    open(SUMMARY_LINK, { summary: () => AI_OFF })
    const box = await panel()
    expect(
      await within(box).findByText("AI is off for this. Here's what we know."),
    ).toBeInTheDocument()
    expect(box.textContent.match(/AI is off/g)).toHaveLength(1)
    expect(within(box).queryByRole('button', { name: /^Write it/ })).toBeNull()
    expect(within(box).queryByText(/Written by AI/)).toBeNull()
    expect(read(box).map(({ lines }) => lines)).toEqual([
      {
        "What it's about": 'Sample Logistics growth plans',
        'What we know': 'Last contact 27 Nov, a call.',
      },
      {
        "What it's about": 'Test fit for Sample Labs',
        'What we know': 'First meeting. Nothing saved yet.',
      },
    ])
  })

  it('a week with no client meeting', async () => {
    open(SUMMARY_LINK, { summary: noMeetings })
    expect(await panel()).toHaveTextContent(
      "No client meetings this week, so there's nothing to sum up.",
    )
  })

  it('a read that failed says so, and can be tried again', async () => {
    let down = true
    const { user } = open(SUMMARY_LINK, {
      summary: () =>
        down
          ? refused(500, 'server_error', 'Something went wrong', 'Try again in a minute.')
          : summaryOut(),
    })
    const box = await panel()
    expect(
      await within(box).findByText("We couldn't load your summary.", undefined, {
        timeout: 15_000,
      }),
    ).toBeInTheDocument()
    down = false
    await user.click(within(box).getByRole('button', { name: 'Try again' }))
    expect(
      await within(box).findByText('4 client meetings. One is with a new client.'),
    ).toBeInTheDocument()
  }, 25_000)

  it('without the Meetings tick it says who to ask, and asks for nothing', async () => {
    const { server } = open(SUMMARY_LINK, { features: ['calendar.book'] })
    expect(await panel()).toHaveTextContent(
      "You don't have access to Meetings. Ask Pat Sample to turn it on.",
    )
    expect(sentTo(server, 'GET', SUMMARY_PATH)).toEqual([])
  })

  it('an address with no day in it opens nothing', async () => {
    open('/calendar?summary=next')
    await summaryButton()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('closing it', () => {
  it('cleans the address, keeps the days, and gives the focus back to Summary', async () => {
    const { user, search } = open('/calendar?week=2026-12-14')
    await user.click(await summaryButton())
    await panel('Your week, 14 to 20 Dec')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(search()).toBe('?week=2026-12-14')
    expect(document.activeElement).toBe(await summaryButton())
  })

  it('on a phone it is a sheet, and closes the same way', async () => {
    asPhone()
    const { user, search } = open(SUMMARY_LINK)
    const box = await panel()
    await within(box).findByText('4 client meetings. One is with a new client.')
    await user.click(within(box).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(search()).toBe('')
    })
  })
})

describe('how often it is read', () => {
  it('every 2 seconds while AI writes, slower while reads fail', () => {
    const writing = ownSummary({ state: 'writing' })
    expect([0, 1, 2, 10].map((failures) => summaryPollMs(writing, failures))).toEqual([
      2_000, 4_000, 8_000, 30_000,
    ])
  })

  it('every 3 seconds while one of its pre-reads is drafted, else once a minute', () => {
    const drafting = summaryOut({
      meetings: [
        {
          ...LOGISTICS_SUMMED,
          meeting: { ...HEALTH_MONDAY, pre_read: { id: 'x', status: 'drafting', sent_at: null } },
        },
      ],
    })
    expect(summaryPollMs(drafting)).toBe(3_000)
    expect(summaryPollMs(summaryOut())).toBe(60_000)
    expect(summaryPollMs(undefined)).toBe(60_000)
  })
})
