/**
 * Today as a bento (PLAN-V33 T4-3 and T4-5; PLAN-V22 T2-2 before it) against a fake server, at a
 * laptop's width (1440px) and a phone's (390px): the tiles in their order, Since yesterday under
 * the greeting, each tile's words, empty tiles, the one Navy button, colour only for urgency, each
 * key (J, K, Enter, D, L, V) in the tiles' order, a task's panel, every state, Done with Undo,
 * Sync, the phone's "Speak", and "Add task" and "Email the team". Next up's own buttons are in
 * `next-up-buttons.test.tsx`. Made-up names only: Sample Logistics Pty Ltd, Vitera Pty Ltd,
 * Northwind Pty Ltd, Jo Sample, Sam Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions, Today } from '@/api/types'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { mockApi, type Answer, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { write } from '../card/fixtures'
import { closeCard } from '../card/store'
import { VoiceKey } from '../voice/key'
import { onScreen, showOnScreen } from '../voice/on-screen'
import { closeVoiceBar, isVoiceBarOpen } from '../voice/store'
import { bentoDay, since, TEST_NOW, today, week } from './fixtures'
import TodayPage from './index'
import { placesOf } from './layout'

const TODAY = '/api/v1/companies/assistant/today'
const TASKS = '/api/v1/companies/assistant/tasks'
const OPTIONS = '/api/v1/companies/call-notes/options'
const FORMS = '/api/v1/companies/meetings/forms'
const COMMAND = '/api/v1/companies/assistant/command'
const TASK_PREVIEW = '/api/v1/companies/assistant/tasks/preview'
const SEARCH = '/api/v1/companies/search'

function options(): CallNoteOptions {
  return {
    enabled: true,
    ai_enabled: true,
    sending_ready: true,
    waiting_for: null,
    outcomes: ['Connected', 'No answer'],
    fields: [],
    soft_seconds: 180,
    max_chars: 6000,
    voice_tool: 'browser_service',
  }
}

function signedIn(role: 'staff' | 'viewer'): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: ['companies'],
      features: ['companies.call_logs', 'companies.meetings'],
    },
  }
}

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

function noContent(): Response {
  return new Response(null, { status: 204 })
}

/**
 * The server's tasks, which remember a Done and a reopen as HubSpot would, so reading Today again
 * after a Done doesn't bring the task back.
 */
function taskServer(day: Today = today()): Pick<Open, 'answer' | 'more'> {
  const done = new Set<string>()
  const change =
    (id: string, isDone: boolean): Answer =>
    () => {
      if (isDone) done.add(id)
      else done.delete(id)
      return noContent()
    }
  return {
    answer: () => Response.json({ ...day, tasks: day.tasks.filter((one) => !done.has(one.id)) }),
    more: {
      [`${TASKS}/t1/done`]: change('t1', true),
      [`${TASKS}/t1/reopen`]: change('t1', false),
    },
  }
}

function refusal(status: number, code: string): Response {
  return Response.json(
    { title: "That didn't work", status, detail: 'Try again.', code },
    { status },
  )
}

interface Open {
  /** Today's answer, or a function of the call. */
  answer?: Today | Answer
  /** More answers by path. */
  more?: Record<string, unknown>
  signIn?: SignIn
  /** The call notes switches. */
  switches?: CallNoteOptions
  /** With the V key and its bar, which holds the review card, as the app frame has them. */
  withVoice?: boolean
}

function openToday({
  answer = today(),
  more = {},
  signIn = { state: 'off' },
  switches = options(),
  withVoice = false,
}: Open = {}) {
  const calls = mockApi({ [TODAY]: answer, [OPTIONS]: switches, ...more })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <TodayPage />
      {withVoice ? <VoiceKey /> : null}
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
  const posts = (path: string): Call[] =>
    calls.filter((call) => call.method === 'POST' && call.path === path)
  return { calls, posts, ...view }
}

/** One tile, by its title. */
async function tile(title: string) {
  return within(await screen.findByRole('region', { name: title }))
}

/** The tiles on screen, in the page's order. */
function tilesInOrder(): string[] {
  return [...document.querySelectorAll('[data-slot="today-tile"]')].map(
    (one) => one.getAttribute('data-tile') ?? '',
  )
}

/** The Navy buttons on the page (a button, or a link drawn as one). */
function navy(): Element[] {
  return [...document.querySelectorAll('button[data-variant="default"], a[data-variant="default"]')]
}

/** A status colour (Olive, Ochre, Sand, red, the accent), drawn always, not only on hover. */
const COLOUR = /^(text|bg|border)-(pass|review|watch|destructive|accent)(-|$)/

function coloured(): Element[] {
  return [...document.body.querySelectorAll('[class]')].filter((one) =>
    (one.getAttribute('class') ?? '').split(/\s+/).some((token) => COLOUR.test(token)),
  )
}

/** The row with the focus, by its id. */
function active(): string | null {
  return document.activeElement?.getAttribute('data-row') ?? null
}

function sinceLine(): HTMLElement | null {
  return document.querySelector('[data-slot="since-yesterday"]')
}

/** The page's header: its title, the greeting and Since yesterday, and on a laptop its buttons. */
function pageHeader(): HTMLElement {
  return document.querySelector('[data-slot="page-header"]') as HTMLElement
}

