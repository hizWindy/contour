/**
 * Next up's buttons (PLAN-V33 T4-4, choice 22) against a fake server, at a laptop's width (1440px)
 * and a phone's (390px): the one main button by kind (Log a call, Open the task, Draft the
 * pre-read, Open the pre-read, Open the deal, Confirm), then Done (a task) or Not now (a meeting or
 * a deal step), each with Undo, Enter on Next up, and the lines of "Then:". Made-up names only:
 * Sample Logistics Pty Ltd, Vitera Pty Ltd, Northwind Pty Ltd, Northwind, Jo Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions, Today } from '@/api/types'
import { PICKS, picksPage } from '@/apps/research/test-accounts'
import { signedInAs } from '@/apps/research/test-reports'
import type { Feature } from '@/auth/can'
import { mockApi, type Answer, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { closeCard } from '../card/store'
import { showOnScreen } from '../voice/on-screen'
import { closeVoiceBar } from '../voice/store'
import { bentoDay, meeting, since, task, TEST_NOW, today } from './fixtures'
import TodayPage from './index'

const TODAY = '/api/v1/companies/assistant/today'
const TASKS = '/api/v1/companies/assistant/tasks'
const OPTIONS = '/api/v1/companies/call-notes/options'
const FORMS = '/api/v1/companies/meetings/forms'
const ALL: Feature[] = [
  'companies.companies',
  'companies.call_logs',
  'companies.meetings',
  'companies.research',
]
const FORM_ID = '0f3c9a2e-1111-2222-3333-444444444444'

const WIDTHS = [
  ['1440px', asLaptop],
  ['390px', asPhone],
] as const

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

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

/** The server's tasks, which remember a Done and a reopen as HubSpot would. */
function taskServer(day: Today): { answer: Answer; more: Record<string, Answer> } {
  const done = new Set<string>()
  const change =
    (id: string, isDone: boolean): Answer =>
    () => {
      if (isDone) done.add(id)
      else done.delete(id)
      return new Response(null, { status: 204 })
    }
  return {
    answer: () => Response.json({ ...day, tasks: day.tasks.filter((one) => !done.has(one.id)) }),
    more: {
      [`${TASKS}/t1/done`]: change('t1', true),
      [`${TASKS}/t1/reopen`]: change('t1', false),
    },
  }
}

function openToday({
  answer = bentoDay(),
  more = {},
  signIn = { state: 'off' },
}: { answer?: Today | Answer; more?: Record<string, unknown>; signIn?: SignIn } = {}) {
  const calls = mockApi({ [TODAY]: answer, [OPTIONS]: options(), ...more })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <TodayPage />
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
  const posts = (path: string): Call[] =>
    calls.filter((call) => call.method === 'POST' && call.path === path)
  return { calls, posts, ...view }
}

/** Next up's tile, once Today is in. */
async function nextUp() {
  return within(await screen.findByRole('region', { name: 'Next up' }))
}

/** Next up's item: the one most urgent thing. */
function item(): HTMLElement {
  return within(screen.getByRole('region', { name: 'Next up' })).getByRole('article')
}

/** Next up's main button: Navy, the page's one. */
function main(): HTMLElement {
  const found = item().querySelector<HTMLElement>('[data-next-up-main]')
  if (!found) throw new Error('Next up has no main button')
  return found
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  toast.dismiss()
  showOnScreen(null)
  act(() => {
    closeVoiceBar()
    closeCard()
  })
  // Not now is kept in this browser for the day.
  window.localStorage.clear()
})