/** On a phone, the header's buttons, Sync and the Checked line, under Next up. */
function phoneTools(): HTMLElement | null {
  return document.querySelector('[data-slot="today-tools"]')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
  showOnScreen(null)
  act(() => {
    closeVoiceBar()
    closeCard()
  })
})

describe('the tiles, in order (choice 21)', () => {
  it('on a laptop (1440px): My week first, then Next up, Your day, Tasks, Waiting on you and Worth a call', async () => {
    asLaptop()
    openToday({ answer: bentoDay() })
    await tile('Next up')
    expect(tilesInOrder()).toEqual(['my-week', 'next-up', 'your-day', 'tasks', 'waiting', 'worth'])
    // My week is a strip the whole width, above every tile (Al-khair's ask, 20 Dec 2026), its
    // title small beside its numbers. Worth a call is as wide, and last.
    const week = screen.getByRole('region', { name: 'My week' })
    expect(within(week).getByRole('heading', { name: 'My week' })).toHaveClass('text-ui')
    const rows = [...(document.querySelector('[data-slot="today-tiles"]')?.children ?? [])]
    expect(rows).toHaveLength(3)
    expect(rows[0]).toBe(week)
    expect(rows[2]).toBe(screen.getByRole('region', { name: 'Worth a call this month' }))
  })

  it('on a laptop, each tile takes its own height, in two columns that fill on their own (PLAN-V41 choice 8)', async () => {
    asLaptop()
    openToday({ answer: bentoDay() })
    await tile('Next up')
    const columns = screen.getByRole('region', { name: 'Your day' }).parentElement
    // One meeting today and one tomorrow: Tasks goes under Next up, Waiting on you under Your day.
    const places = placesOf('medium')
    expect(columns).toHaveClass('flow-root')
    expect([...(columns?.children ?? [])].map((one) => one.getAttribute('data-tile'))).toEqual([
      null, // Next up's own box
      'your-day',
      'tasks',
      'waiting',
    ])
    expect(screen.getByRole('region', { name: 'Next up' }).parentElement).toHaveClass(places.next)
    expect(screen.getByRole('region', { name: 'Your day' })).toHaveClass(places.day)
    expect(screen.getByRole('region', { name: 'Tasks' })).toHaveClass(places.tasks)
    expect(screen.getByRole('region', { name: 'Waiting on you' })).toHaveClass(places.waiting)
  })

  it('on a phone (390px): Next up first, then My week and the small number tiles side by side, Your day, then Worth a call (TBC)', async () => {
    asPhone()
    openToday({ answer: bentoDay() })
    await tile('Next up')
    expect(tilesInOrder()).toEqual(['next-up', 'my-week', 'tasks', 'waiting', 'your-day', 'worth'])
    // My week is a tile there, not the strip (Al-khair's second ask of 20 Dec 2026): the whole
    // width of the number tiles, its title on top as big as theirs.
    const week = screen.getByRole('region', { name: 'My week' })
    expect(week).toHaveClass('col-span-2')
    expect(within(week).getByRole('heading', { name: 'My week' })).toHaveClass('text-section')
    expect(week.parentElement).toBe(screen.getByRole('region', { name: 'Tasks' }).parentElement)
    // The two small tiles sit side by side, each as tall as what it holds (PLAN-V41 choice 8).
    expect(week.parentElement).toHaveClass('grid-cols-2', 'items-start')
    // Tasks is its number there, with "See all tasks": the tasks themselves are on the Tasks tab.
    const tasks = await tile('Tasks')
    expect(document.querySelector('[data-slot="tasks-count"]')).toHaveTextContent('2 today')
    expect(tasks.queryByRole('article')).toBeNull()
    expect(tasks.getByRole('link', { name: /See all tasks/ })).toHaveAttribute(
      'href',
      '/assistant/tasks',
    )
  })

  it('shows only the tiles a person sees', async () => {
    openToday({ answer: bentoDay({ parts: ['calls'], my_week: null, moves: [] }) })
    await tile('Next up')
    expect(tilesInOrder()).toEqual(['next-up', 'waiting'])
  })
})

describe('Since yesterday, under the greeting (choice 23)', () => {
  it('says what changed, each count a link, the news to Worth a call on this page', async () => {
    openToday({ answer: bentoDay(), signIn: signedIn('staff') })
    await waitFor(() => {
      expect(sinceLine()).not.toBeNull()
    })
    const line = sinceLine() as HTMLElement
    expect(line).toHaveTextContent(
      'Since yesterday: 2 new leads, Northwind Pty Ltd moved to Proposal, 1 company in the news and 1 pre-read sent to you.',
    )
    const link = (name: string) => within(line).getByRole('link', { name })
    expect(link('2 new leads')).toHaveAttribute('href', '/leads/results?since=2026-11-18')
    expect(link('Northwind Pty Ltd moved to Proposal')).toHaveAttribute('href', '/deals/501')
    expect(link('1 company in the news')).toHaveAttribute('href', '#worth-a-call')
    expect(document.getElementById('worth-a-call')).toHaveAttribute('data-tile', 'worth')
    expect(link('1 pre-read sent to you')).toHaveAttribute(
      'href',
      '/assistant/meetings/0f3c9a2e-1111-2222-3333-555555555555',
    )
    // The greeting by first name sits over it (the hour is the reader's own).
    expect(line.previousElementSibling?.textContent).toMatch(
      /^Good (morning|afternoon|evening), Jo\.$/,
    )
  })

  it('says "Since Friday" on a Monday, with only what it has', async () => {
    openToday({
      answer: bentoDay({
        since_yesterday: since({
          words: 'Since Friday',
          new_leads: null,
          deals_moved: { count: 3, link: '/deals', deals: [] },
          news: null,
          pre_reads: null,
        }),
      }),
    })
    await waitFor(() => {
      expect(sinceLine()).not.toBeNull()
    })
    const line = sinceLine() as HTMLElement
    expect(line).toHaveTextContent(/^Since Friday: 3 deals moved\.$/)
    expect(within(line).getByRole('link', { name: '3 deals moved' })).toHaveAttribute(
      'href',
      '/deals',
    )
  })

  it('is left out when the server has nothing to say', async () => {
    openToday({ answer: bentoDay({ since_yesterday: null }) })
    await tile('Next up')
    expect(sinceLine()).toBeNull()
    expect(screen.getByText(/^Good (morning|afternoon|evening)\.$/)).toBeInTheDocument()
  })
})