describe('the main button, by kind (choice 22)', () => {
  it.each(WIDTHS)(
    'an overdue task: Log a call with its company, then Done, at %s',
    async (_, setWidth) => {
      setWidth()
      const { user } = openToday()
      const next = await nextUp()
      const log = await next.findByRole('button', {
        name: 'Log a call: Call Jo Sample about the quote',
      })
      expect(log).toHaveAttribute('data-variant', 'default')
      expect(log).toHaveAttribute('aria-keyshortcuts', 'L')
      expect(
        within(item()).getByRole('button', { name: 'Done: Call Jo Sample about the quote' }),
      ).toHaveAttribute('data-variant', 'outline')
      expect(within(item()).queryByRole('button', { name: /^Not now/ })).toBeNull()
      await user.click(log)
      const panel = await screen.findByRole('dialog', {}, { timeout: 5000 })
      expect(within(panel).getAllByText(/Sample Logistics Pty Ltd/).length).toBeGreaterThan(0)
    },
  )

  it('a task with no company: Open the task, which opens its panel', async () => {
    asLaptop()
    const { user } = openToday({
      answer: today({ parts: ['tasks'], tasks: [today().tasks[1]] }),
    })
    await nextUp()
    expect(main()).toHaveAccessibleName('Open the task: Email the floor plan')
    await user.click(main())
    expect(await screen.findByRole('dialog', { name: /Email the floor plan/ })).toBeInTheDocument()
  })

  it.each(WIDTHS)(
    'a meeting within 2 hours with no pre-read: Draft the pre-read, which starts it, at %s',
    async (_, setWidth) => {
      setWidth()
      const { posts, user } = openToday({
        answer: today({ parts: ['meetings'] }),
        more: { [FORMS]: () => Response.json({ id: 'f9', meeting: { meeting_id: 'm1' } }) },
      })
      await nextUp()
      expect(item()).toHaveTextContent('Meeting at 10:00 am')
      expect(main()).toHaveAccessibleName('Draft the pre-read: Vitera Pty Ltd')
      expect(within(item()).getByRole('button', { name: /^Not now/ })).toHaveAttribute(
        'data-variant',
        'ghost',
      )
      expect(within(item()).queryByRole('button', { name: /^Done/ })).toBeNull()
      await user.click(main())
      await waitFor(() => {
        expect(screen.getByTestId('where')).toHaveTextContent('/assistant/meetings/f9')
      })
      expect(posts(FORMS)[0]?.body).toEqual({ meeting_id: 'm1', where: 'unknown' })
    },
  )

  it('a meeting going on now with its pre-read: Open the pre-read', async () => {
    asLaptop()
    openToday({
      answer: today({
        parts: ['meetings'],
        meetings: [
          meeting({
            starts_at: '2026-11-19T08:30:00+11:00',
            ends_at: '2026-11-19T09:30:00+11:00',
            form: { id: FORM_ID, status: 'draft', sent_at: null, sent_count: 0, sent_names: [] },
          }),
        ],
      }),
    })
    await nextUp()
    expect(item()).toHaveTextContent('Meeting now')
    expect(main()).toHaveAccessibleName('Open the pre-read: Vitera Pty Ltd')
    expect(main()).toHaveAttribute('href', `/assistant/meetings/${FORM_ID}`)
  })

  it.each(WIDTHS)(
    'an Off track deal step: Open the deal, then Not now, at %s',
    async (_, setWidth) => {
      setWidth()
      openToday({ answer: bentoDay({ tasks: [], meetings: [] }) })
      await nextUp()
      expect(item()).toHaveTextContent('Off track')
      expect(item()).toHaveTextContent('Not contacted for 3 months: the CFO')
      expect(main()).toHaveAccessibleName('Open the deal: Call the CFO: not contacted for 3 months')
      expect(main()).toHaveAttribute('href', '/deals/501')
      expect(within(item()).getByRole('button', { name: /^Not now/ })).toBeInTheDocument()
      expect(within(item()).queryByRole('button', { name: /^Done/ })).toBeNull()
    },
  )

  it('the calls to confirm: Confirm, on Call logs, with no Done or Not now', async () => {
    asLaptop()
    openToday({ answer: today({ parts: ['calls'] }) })
    await nextUp()
    expect(main()).toHaveAccessibleName('Confirm: 3 calls to confirm')
    expect(main()).toHaveAttribute('href', '/assistant/call-logs')
    expect(within(item()).queryAllByRole('button')).toEqual([])
  })

  it('a pre-read sent to me: Open the pre-read', async () => {
    asLaptop()
    openToday({ answer: today({ parts: ['pre_reads'], pre_reads: bentoDay().pre_reads }) })
    await nextUp()
    expect(item()).toHaveTextContent('Pre-read for you · Sent by Sam Sample')
    expect(main()).toHaveAccessibleName('Open the pre-read: Northwind Pty Ltd')
    expect(main()).toHaveAttribute(
      'href',
      '/assistant/meetings/0f3c9a2e-1111-2222-3333-555555555555',
    )
  })

  it.each(WIDTHS)(
    'the first company worth a call, on a clear day: Log a call, under "Nothing needs you today.", at %s',
    async (_, setWidth) => {
      setWidth()
      const { user } = openToday({
        answer: today({
          tasks: [],
          meetings: [],
          calls: { to_confirm: 0, needs_look: 0 },
          deals: [],
        }),
        more: { [PICKS]: picksPage() },
        signIn: signedInAs('staff', ALL),
      })
      const next = await nextUp()
      await next.findByRole('article')
      expect(next.getByText('Nothing needs you today.')).toBeInTheDocument()
      expect(item()).toHaveTextContent('Worth a call this month')
      await waitFor(() => {
        expect(main()).toHaveAccessibleName('Log a call: Northwind')
      })
      await user.click(main())
      const panel = await screen.findByRole('dialog', {}, { timeout: 5000 })
      expect(within(panel).getAllByText(/Northwind/).length).toBeGreaterThan(0)
    },
  )

  it('a Viewer: the task opens, as a Viewer logs no calls, and there is no Done', async () => {
    asLaptop()
    openToday({ signIn: signedInAs('viewer', ['companies.call_logs', 'companies.meetings']) })
    await nextUp()
    expect(main()).toHaveAccessibleName('Open the task: Call Jo Sample about the quote')
    expect(within(item()).queryByRole('button', { name: /^Done/ })).toBeNull()
  })
})