describe("each tile's words", () => {
  it('Next up: the most urgent thing in big words, its context, and "Then:" with the next two', async () => {
    openToday({ answer: bentoDay() })
    const next = await tile('Next up')
    const item = next.getByRole('article')
    expect(item).toHaveAccessibleName(
      'Call: Call Jo Sample about the quote Sample Logistics Pty Ltd',
    )
    expect(item).toHaveTextContent('Overdue, due Tue 17 Nov')
    expect(within(item).getByText("Last contact 3 weeks ago: 'Send the floor plan.'")).toBeVisible()
    expect(within(item).getByText('A$250,000, Proposal')).toBeVisible()
    const then = document.querySelector<HTMLElement>('[data-slot="next-up-then"]')
    expect(then).toHaveTextContent(/^Then:/)
    // The meeting within 2 hours, then the Off track deal step (choice 22).
    expect(
      within(then as HTMLElement)
        .getAllByRole('listitem')
        .map((one) => one.textContent),
    ).toEqual([
      expect.stringContaining('Vitera Pty Ltd'),
      expect.stringContaining('Call the CFO: not contacted for 3 months'),
    ])
  })

  it('Your day: the meetings on a timeline with the now line, who is coming, the deal and the pre-read', async () => {
    openToday({ answer: bentoDay() })
    const day = await tile('Your day')
    const meeting = day.getByRole('article', { name: /Vitera Pty Ltd/ })
    expect(meeting).toHaveTextContent('10:00 am')
    expect(meeting).toHaveTextContent('Sam Sample, Jo Client and 2 more')
    expect(meeting).toHaveTextContent('A$250,000, Proposal')
    expect(meeting).toHaveTextContent('○ Pre-read not started')
    // The now line (9:00 am) comes before the meeting that hasn't started.
    const now = document.querySelector('[data-slot="now-line"]')
    expect(now).toHaveTextContent('Now, 9:00 am')
    expect(now?.compareDocumentPosition(meeting)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    // One quiet button.
    expect(within(meeting).getByRole('button', { name: /^Draft the pre-read/ })).toHaveAttribute(
      'data-variant',
      'outline',
    )
  })

  it('Tasks: a big number, the overdue in words, the top 3 with a tick circle, and "See all tasks"', async () => {
    const more = ['t4', 't5'].map((id) => ({
      ...today().tasks[1],
      id,
      subject: `Follow up ${id}`,
    }))
    openToday({ answer: bentoDay({ tasks: [...bentoDay().tasks, ...more] }) })
    const tasks = await tile('Tasks')
    expect(document.querySelector('[data-slot="tasks-count"]')).toHaveTextContent('4 today')
    expect(tasks.getByText('1 overdue')).toHaveClass('text-review-ink')
    expect(tasks.getAllByRole('article')).toHaveLength(3)
    expect(
      tasks.getByRole('button', { name: 'Done: Call Jo Sample about the quote' }),
    ).toBeVisible()
    // Its words open its panel: a fingertip tall on a touch screen, with one short line too.
    expect(
      tasks.getByRole('button', { name: /^Call: Call Jo Sample about the quote/ }),
    ).toHaveClass('touch:min-h-11')
    expect(tasks.getByRole('link', { name: /See all tasks/ })).toHaveAttribute(
      'href',
      '/assistant/tasks',
    )
  })

  it('Waiting on you: the calls, the deal steps and the pre-reads as numbers, each a link', async () => {
    openToday({ answer: bentoDay() })
    const waiting = await tile('Waiting on you')
    expect(waiting.getByRole('link', { name: '3 calls to confirm' })).toHaveAttribute(
      'href',
      callLogsHref('to_confirm'),
    )
    expect(waiting.getByRole('link', { name: '1 call needs a look' })).toHaveAttribute(
      'href',
      callLogsHref('needs_look'),
    )
    expect(waiting.getByRole('link', { name: '1 deal step' })).toHaveAttribute('href', '/deals/501')
    expect(waiting.getByRole('link', { name: '1 pre-read for you' })).toHaveAttribute(
      'href',
      '/assistant/meetings/0f3c9a2e-1111-2222-3333-555555555555',
    )
  })

  it('Waiting on you: more than one step goes to my deals, Off track first', async () => {
    openToday({
      answer: bentoDay({
        deal_steps: [bentoDay().deal_steps![0], { ...bentoDay().deal_steps![0], id: '502' }],
      }),
    })
    const waiting = await tile('Waiting on you')
    expect(waiting.getByRole('link', { name: '2 deal steps' })).toHaveAttribute(
      'href',
      '/deals?sort=rating',
    )
  })

  it('My week: my numbers against the targets', async () => {
    openToday({ answer: bentoDay() })
    const mine = await tile('My week')
    expect(mine.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      '12 of 14 calls this week',
      '2 of 4 first meetings this month',
      '3 tasks done today',
    ])
  })

  it('My week with no targets (not in the BD team), and no count of the tasks done', async () => {
    openToday({
      answer: bentoDay({
        my_week: week({ calls_target: null, first_meetings_target: null, tasks_done_today: null }),
      }),
    })
    const mine = await tile('My week')
    expect(mine.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      '12 calls this week',
      '2 first meetings this month',
    ])
  })
})