describe('Done and Not now, each with Undo (choice 22)', () => {
  it.each(WIDTHS)(
    'Done ticks the task in HubSpot, Next up moves on, and Undo brings it back, at %s',
    async (_, setWidth) => {
      setWidth()
      const { posts, user } = openToday(taskServer(bentoDay()))
      await nextUp()
      await user.click(
        within(item()).getByRole('button', { name: 'Done: Call Jo Sample about the quote' }),
      )
      await waitFor(() => {
        expect(posts(`${TASKS}/t1/done`)).toHaveLength(1)
      })
      await waitFor(() => {
        expect(item()).toHaveAccessibleName(/^Vitera Pty Ltd/)
      })
      expect(
        await screen.findByText('Ticked done in HubSpot: Call Jo Sample about the quote'),
      ).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(() => {
        expect(posts(`${TASKS}/t1/reopen`)).toHaveLength(1)
      })
      await waitFor(() => {
        expect(item()).toHaveAccessibleName(/^Call: Call Jo Sample about the quote/)
      })
      // Where Done was pressed, never at the top of the page with the message's button.
      await waitFor(() => {
        expect(item()).toHaveFocus()
      })
    },
  )

  it.each(WIDTHS)(
    'Not now puts the step at the end of today’s list, and Undo puts it back, at %s',
    async (_, setWidth) => {
      setWidth()
      const { user } = openToday({ answer: bentoDay({ tasks: [], meetings: [] }) })
      await nextUp()
      expect(item()).toHaveAccessibleName(/^Call the CFO/)
      await user.click(within(item()).getByRole('button', { name: /^Not now/ }))
      // The calls to confirm are next; the step waits at the end of the list, for today.
      await waitFor(() => {
        expect(item()).toHaveAccessibleName('3 calls to confirm')
      })
      expect(
        await screen.findByText(
          "Moved to the end of today's list: Call the CFO: not contacted for 3 months",
        ),
      ).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(() => {
        expect(item()).toHaveAccessibleName(/^Call the CFO/)
      })
    },
  )

  it('Not now on a meeting keeps the focus on Next up, on its next item', async () => {
    asLaptop()
    const { user } = openToday({ answer: bentoDay({ tasks: [] }) })
    await nextUp()
    expect(item()).toHaveAccessibleName(/^Vitera Pty Ltd/)
    await user.click(within(item()).getByRole('button', { name: /^Not now/ }))
    // The Off track step is next.
    await waitFor(() => {
      expect(item()).toHaveAccessibleName(/^Call the CFO/)
    })
    expect(document.activeElement).toBe(item())
    expect(item()).toHaveAttribute('aria-current', 'true')
  })
})