describe('empty tiles (choice 27)', () => {
  const clear = (): Today =>
    bentoDay({
      tasks: [],
      meetings: [],
      calls: { to_confirm: 0, needs_look: 0 },
      deals: [],
      deal_steps: [],
      pre_reads: [],
      moves: [],
      since_yesterday: null,
    })

  it.each([
    ['1440px', asLaptop],
    ['390px', asPhone],
  ] as const)(
    'shrink to one quiet line, or go, and a clear day says "Nothing needs you today." at %s',
    async (_, setWidth) => {
      setWidth()
      openToday({ answer: clear() })
      const next = await tile('Next up')
      expect(next.getByText('Nothing needs you today.')).toHaveClass('font-serif')
      expect(next.queryByRole('article')).toBeNull()
      expect((await tile('Your day')).getByText('No meetings today.')).toHaveClass('font-serif')
      expect((await tile('Waiting on you')).getByText('Nothing waiting on you.')).toHaveClass(
        'font-serif',
      )
      expect(screen.queryByRole('region', { name: 'Worth a call this month' })).toBeNull()
    },
  )

  it('a clear day says how to speak next, and Tasks says none are due', async () => {
    asLaptop()
    openToday({ answer: clear() })
    const next = await tile('Next up')
    expect(next.getByText('Press V to log a call or add a task.')).toBeInTheDocument()
    expect((await tile('Tasks')).getByText('No tasks due today.')).toHaveClass('font-serif')
  })

  it('My week goes when there are no numbers (TBC)', async () => {
    openToday({ answer: bentoDay({ my_week: null }) })
    await tile('Next up')
    expect(screen.queryByRole('region', { name: 'My week' })).toBeNull()
  })
})

describe('one Navy button, and colour only for urgency (choice 28)', () => {
  it.each([
    ['1440px', asLaptop],
    ['390px', asPhone],
  ] as const)("the page's one Navy button is Next up's main one, at %s", async (_, setWidth) => {
    setWidth()
    openToday({ answer: bentoDay() })
    const next = await tile('Next up')
    // Log a call, once the call notes switches are in.
    await next.findByRole('button', { name: /^Log a call/ })
    expect(navy()).toHaveLength(1)
    expect(navy()[0]).toHaveAttribute('data-next-up-main')
  })

  it.each([
    ['1440px', asLaptop],
    ['390px', asPhone],
  ] as const)(
    'an overdue task is Ochre with its clock and its words, and nothing else is coloured, at %s',
    async (_, setWidth) => {
      setWidth()
      openToday({ answer: bentoDay() })
      await tile('Next up')
      expect(coloured().length).toBeGreaterThan(0)
      for (const one of coloured()) {
        expect(one).toHaveClass('text-review-ink')
        expect(one.textContent).toMatch(/overdue/i)
        expect(one.querySelector('svg')).not.toBeNull()
      }
    },
  )

  it('an Off track step has its mark, with its icon and its words, and nothing else is coloured', async () => {
    asLaptop()
    openToday({ answer: bentoDay({ tasks: [], meetings: [] }) })
    const next = await tile('Next up')
    const mark = next.getByText('Off track').closest('[data-rating]')
    expect(mark).toHaveAttribute('data-rating', 'red')
    expect(mark?.querySelector('svg')).not.toBeNull()
    for (const one of coloured()) {
      expect(one.closest('[data-rating="red"]')).not.toBeNull()
    }
  })
})

describe('the keys (choice 6)', () => {
  it('J and K move through the rows in the tiles’ order, and the active one is marked', async () => {
    asLaptop()
    const { user } = openToday({ answer: bentoDay() })
    await tile('Next up')
    const seen: (string | null)[] = []
    for (let step = 0; step < 10; step += 1) {
      await user.keyboard('j')
      seen.push(active())
    }
    expect(seen).toEqual([
      'next-up',
      'meeting:m1',
      // Tomorrow's shows under the day's one meeting (PLAN-V41 choice 8).
      'meeting:m2',
      'task:t1',
      'task:t2',
      'calls:to_confirm',
      'calls:needs_look',
      'count:deal_steps',
      'count:pre_reads',
      'move:41:new_leader',
    ])
    expect(document.activeElement).toHaveAttribute('aria-current', 'true')
    await user.keyboard('k')
    expect(active()).toBe('count:pre_reads')
  })

  it('on a phone, J and K follow its order: the Tasks tile is a number there, and Your day is lower', async () => {
    asPhone()
    const { user } = openToday({ answer: bentoDay() })
    await tile('Next up')
    const seen: (string | null)[] = []
    for (let step = 0; step < 8; step += 1) {
      await user.keyboard('j')
      seen.push(active())
    }
    expect(seen).toEqual([
      'next-up',
      'calls:to_confirm',
      'calls:needs_look',
      'count:deal_steps',
      'count:pre_reads',
      'meeting:m1',
      'meeting:m2',
      'move:41:new_leader',
    ])
  })

  it('Enter does the row’s own button: a number in Waiting on you opens its page', async () => {
    asLaptop()
    const { user } = openToday({ answer: today({ parts: ['calls'] }) })
    await tile('Waiting on you')
    // Next up is the calls to confirm; then the two numbers.
    await user.keyboard('jjj')
    expect(active()).toBe('calls:needs_look')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent('/assistant/call-logs?tab=needs-look')
  })

  it('D on Next up ticks its task done, and Next up stays active on its next item', async () => {
    asLaptop()
    const { posts, user } = openToday(taskServer(bentoDay()))
    const next = await tile('Next up')
    await user.keyboard('j')
    expect(active()).toBe('next-up')
    await user.keyboard('d')
    await waitFor(() => {
      expect(posts(`${TASKS}/t1/done`)).toHaveLength(1)
    })
    // The meeting within 2 hours is next.
    await waitFor(() => {
      expect(next.getByRole('article')).toHaveAccessibleName(/^Vitera Pty Ltd/)
    })
    expect(active()).toBe('next-up')
    expect(document.activeElement).toHaveAttribute('aria-current', 'true')
  })

  it('D on a task in the Tasks tile ticks it done, and the focus moves on', async () => {
    asLaptop()
    const { posts, user } = openToday(taskServer(bentoDay()))
    await tile('Tasks')
    await user.keyboard('jjjj')
    expect(active()).toBe('task:t1')
    await user.keyboard('d')
    await waitFor(() => {
      expect(posts(`${TASKS}/t1/done`)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(active()).toBe('task:t2')
    })
  })

  it('L logs a call with the row’s company, and the focus goes back to the row as it closes', async () => {
    asLaptop()
    const { user } = openToday({ answer: bentoDay() })
    await tile('Your day')
    await user.keyboard('jj')
    expect(active()).toBe('meeting:m1')
    await user.keyboard('l')
    const panel = await screen.findByRole('dialog', {}, { timeout: 5000 })
    expect(within(panel).getAllByText(/Vitera Pty Ltd/).length).toBeGreaterThan(0)
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(active()).toBe('meeting:m1')
    })
    // J and K carry on from there.
    await user.keyboard('j')
    expect(active()).toBe('meeting:m2')
  })

  it('V on a row that names no company uses the row’s company: Next up’s, then the meeting’s', async () => {
    asLaptop()
    const { user } = openToday({ answer: bentoDay() })
    await tile('Next up')
    await user.keyboard('j')
    expect(onScreen()).toEqual({
      onPage: { company_key: '201' },
      names: ['Sample Logistics Pty Ltd'],
    })
    await user.keyboard('j')
    expect(onScreen()).toEqual({
      onPage: { company_key: '202', meeting_id: 'm1' },
      names: ['Vitera Pty Ltd'],
    })
  })

  it('Draft the pre-read in Your day starts it, then opens its page', async () => {
    asLaptop()
    const { posts, user } = openToday({
      more: {
        [FORMS]: () => Response.json({ id: 'f9', meeting: { meeting_id: 'm1' } }),
      },
    })
    const day = await tile('Your day')
    await user.click(day.getByRole('button', { name: /Draft the pre-read: Vitera/ }))
    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent('/assistant/meetings/f9')
    })
    expect(posts(FORMS)[0]?.body).toEqual({ meeting_id: 'm1', where: 'unknown' })
  })
})