describe('the focus when Next up’s last item leaves', () => {
  /** Only the overdue task is next. A meeting at 3 pm can be in Your day, not yet in Next up. */
  function lastOne(meetings: Today['meetings']): Today {
    return today({
      tasks: [task()],
      meetings,
      calls: { to_confirm: 0, needs_look: 0 },
      deals: [],
      deal_steps: [],
    })
  }
  const LATER = meeting({
    id: 'm9',
    starts_at: '2026-11-19T15:00:00+11:00',
    ends_at: '2026-11-19T16:00:00+11:00',
  })
  type Press = (user: ReturnType<typeof openToday>['user']) => Promise<void>
  const PRESSES: [string, Press][] = [
    [
      'D',
      async (user) => {
        await user.keyboard('j')
        await user.keyboard('d')
      },
    ],
    [
      'the Done button',
      async (user) => {
        await user.click(within(item()).getByRole('button', { name: /^Done/ }))
      },
    ],
  ]

  it.each(PRESSES)('moves on to the next row after %s, never to the page', async (_, press) => {
    asLaptop()
    const { posts, user } = openToday(taskServer(lastOne([LATER])))
    await nextUp()
    await press(user)
    await waitFor(() => {
      expect(posts(`${TASKS}/t1/done`)).toHaveLength(1)
    })
    // Not the task's own row in the Tasks tile, which leaves too: the meeting in Your day.
    await waitFor(() => {
      expect(document.activeElement).toHaveAttribute('data-row', 'meeting:m9')
    })
    expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument()
    expect(document.activeElement).toHaveAttribute('data-row', 'meeting:m9')
  })

  it.each(PRESSES)('with no row left after %s, goes to Next up’s quiet line', async (_, press) => {
    asLaptop()
    const { posts, user } = openToday(taskServer(lastOne([])))
    await nextUp()
    await press(user)
    await waitFor(() => {
      expect(posts(`${TASKS}/t1/done`)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(document.activeElement).toHaveTextContent('Nothing needs you today.')
    })
    expect(document.activeElement).not.toBe(document.body)
  })
})

describe('Enter on Next up (choice 6)', () => {
  it('does its main button: an Off track step opens its deal', async () => {
    asLaptop()
    const { user } = openToday({ answer: bentoDay({ tasks: [], meetings: [] }) })
    await nextUp()
    await user.keyboard('j')
    expect(document.activeElement).toBe(item())
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent('/deals/501')
  })
})

describe('"Then:" (choice 22)', () => {
  it('names the next two: a meeting with no pre-read shows its row in Your day, a step opens its deal', async () => {
    asLaptop()
    const { user } = openToday()
    const next = await nextUp()
    const then = next.getAllByRole('listitem')
    expect(then).toHaveLength(2)
    expect(within(then[1]).getByRole('link', { name: /Call the CFO/ })).toHaveAttribute(
      'href',
      '/deals/501',
    )
    await user.click(within(then[0]).getByRole('button', { name: /Vitera Pty Ltd/ }))
    expect(document.activeElement).toHaveAttribute('data-row', 'meeting:m1')
    expect(document.activeElement).toHaveAttribute('aria-current', 'true')
  })

  it('is left out with nothing after Next up', async () => {
    asLaptop()
    openToday({ answer: today({ parts: ['calls'] }) })
    await nextUp()
    expect(document.querySelector('[data-slot="next-up-then"]')).toBeNull()
  })
})

/**
 * Today is in, while the tiles may still wait: its header says Since yesterday. (A phone's Sync
 * comes with the tiles, under Next up.)
 */
async function todayIsIn(): Promise<void> {
  await waitFor(() => {
    expect(document.querySelector('[data-slot="since-yesterday"]')).not.toBeNull()
  })
}

/** An answer held back until the test lets it go: a read still on its way. */
function heldBack(body: () => unknown): { answer: Answer; release: () => void } {
  let release = (): void => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  // The fake server awaits what an answer gives back, so a promise answers late.
  const answer = (() => gate.then(() => Response.json(body()))) as unknown as Answer
  return { answer, release }
}

describe('Next up never changes under the pointer (DESIGN.md: nothing jumps while it loads)', () => {
  it.each(WIDTHS)(
    'waits for the call notes’ switches: its first main button is Log a call, at %s',
    async (_, setWidth) => {
      setWidth()
      const slow = heldBack(options)
      openToday({ more: { [OPTIONS]: slow.answer } })
      // Today is in: its header says Since yesterday. The tiles still wait, so "Open the task"
      // never flashes.
      await todayIsIn()
      expect(screen.queryByRole('region', { name: 'Next up' })).toBeNull()
      expect(screen.getByText('Loading your day.')).toBeInTheDocument()
      act(() => {
        slow.release()
      })
      await nextUp()
      expect(main()).toHaveTextContent(/^Log a call/)
    },
  )

  it('waits for my picks: on a clear day, the company worth a call comes with the first draw', async () => {
    asPhone()
    const slow = heldBack(() => picksPage())
    openToday({
      answer: today({
        tasks: [],
        meetings: [],
        calls: { to_confirm: 0, needs_look: 0 },
        deals: [],
        since_yesterday: since(),
      }),
      more: { [PICKS]: slow.answer },
    })
    await todayIsIn()
    expect(screen.queryByRole('region', { name: 'Next up' })).toBeNull()
    act(() => {
      slow.release()
    })
    const next = await nextUp()
    expect(next.getByText('Nothing needs you today.')).toBeInTheDocument()
    expect(item()).toHaveAttribute('data-kind', 'company')
  })

  it('a read that fails holds nothing up: with no switches, the task opens', async () => {
    asLaptop()
    const { calls } = openToday({
      more: {
        [OPTIONS]: () => Response.json({ title: 'Broken', status: 500 }, { status: 500 }),
      },
    })
    await nextUp()
    expect(main()).toHaveTextContent(/^Open the task/)
    // The tiles stay: their own try at the failed read doesn't hide them, again and again.
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
    expect(screen.getByRole('region', { name: 'Next up' })).toBeInTheDocument()
    expect(calls.filter((call) => call.path === OPTIONS).length).toBeLessThanOrEqual(3)
  })
})