describe("a task opens Part 3's panel (choice 21)", () => {
  it.each([
    ['1440px, beside the page', asLaptop],
    ['390px, as a sheet', asPhone],
  ] as const)('from "Then:" under Next up, at %s', async (_, setWidth) => {
    setWidth()
    const { user } = openToday({ answer: bentoDay({ tasks: [today().tasks[1]] }) })
    const next = await tile('Next up')
    // The meeting is next; the Off track step and the task due today are in "Then:".
    await user.click(next.getByRole('button', { name: /Email the floor plan/ }))
    expect(await screen.findByRole('dialog', { name: /Email the floor plan/ })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="task-panel"]')).not.toBeNull()
  })

  it('from the Tasks tile on a laptop, and Esc puts the focus back on its row', async () => {
    asLaptop()
    const { user } = openToday({ answer: bentoDay() })
    const tasks = await tile('Tasks')
    await user.click(tasks.getByRole('button', { name: /^Email: Email the floor plan/ }))
    await screen.findByRole('dialog', { name: /Email the floor plan/ })
    expect(tasks.getByRole('article', { name: 'Email: Email the floor plan' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(active()).toBe('task:t2')
    })
  })
})

describe('"See all tasks" (PLAN-V33 T3-4)', () => {
  it('the header links to every open task, on the Tasks page, at 1440px', async () => {
    asLaptop()
    const { user } = openToday()
    const header = await within(pageHeader()).findByRole('link', { name: /See all tasks/ })
    expect(header).toHaveAttribute('href', '/assistant/tasks')
    await user.click(header)
    expect(screen.getByTestId('where')).toHaveTextContent('/assistant/tasks')
  })

  it('on a phone (390px), the header leaves it to the Tasks tab and the Tasks tile (TBC)', async () => {
    asPhone()
    const { user } = openToday()
    const tasks = await tile('Tasks')
    expect(within(pageHeader()).queryByRole('link', { name: /See all tasks/ })).toBeNull()
    const link = tasks.getByRole('link', { name: /See all tasks/ })
    await user.click(link)
    expect(screen.getByTestId('where')).toHaveTextContent('/assistant/tasks')
  })
})

describe('every state', () => {
  it('loading: the shape of the tiles, still, and only after 200ms', async () => {
    // A server that never answers.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    )
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    renderWithProviders(<TodayPage />, { queryClient })
    const label = screen.getByText('Loading your day.')
    const blocks = label.parentElement?.querySelector('[aria-hidden="true"]')
    expect(blocks).toHaveClass('invisible')
    await waitFor(() => {
      expect(blocks).not.toHaveClass('invisible')
    })
  })

  it.each([
    ['a laptop', asLaptop, ['my-week', 'next-up', 'your-day', 'tasks', 'waiting']],
    // Next up, the room of its buttons and Sync, then My week, as the tiles come: nothing jumps.
    ['a phone (390px)', asPhone, ['next-up', 'tools', 'my-week', 'tasks', 'waiting', 'your-day']],
  ])('loading on %s: the shapes come in the order of the tiles', (_, size, order) => {
    size()
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    )
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    renderWithProviders(<TodayPage />, { queryClient })
    const shapes = [...document.querySelectorAll('[data-slot="today-pending"]')]
    expect(shapes.map((one) => one.getAttribute('data-tile'))).toEqual(order)
  })

  it('no HubSpot link: the server’s sentence in Tasks, the rest still shows, and nothing to retry', async () => {
    const sentence = 'Today needs your account linked to HubSpot. Ask Sam Sample to link it.'
    openToday({
      answer: today({ tasks: [], tasks_state: 'no_owner', tasks_sentence: sentence }),
    })
    const tasks = await tile('Tasks')
    expect(tasks.getByText(sentence)).toBeInTheDocument()
    expect(tasks.queryByRole('button', { name: 'Try again' })).toBeNull()
    // No number: the tasks weren't read.
    expect(document.querySelector('[data-slot="tasks-count"]')).toBeNull()
    expect(screen.getByRole('region', { name: 'Waiting on you' })).toBeInTheDocument()
    // No time: no tasks were read.
    expect(screen.queryByText(/^Checked/)).toBeNull()
  })

  it('tasks can’t be read: the sentence, and Try again reads them again', async () => {
    const sentence = "We can't read your HubSpot tasks yet. Your meetings and calls still show."
    const { calls, user } = openToday({
      answer: (call) =>
        Response.json(
          call.search.includes('fresh=true')
            ? today()
            : today({ tasks: [], tasks_state: 'failed', tasks_sentence: sentence }),
        ),
    })
    const tasks = await tile('Tasks')
    expect(tasks.getByText(sentence)).toBeInTheDocument()
    await user.click(tasks.getByRole('button', { name: 'Try again' }))
    expect(
      await tasks.findByRole('article', { name: 'Call: Call Jo Sample about the quote' }),
    ).toBeInTheDocument()
    expect(calls.some((call) => call.path === TODAY && call.search === '?fresh=true')).toBe(true)
  })

  it('Today can’t load: says so, with Try again', async () => {
    openToday({ answer: () => refusal(500, 'internal') })
    expect(await screen.findByText("Today couldn't be loaded.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Try again/ })).toBeInTheDocument()
  })
})

describe('Done and Undo (PLAN-V22 choice 7)', () => {
  it('the tick circle ticks the task in HubSpot at once, and Undo opens it again', async () => {
    asLaptop()
    const { posts, user } = openToday(taskServer())
    const tasks = await tile('Tasks')
    const name = 'Call: Call Jo Sample about the quote'
    const leaving = tasks.getByRole('article', { name })
    await user.click(
      within(leaving).getByRole('button', { name: 'Done: Call Jo Sample about the quote' }),
    )
    // It leaves at once: out of the keys' and a screen reader's reach while it fades, then gone.
    await waitFor(() => {
      expect(leaving.closest('[inert]')).not.toBeNull()
    })
    await waitFor(
      () => {
        expect(tasks.queryByRole('article', { name })).toBeNull()
      },
      { timeout: 5000 },
    )
    expect(posts(`${TASKS}/t1/done`)).toHaveLength(1)
    expect(
      await screen.findByText('Ticked done in HubSpot: Call Jo Sample about the quote'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await tasks.findByRole('article', { name })).toBeInTheDocument()
    await waitFor(() => {
      expect(posts(`${TASKS}/t1/reopen`)).toHaveLength(1)
    })
    expect(await screen.findByText('The task is open again in HubSpot.')).toBeInTheDocument()
    // Back on its row, never at the top of the page with the message's button (PLAN-V41 T3-9).
    expect(tasks.getByRole('article', { name })).toHaveFocus()
  })

  it.each<[string, number, string, string]>([
    [
      'HubSpot writing is off',
      409,
      'hubspot_writing_off',
      'Changing HubSpot from Contour is off for now. Tick it in HubSpot.',
    ],
    [
      'the account isn’t linked',
      409,
      'no_hubspot_link',
      "Your account isn't linked to HubSpot yet. Ask the Platform admin to link it.",
    ],
    [
      'another rep’s task',
      403,
      'not_your_task',
      "That task isn't yours in HubSpot, so it wasn't changed.",
    ],
  ])(
    '%s: the task comes back, and a toast says why in a task’s words',
    async (_, status, code, words) => {
      asLaptop()
      const { user } = openToday({ more: { [`${TASKS}/t1/done`]: () => refusal(status, code) } })
      const tasks = await tile('Tasks')
      await user.click(tasks.getByRole('button', { name: 'Done: Call Jo Sample about the quote' }))
      expect(await screen.findByText('The task is still open')).toBeInTheDocument()
      expect(screen.getByText(words)).toBeInTheDocument()
      expect(
        tasks.getByRole('article', { name: 'Call: Call Jo Sample about the quote' }),
      ).toBeInTheDocument()
    },
  )

  it('a Viewer has no Done, and no tick circle', async () => {
    asLaptop()
    openToday({ signIn: signedIn('viewer') })
    await tile('Tasks')
    expect(screen.queryByRole('button', { name: /^Done/ })).toBeNull()
  })
})

describe('Sync (PLAN-V22 choice 7)', () => {
  it('reads the tasks again, and the line says when', async () => {
    const { calls, user } = openToday({
      answer: (call) =>
        Response.json(
          call.search.includes('fresh=true')
            ? today({ checked_at: '2026-11-19T09:30:00+11:00' })
            : today(),
        ),
    })
    expect(await screen.findByText('Checked 8:12 am')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Sync/ }))
    expect(await screen.findByText('Checked 9:30 am')).toBeInTheDocument()
    expect(calls.filter((call) => call.path === TODAY).map((call) => call.search)).toEqual([
      '',
      '?fresh=true',
    ])
  })
})

describe('on a phone (choice 26)', () => {
  it('the header keeps its words: Add task, Email the team, then the Checked line with Sync come under Next up (TBC)', async () => {
    asPhone()
    openToday({ answer: bentoDay() })
    await tile('Next up')
    // Nothing to press in the header, so Next up's main button shows above Speak on a small phone.
    expect(within(pageHeader()).queryAllByRole('button')).toEqual([])
    const tools = phoneTools() as HTMLElement
    expect(within(tools).getByRole('button', { name: 'Add task' })).toBeInTheDocument()
    expect(within(tools).getByRole('button', { name: 'Email the team' })).toBeInTheDocument()
    expect(within(tools).getByRole('button', { name: /^Sync/ })).toBeInTheDocument()
    expect(within(tools).getByText('Checked 8:12 am')).toBeInTheDocument()
    // Right under Next up, before My week and the small tiles. One of each: no second set in the
    // header.
    const order = [
      ...document.querySelectorAll('[data-slot="today-tile"], [data-slot="today-tools"]'),
    ]
    expect(order.slice(0, 4).map((one) => one.getAttribute('data-tile') ?? 'tools')).toEqual([
      'next-up',
      'tools',
      'my-week',
      'tasks',
    ])
    expect(screen.getAllByRole('button', { name: /^Sync/ })).toHaveLength(1)
    expect(screen.getAllByText(/^Checked/)).toHaveLength(1)
  })

  it('on a laptop, the buttons stay in the header, with the Checked line under it', async () => {
    asLaptop()
    openToday({ answer: bentoDay() })
    await tile('Next up')
    const header = within(pageHeader())
    expect(header.getByRole('link', { name: /See all tasks/ })).toBeInTheDocument()
    expect(header.getByRole('button', { name: 'Add task' })).toBeInTheDocument()
    expect(header.getByRole('button', { name: 'Email the team' })).toBeInTheDocument()
    expect(header.getByRole('button', { name: /^Sync/ })).toBeInTheDocument()
    expect(phoneTools()).toBeNull()
  })

  it('while Today can’t load, Add task and Email the team stay in the header: no tiles to come', async () => {
    asPhone()
    openToday({ answer: () => refusal(500, 'internal') })
    expect(await screen.findByText("Today couldn't be loaded.")).toBeInTheDocument()
    expect(within(pageHeader()).getByRole('button', { name: 'Add task' })).toBeInTheDocument()
    expect(within(pageHeader()).getByRole('button', { name: 'Email the team' })).toBeInTheDocument()
  })

  it('Next up’s title is two lines at most, a screen reader hears it all, and its buttons come before its context (TBC)', async () => {
    asPhone()
    openToday({ answer: bentoDay() })
    await tile('Next up')
    const title = document.querySelector('[data-slot="next-up-title"]')
    expect(title).toHaveClass('line-clamp-2')
    expect(title).toHaveTextContent('Call Jo Sample about the quote')
    const buttons = document.querySelector('[data-slot="next-up-buttons"]') as HTMLElement
    const context = document.querySelector('[data-slot="next-up-context"]') as HTMLElement
    expect(within(buttons).getByRole('button', { name: /^Log a call/ })).toBeInTheDocument()
    expect(buttons.compareDocumentPosition(context) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('on a laptop, Next up’s title is whole, and its context comes before its buttons', async () => {
    asLaptop()
    openToday({ answer: bentoDay() })
    await tile('Next up')
    expect(document.querySelector('[data-slot="next-up-title"]')).not.toHaveClass('line-clamp-2')
    const buttons = document.querySelector('[data-slot="next-up-buttons"]') as HTMLElement
    const context = document.querySelector('[data-slot="next-up-context"]') as HTMLElement
    expect(context.compareDocumentPosition(buttons) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('"Speak" is pinned at the bottom, Stone, and opens the voice bar', async () => {
    asPhone()
    const { user } = openToday()
    await tile('Next up')
    const speak = screen.getByRole('button', { name: 'Speak' })
    expect(speak).toHaveAttribute('data-variant', 'secondary')
    await user.click(speak)
    expect(isVoiceBarOpen()).toBe(true)
  })

  it('"Speak" is there from the first frame, while Today loads, so nothing jumps (PLAN-V33 T5-4)', async () => {
    asPhone()
    openToday()
    // Today isn't in yet, but the bar and its room are: the phone's Menu never shows first.
    expect(screen.queryByRole('region', { name: 'Next up' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Speak' })).toBeInTheDocument()
    expect(document.documentElement.style.getPropertyValue('--bottom-bar')).not.toBe('')
    await tile('Next up')
    expect(screen.getAllByRole('button', { name: 'Speak' })).toHaveLength(1)
  })

  it('"Speak" steps aside while the voice bar is open, and its room stays (PLAN-V23 T4-4)', async () => {
    asPhone()
    const { user } = openToday()
    await tile('Next up')
    const bar = document.querySelector('[data-slot=speak-bar]')
    const speak = screen.getByRole('button', { name: 'Speak' })
    await user.click(speak)
    expect(isVoiceBarOpen()).toBe(true)
    expect(bar).toHaveAttribute('hidden')
    expect(screen.queryByRole('button', { name: 'Speak' })).toBeNull()
    // The page keeps its end, so nothing moves.
    expect(document.querySelector('[data-slot=speak-room]')).toBeInTheDocument()
    act(() => {
      closeVoiceBar()
    })
    expect(bar).not.toHaveAttribute('hidden')
    // The same button, so the voice bar can give the focus back to it.
    expect(screen.getByRole('button', { name: 'Speak' })).toBe(speak)
  })
})

describe('"Add task" and "Email the team" (PLAN-V23 T4-3)', () => {
  /** The AI that reads commands is off: the command step says so. */
  const aiOff = (): Pick<Open, 'switches' | 'more'> => ({
    switches: { ...options(), ai_enabled: false },
    more: {
      [COMMAND]: () => refusal(409, 'assistant_off'),
      [TASK_PREVIEW]: write(),
      [SEARCH]: {
        companies: [
          {
            key: '201',
            name: 'Sample Logistics Pty Ltd',
            city: 'Perth',
            industry: 'Logistics',
            source: 'hubspot',
          },
        ],
        people: [],
      },
    },
  })

  it('"Add task" opens the card empty with the AI off, in its first box, and it works', async () => {
    const { user, calls } = openToday({ withVoice: true, ...aiOff() })
    await tile('Next up')
    await user.click(screen.getByRole('button', { name: 'Add task' }))
    const card = await screen.findByRole(
      'dialog',
      { name: 'Add a task for you.' },
      { timeout: 5000 },
    )
    // Its boxes come a frame after the card (PLAN-V23 T4-4).
    const company = await within(card).findByRole('textbox', { name: 'Find a company' })
    await waitFor(() => {
      expect(company).toHaveFocus()
    })
    await user.type(company, 'sample')
    await user.click(await within(card).findByRole('button', { name: /Sample Logistics Pty Ltd/ }))
    await user.type(within(card).getByRole('textbox', { name: 'What to do' }), 'Send the quote')
    await user.type(within(card).getByRole('textbox', { name: 'When' }), '27/11/2099')
    // The read-back follows the boxes.
    await waitFor(() => {
      expect(card).toHaveAccessibleName('Add a task for you: Send the quote, due Fri 27 Nov 2099.')
    })
    // The card asks the server to check the task: no AI is asked anything.
    await waitFor(() => {
      expect(calls.some((call) => call.path === TASK_PREVIEW)).toBe(true)
    })
    expect(calls.find((call) => call.path === TASK_PREVIEW)?.body).toMatchObject({
      company_key: '201',
      subject: 'Send the quote',
      due: '2099-11-27',
    })
    expect(calls.filter((call) => call.path === COMMAND)).toEqual([])
  })

  it('"Email the team" opens the card empty, in its To box', async () => {
    const { user, calls } = openToday({ withVoice: true, ...aiOff() })
    await tile('Next up')
    await user.click(screen.getByRole('button', { name: 'Email the team' }))
    const card = await screen.findByRole('dialog', { name: 'Email the team.' }, { timeout: 5000 })
    await waitFor(() => {
      expect(within(card).getByRole('textbox', { name: 'Add someone' })).toHaveFocus()
    })
    expect(within(card).getByRole('textbox', { name: 'Subject' })).toHaveValue('')
    expect(calls.filter((call) => call.path === COMMAND)).toEqual([])
  })

  it('a Viewer has neither', async () => {
    openToday({ signIn: signedIn('viewer') })
    await tile('Next up')
    expect(screen.queryByRole('button', { name: 'Add task' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Email the team' })).toBeNull()
  })
})
