/**
 * The Tasks page (PLAN-V33 T3-4) against a fake server, at 1440px and at 390px, for each "Done
 * when" line: the plan's words for the groups, the filters, the search and the empty lines; Done,
 * Open again and Move it to at once, with Undo in the toast; each main button's flow; and J, K,
 * Enter, D, L and V as on Today, with none of them while a box has the focus. Then Sync, every
 * state, a teammate's task and a Viewer. Made-up names only: Sample Logistics Pty Ltd, Vitera Pty
 * Ltd, Northwind Pty Ltd, Sam Sample and Jo Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import {
  UNSAFE_createMemoryHistory as createMemoryHistory,
  unstable_HistoryRouter as HistoryRouter,
  useLocation,
} from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type {
  AssistantTaskItem,
  AssistantTaskMoveIn,
  AssistantTasks,
  CallNoteOptions,
} from '@/api/types'
import type { Feature } from '@/auth/can'
import { melbourneDate } from '@/lib/format'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { VoiceKey } from '../voice/key'
import { onScreen, showOnScreen } from '../voice/on-screen'
import { closeVoiceBar, isVoiceBarOpen } from '../voice/store'
import {
  doneTask,
  item,
  ME,
  noPlan,
  panelOf,
  tasks,
  teammateTask,
  TEST_DAY,
  TEST_NOW,
} from './fixtures'
import TasksPage from './index'
import { dueAtOf, groupOn, placeTask } from './rows'
import { longDay } from './use-changes'

vi.mock('../voice/bar', async () => {
  const { useVoiceBarOpen } = await import('../voice/store')
  function StandInBar() {
    return useVoiceBarOpen() ? <p>The voice bar is open</p> : null
  }
  return { default: StandInBar }
})

const LIST = '/api/v1/companies/assistant/tasks'
const OPTIONS = '/api/v1/companies/call-notes/options'
/** Plan my day's own tests are in `plan-my-day.test.tsx`: here there is no plan to show. */
const DAY_PLAN = '/api/v1/companies/day-plan'
const LAZY = 5000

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

function signedIn(role: 'staff' | 'viewer' = 'staff'): SignIn {
  const features: Feature[] = ['companies.companies', 'companies.call_logs', 'companies.meetings']
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'sam@example.test',
      username: 'sam',
      name: ME.name,
      position: null,
      role,
      apps: ['companies'],
      features,
    },
    platformAdminName: 'Al Sample',
  }
}

function noContent(): Response {
  return new Response(null, { status: 204 })
}

function refusal(status: number, code: string): Response {
  return Response.json(
    { title: "That didn't work", status, detail: 'Try again.', code },
    { status },
  )
}

interface Views {
  mine?: AssistantTasks
  team?: AssistantTasks
  assigned?: AssistantTasks
}

/**
 * The fake server. Mine remembers a Done, an Open again and a move, as HubSpot would, so reading
 * the list again after one doesn't undo it on screen. `more` answers win over its own.
 */
function taskServer(views: Views = {}, more: Record<string, unknown> = {}) {
  const mine = views.mine ?? tasks()
  let open = [...mine.tasks]
  let done = [...mine.done]
  const known = [
    ...mine.tasks,
    ...mine.done,
    ...(views.team?.tasks ?? []),
    ...(views.assigned?.tasks ?? []),
  ]
  const now = (id: string): AssistantTaskItem | undefined =>
    [...open, ...done, ...known].find((task) => task.id === id)
  const answers: Record<string, unknown> = {
    [OPTIONS]: options(),
    [DAY_PLAN]: noPlan(),
    [LIST]: (call: Call) => {
      const view = new URLSearchParams(call.search).get('view') ?? 'mine'
      if (view === 'team') return Response.json(views.team ?? tasks({ view, tasks: [], done: [] }))
      if (view === 'assigned') {
        return Response.json(views.assigned ?? tasks({ view, tasks: [], done: [] }))
      }
      return Response.json({ ...mine, tasks: open, done })
    },
  }
  for (const task of known) {
    const id = task.id
    answers[`${LIST}/${id}`] = () => Response.json(panelOf(now(id) ?? task))
    answers[`${LIST}/${id}/done`] = () => {
      const found = open.find((one) => one.id === id)
      if (found) {
        open = open.filter((one) => one.id !== id)
        done = [
          { ...found, group: 'done', done_at: TEST_NOW.toISOString(), status: 'COMPLETED' },
          ...done,
        ]
      }
      return noContent()
    }
    answers[`${LIST}/${id}/reopen`] = () => {
      const found = done.find((one) => one.id === id)
      if (found) {
        done = done.filter((one) => one.id !== id)
        open = placeTask(open, {
          ...found,
          group: groupOn(found.due, TEST_DAY),
          done_at: null,
          status: 'WAITING',
        })
      }
      return noContent()
    }
    answers[`${LIST}/${id}/move`] = (call: Call) => {
      const body = call.body as AssistantTaskMoveIn
      const before = now(id) ?? task
      const dueAt = body.due_at ?? dueAtOf(body.day ?? TEST_DAY)
      const due = melbourneDate(dueAt)
      const moved = { ...before, due, due_at: dueAt, group: groupOn(due, TEST_DAY) }
      open = placeTask(open, moved)
      return Response.json({
        task: moved,
        old_due_at: before.due_at,
        changed: true,
        sentence: `Moved to ${longDay(due, TEST_DAY)}.`,
        write_id: 'w1',
      })
    }
  }
  return { ...answers, ...more }
}

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

interface Open {
  server?: Record<string, unknown>
  signIn?: SignIn
  route?: string
  /** With the V key, as the app frame has it (the bar is a stand-in). */
  withVoice?: boolean
}

function openTasks({
  server = taskServer(),
  signIn = signedIn(),
  route = '/assistant/tasks',
  withVoice = false,
}: Open = {}) {
  const calls = mockApi(server)
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <TasksPage />
      {withVoice ? <VoiceKey /> : null}
      <Where />
    </>,
    { queryClient, route },
  )
  const posts = (path: string): Call[] =>
    calls.filter((call) => call.method === 'POST' && call.path === path)
  const reads = (): string[] =>
    calls.filter((call) => call.method === 'GET' && call.path === LIST).map((call) => call.search)
  return { calls, posts, reads, ...view }
}

/** The page has its tasks. */
async function loaded() {
  return screen.findByRole('heading', { level: 2, name: /^Overdue/ }, { timeout: LAZY })
}

/** The row on screen with this name: never one that is leaving (inert while it fades). */
function row(name: string): HTMLElement {
  const found = screen.getAllByRole('article', { name }).filter((one) => !one.closest('[inert]'))
  const [only] = found
  if (!only || found.length > 1) throw new Error(`${String(found.length)} rows named ${name}`)
  return only
}

/** The rows on screen, by name, in order: never one that is leaving. */
function rowNames(): string[] {
  return screen
    .queryAllByRole('article')
    .filter((article) => !article.closest('[inert]'))
    .map((article) => {
      const id = article.getAttribute('aria-labelledby') ?? ''
      return document.getElementById(id)?.textContent?.trim() ?? ''
    })
}

/** The open groups' titles, in order. */
function groupTitles(): string[] {
  return screen
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.firstChild?.textContent ?? '')
}

/** Opens a task's panel from its row's words (named "Call: Call about the quote"), and gives it. */
async function openPanel(user: ReturnType<typeof openTasks>['user'], rowName: string) {
  await user.click(screen.getByRole('button', { name: rowName }))
  const subject = rowName.slice(rowName.indexOf(': ') + 2)
  return within(
    await screen.findByRole('dialog', { name: new RegExp(`${subject}$`) }, { timeout: LAZY }),
  )
}

function where(): string {
  return screen.getByTestId('where').textContent ?? ''
}

beforeEach(async () => {
  // A test that ends with a phone's sheet open takes its history step away as it is cleared.
  await new Promise((done) => setTimeout(done, 30))
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file.
  toast.dismiss()
  showOnScreen(null)
  act(() => {
    closeVoiceBar()
  })
})

const WIDTHS = [
  ['1440px', asLaptop],
  ['390px', asPhone],
] as const

describe.each(WIDTHS)('the Tasks page at %s', (_, setWidth) => {
  beforeEach(() => {
    setWidth()
  })

  describe('the words (PLAN-V33 "Words on screen")', () => {
    it('shows the filters and the search, then the five groups in order, and Done lately folded', async () => {
      openTasks()
      await loaded()
      const whose = screen.getByRole('radiogroup', { name: 'Whose tasks' })
      expect(
        within(whose)
          .getAllByRole('radio')
          .map((radio) => radio.textContent),
      ).toEqual(['Mine', 'My team', 'Assigned by me'])
      expect(within(whose).getByRole('radio', { name: 'Mine' })).toBeChecked()
      const types = screen.getByRole('group', { name: 'Task type' })
      expect(
        within(types)
          .getAllByRole('button')
          .map((chip) => chip.textContent),
      ).toEqual(['Calls', 'Emails', 'To-dos'])
      expect(screen.getByRole('searchbox', { name: 'Search tasks or companies' })).toHaveAttribute(
        'placeholder',
        'Search tasks or companies',
      )
      expect(groupTitles()).toEqual([
        'Overdue',
        'Today',
        'This week',
        'Later',
        'No date',
        'Done lately (1)',
      ])
      expect(screen.getByRole('heading', { level: 2, name: 'Overdue, 1 task' })).toBeInTheDocument()
      expect(rowNames()).toEqual([
        'Call: Call about the quote',
        'Email: Email the floor plan',
        'To-do: Book the site visit',
        'Email: Send the lease summary',
        'To-do: Check the parking count',
      ])
      // Overdue is the only colour, and always with its words.
      const overdue = within(row('Call: Call about the quote')).getByText('Overdue, due Tue 17 Nov')
      expect(overdue).toHaveClass('text-review-ink')
      expect(within(row('Email: Email the floor plan')).getByText('Due today')).not.toHaveClass(
        'text-review-ink',
      )
      expect(within(row('To-do: Book the site visit')).getByText('Due Sat 21 Nov')).toBeVisible()
      expect(within(row('To-do: Check the parking count')).getByText('No due date')).toBeVisible()
      // Done lately is folded until opened (TBC), each task with Open again.
      const doneLately = screen.getByRole('button', { name: 'Done lately (1)' })
      expect(doneLately).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('article', { name: 'Email: Send the welcome pack' })).toBeNull()
    })

    it('filters by type and by the words typed, on the page, and keeps both in the address', async () => {
      const { user, reads } = openTasks()
      await loaded()
      await user.click(screen.getByRole('button', { name: 'Calls' }))
      expect(screen.getByRole('button', { name: 'Calls' })).toHaveAttribute('aria-pressed', 'true')
      expect(rowNames()).toEqual(['Call: Call about the quote'])
      expect(where()).toBe('/assistant/tasks?type=call')

      await user.click(screen.getByRole('button', { name: 'Calls' }))
      await user.type(screen.getByRole('searchbox', { name: 'Search tasks or companies' }), 'north')
      expect(rowNames()).toEqual(['To-do: Book the site visit', 'Email: Send the lease summary'])
      // The address follows once typing stops.
      await waitFor(() => {
        expect(where()).toBe('/assistant/tasks?q=north')
      })
      // Typing never waits on HubSpot: the list was read once.
      expect(reads()).toEqual(['?view=mine'])
    })

    it('says "No tasks match." while a filter hides every task, and "Show all tasks" clears it', async () => {
      const { user } = openTasks()
      await loaded()
      const search = screen.getByRole('searchbox', { name: 'Search tasks or companies' })
      await user.type(search, 'nothing like this')
      expect(screen.getByRole('heading', { level: 2, name: 'No tasks match.' })).toBeVisible()
      expect(screen.getByText('Clear the filters to see every task here.')).toBeVisible()
      expect(rowNames()).toEqual([])
      await user.click(screen.getByRole('button', { name: 'Show all tasks' }))
      expect(search).toHaveValue('')
      expect(rowNames()).toHaveLength(5)
      expect(where()).toBe('/assistant/tasks')
    })

    it('says "No open tasks." when there are none, and the cap’s line at the cap', async () => {
      openTasks({ server: taskServer({ mine: tasks({ tasks: [], done: [] }) }) })
      expect(
        await screen.findByRole('heading', { level: 2, name: 'No open tasks.' }, { timeout: LAZY }),
      ).toBeVisible()
      expect(screen.queryByText('Showing the first 500 tasks.')).toBeNull()
    })

    it('says "Showing the first 500 tasks." when HubSpot has more', async () => {
      openTasks({ server: taskServer({ mine: tasks({ more: 12 }) }) })
      await loaded()
      expect(screen.getByText('Showing the first 500 tasks.')).toBeVisible()
    })

    it('Assigned by me says what it can’t show, and whose each task is', async () => {
      const { user, reads } = openTasks({
        server: taskServer({
          assigned: tasks({ view: 'assigned', tasks: [teammateTask()], done: [] }),
        }),
      })
      await loaded()
      await user.click(screen.getByRole('radio', { name: 'Assigned by me' }))
      expect(
        await screen.findByText(
          "Tasks you gave through Contour. Tasks made in HubSpot itself don't show here.",
        ),
      ).toBeVisible()
      const given = await screen.findByRole('article', { name: 'Call: Call about the lease' })
      expect(within(given).getByText('For Jo Sample')).toBeVisible()
      // A teammate's task: read-only, so no Done on its row.
      expect(within(given).queryByRole('button', { name: /^Done/ })).toBeNull()
      expect(where()).toBe('/assistant/tasks?view=assigned')
      expect(reads()).toEqual(['?view=mine', '?view=assigned'])
    })
  })

  describe('Done, Open again and Move it to: at once, with Undo in the toast', () => {
    it('Done on a row: it leaves at once, and Undo opens it again in HubSpot', async () => {
      const { posts, user } = openTasks()
      await loaded()
      const leaving = row('Call: Call about the quote')
      await user.click(within(leaving).getByRole('button', { name: 'Done: Call about the quote' }))
      // At once: out of the keys' and a screen reader's reach while it fades, and in Done lately.
      await waitFor(() => {
        expect(leaving.closest('[inert]')).not.toBeNull()
      })
      expect(screen.getByRole('button', { name: 'Done lately (2)' })).toBeInTheDocument()
      expect(
        await screen.findByText('Ticked done in HubSpot: Call about the quote'),
      ).toBeInTheDocument()
      await waitFor(() => {
        expect(posts(`${LIST}/t1/done`)).toHaveLength(1)
      })

      await user.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(() => {
        expect(rowNames()).toContain('Call: Call about the quote')
      })
      await waitFor(() => {
        expect(posts(`${LIST}/t1/reopen`)).toHaveLength(1)
      })
      expect(await screen.findByText('The task is open again in HubSpot.')).toBeInTheDocument()
      // Back on the row, never at the top of the page with the message's button (T3-9).
      expect(row('Call: Call about the quote')).toHaveFocus()
    })

    it('Open again in Done lately: back in its group at once, and Undo ticks it done again', async () => {
      const { posts, user } = openTasks()
      await loaded()
      await user.click(screen.getByRole('button', { name: 'Done lately (1)' }))
      const finished = await screen.findByRole('article', { name: 'Email: Send the welcome pack' })
      expect(within(finished).getByText('Done Wed 18 Nov')).toBeVisible()
      await user.click(
        within(finished).getByRole('button', { name: 'Open again: Send the welcome pack' }),
      )
      // Due yesterday, so it is overdue again, at once.
      await waitFor(() => {
        expect(rowNames().slice(0, 2)).toEqual([
          'Call: Call about the quote',
          'Email: Send the welcome pack',
        ])
      })
      expect(
        within(row('Email: Send the welcome pack')).getByText('Overdue, due Wed 18 Nov'),
      ).toBeVisible()
      expect(await screen.findByText('The task is open again in HubSpot.')).toBeInTheDocument()
      await waitFor(() => {
        expect(posts(`${LIST}/t9/reopen`)).toHaveLength(1)
      })

      await user.click(screen.getByRole('button', { name: 'Undo' }))
      // Back in Done lately at once, and out of its group.
      await waitFor(() => {
        expect(row('Email: Send the welcome pack')).toHaveAttribute('data-row', 'done:t9')
      })
      await waitFor(() => {
        expect(posts(`${LIST}/t9/done`)).toHaveLength(1)
      })
      expect(
        await screen.findByText('Ticked done in HubSpot: Send the welcome pack'),
      ).toBeInTheDocument()
      expect(row('Email: Send the welcome pack')).toHaveFocus()
    })

    it('Move it to Tomorrow: it moves at once, and Undo sends its old due time back', async () => {
      const { posts, user } = openTasks()
      await loaded()
      const panel = await openPanel(user, 'Call: Call about the quote')
      expect(panel.getByRole('group', { name: 'Move it to' })).toBeVisible()
      await user.click(panel.getByRole('button', { name: 'Tomorrow: Call about the quote' }))
      expect(await screen.findByText('Moved to Friday 20 Nov.')).toBeInTheDocument()
      // At once: in This week, due tomorrow, and the panel is shut.
      await waitFor(() => {
        expect(groupTitles().slice(0, 2)).toEqual(['Today', 'This week'])
      })
      expect(within(row('Call: Call about the quote')).getByText('Due Fri 20 Nov')).toBeVisible()
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      await waitFor(() => {
        expect(posts(`${LIST}/t1/move`).map((call) => call.body)).toEqual([{ day: '2026-11-20' }])
      })

      await user.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(() => {
        expect(posts(`${LIST}/t1/move`).map((call) => call.body)).toEqual([
          { day: '2026-11-20' },
          { due_at: '2026-11-17T09:00:00+11:00' },
        ])
      })
      expect(await screen.findByText('Moved back to Tuesday 17 Nov.')).toBeInTheDocument()
      expect(groupTitles()[0]).toBe('Overdue')
      expect(
        within(row('Call: Call about the quote')).getByText('Overdue, due Tue 17 Nov'),
      ).toBeVisible()
      // Moved from its panel, which has shut: back on the row the panel was opened from.
      expect(row('Call: Call about the quote')).toHaveFocus()
    })

    it('Next Monday, and Pick a day from the calendar', async () => {
      const { posts, user } = openTasks()
      await loaded()
      let panel = await openPanel(user, 'Email: Email the floor plan')
      await user.click(panel.getByRole('button', { name: 'Next Monday: Email the floor plan' }))
      expect(await screen.findByText('Moved to Monday 23 Nov.')).toBeInTheDocument()
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })

      panel = await openPanel(user, 'To-do: Book the site visit')
      const pick = panel.getByRole('button', { name: 'Pick a day: Book the site visit' })
      await user.click(pick)
      expect(pick).toHaveAttribute('aria-expanded', 'true')
      // Its code loads the first time it is asked for.
      const calendar = await panel.findByRole('grid', undefined, { timeout: LAZY })
      expect(calendar.closest('[aria-label="Pick a day to move the task to"]')).not.toBeNull()
      // Today is Melbourne's, and a day before it can't be picked.
      expect(document.querySelector('[data-today]')).toHaveAttribute('data-day', '2026-11-19')
      expect(document.querySelector('[data-day="2026-11-18"] button')).toBeDisabled()
      const day = document.querySelector<HTMLButtonElement>('[data-day="2026-11-27"] button')
      if (!day) throw new Error('No 27 Nov in the calendar')
      await user.click(day)
      expect(await screen.findByText('Moved to Friday 27 Nov.')).toBeInTheDocument()
      await waitFor(() => {
        expect(posts(`${LIST}/t3/move`).map((call) => call.body)).toEqual([{ day: '2026-11-27' }])
      })
      expect(posts(`${LIST}/t2/move`).map((call) => call.body)).toEqual([{ day: '2026-11-23' }])
    })

    it('a move HubSpot refuses: the task goes back, and the toast says why', async () => {
      const { user } = openTasks({
        server: taskServer({}, { [`${LIST}/t1/move`]: () => refusal(409, 'hubspot_writing_off') }),
      })
      await loaded()
      const panel = await openPanel(user, 'Call: Call about the quote')
      await user.click(panel.getByRole('button', { name: 'Tomorrow: Call about the quote' }))
      expect(await screen.findByText("The task wasn't moved")).toBeInTheDocument()
      expect(
        screen.getByText(
          'Changing HubSpot from Contour is off for now. Change its due date in HubSpot.',
        ),
      ).toBeInTheDocument()
      await waitFor(() => {
        expect(groupTitles()[0]).toBe('Overdue')
      })
      expect(rowNames()[0]).toBe('Call: Call about the quote')
    })
  })

  describe('each main button opens its flow', () => {
    it('Log a call opens Call logs’ panel for the task’s company, as L does on Today', async () => {
      const { user } = openTasks()
      await loaded()
      const panel = await openPanel(user, 'Call: Call about the quote')
      // It comes once the call notes switches are in.
      await user.click(
        await panel.findByRole('button', { name: 'Log a call: Call about the quote' }),
      )
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /Call about the quote$/ })).toBeNull()
      })
      const logCall = await screen.findByRole('dialog', {}, { timeout: LAZY })
      expect(within(logCall).getAllByText(/Sample Logistics Pty Ltd/).length).toBeGreaterThan(0)
    })

    it('Write the email opens the task in HubSpot, in a new tab (TBC at the look)', async () => {
      const { user } = openTasks()
      await loaded()
      const panel = await openPanel(user, 'Email: Email the floor plan')
      const write = panel.getByRole('link', {
        name: 'Write the email: Email the floor plan (opens in a new tab)',
      })
      expect(write).toHaveAttribute('href', 'https://app.hubspot.com/tasks/1/view/t2')
      expect(write).toHaveAttribute('target', '_blank')
      expect(write).toHaveAttribute('rel', expect.stringContaining('noopener'))
    })

    it('Open the company opens its page', async () => {
      const { user } = openTasks()
      await loaded()
      const panel = await openPanel(user, 'To-do: Book the site visit')
      const company = panel.getByRole('link', { name: 'Open the company: Book the site visit' })
      expect(company).toHaveAttribute('href', '/companies/301')
      await user.click(company)
      await waitFor(() => {
        expect(where()).toBe('/companies/301')
      })
    })

    it('the panel shows the task’s note and facts, read for this task', async () => {
      const { calls, user } = openTasks()
      await loaded()
      const panel = await openPanel(user, 'Call: Call about the quote')
      expect(await panel.findByText('Ask about the second floor.')).toBeVisible()
      expect(panel.getByText('Stage 2 fitout')).toBeVisible()
      expect(calls.some((call) => call.method === 'GET' && call.path === `${LIST}/t1`)).toBe(true)
    })
  })

  describe('the keys, as on Today (choice 20)', () => {
    it('J and K move through the rows, and Enter opens the task’s panel', async () => {
      const { user } = openTasks()
      await loaded()
      await user.keyboard('j')
      const first = row('Call: Call about the quote')
      expect(first).toHaveAttribute('aria-current', 'true')
      expect(first).toHaveFocus()
      await user.keyboard('j')
      expect(row('Email: Email the floor plan')).toHaveAttribute('aria-current', 'true')
      await user.keyboard('k')
      expect(first).toHaveAttribute('aria-current', 'true')
      await user.keyboard('{Enter}')
      expect(
        await screen.findByRole('dialog', { name: /Call about the quote$/ }, { timeout: LAZY }),
      ).toBeInTheDocument()
    })

    it('D ticks the active task done, and the focus moves on to the next row', async () => {
      const { posts, user } = openTasks()
      await loaded()
      await user.keyboard('j')
      await user.keyboard('d')
      await waitFor(() => {
        expect(posts(`${LIST}/t1/done`)).toHaveLength(1)
      })
      await waitFor(() => {
        expect(row('Email: Email the floor plan')).toHaveAttribute('aria-current', 'true')
      })
      expect(row('Email: Email the floor plan')).toHaveFocus()
    })

    it('a held D ticks one task done: its repeats tick nothing more (the T3-5 check)', async () => {
      const { calls, posts, user } = openTasks()
      await loaded()
      const sent = () =>
        calls
          .filter((call) => call.method === 'POST' && call.path.endsWith('/done'))
          .map((call) => call.path)
      await user.keyboard('j')
      // One press and four repeats, as a browser sends them. Each Done moves the focus on.
      await user.keyboard('{d>5}')
      await waitFor(() => {
        expect(posts(`${LIST}/t1/done`)).toHaveLength(1)
      })
      expect(row('Email: Email the floor plan')).toHaveFocus()
      // Nothing more goes after a pause.
      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(sent()).toEqual([`${LIST}/t1/done`])
    })

    it('L logs a call with the row’s company', async () => {
      const { user } = openTasks()
      await loaded()
      await user.keyboard('j')
      await user.keyboard('j')
      // The call notes switches are in before L does anything.
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Done: Email the floor plan' })).toBeVisible()
      })
      await user.keyboard('l')
      const logCall = await screen.findByRole('dialog', {}, { timeout: LAZY })
      expect(within(logCall).getAllByText(/Vitera Pty Ltd/).length).toBeGreaterThan(0)
    })

    it('V on a row that names no company uses the row’s company', async () => {
      const { user } = openTasks({ withVoice: true })
      await loaded()
      await user.keyboard('j')
      expect(onScreen()).toEqual({
        onPage: { company_key: '201' },
        names: ['Sample Logistics Pty Ltd'],
      })
      await user.keyboard('v')
      expect(await screen.findByText('The voice bar is open')).toBeInTheDocument()
    })

    it('none of them runs while a box has the focus: the search box types the letter', async () => {
      const { posts, user } = openTasks({ withVoice: true })
      await loaded()
      const search = screen.getByRole('searchbox', { name: 'Search tasks or companies' })
      await user.click(search)
      for (const key of ['j', 'k', 'Enter', 'd', 'l', 'v']) {
        fireEvent.keyDown(search, { key })
      }
      expect(screen.queryAllByRole('article').filter((one) => one.ariaCurrent)).toEqual([])
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(isVoiceBarOpen()).toBe(false)
      expect(posts(`${LIST}/t1/done`)).toEqual([])
      // And a V typed there is a "v".
      await user.keyboard('v')
      expect(search).toHaveValue('v')
      expect(isVoiceBarOpen()).toBe(false)
    })
  })

  describe('a teammate’s task (choice 17)', () => {
    it('is read-only: its panel says only its owner can change it', async () => {
      const { user } = openTasks({
        route: '/assistant/tasks?view=team',
        server: taskServer({
          team: tasks({ view: 'team', team_state: 'ready', tasks: [teammateTask()], done: [] }),
        }),
      })
      const theirs = await screen.findByRole(
        'article',
        { name: 'Call: Call about the lease' },
        { timeout: LAZY },
      )
      expect(within(theirs).getByText('For Jo Sample')).toBeVisible()
      expect(within(theirs).queryByRole('button', { name: /^Done/ })).toBeNull()
      const panel = await openPanel(user, 'Call: Call about the lease')
      expect(await panel.findByText('Only Jo Sample can change this task.')).toBeVisible()
      expect(panel.queryByRole('button', { name: /^Done/ })).toBeNull()
      expect(panel.queryByRole('group', { name: 'Move it to' })).toBeNull()
      expect(panel.queryByRole('button', { name: /^Log a call/ })).toBeNull()
      // Its company is still a way in.
      expect(panel.getByRole('link', { name: /^Open the company/ })).toHaveAttribute(
        'href',
        '/companies/301',
      )
    })
  })
})

describe('the search box keeps every letter (the T3-5 check)', () => {
  /** The page hears each change of address this late, as on a slow laptop. */
  const LATE = 60
  /** The address follows the box this long after the last key, as Meetings' does. */
  const SETTLE = 250

  /** A history whose router hears each change `LATE` ms after it was made. */
  function lateHistory(entries: string[]) {
    const history = createMemoryHistory({ initialEntries: entries, v5Compat: true })
    const late = Object.create(history) as typeof history
    late.listen = (listener) =>
      history.listen((update) => {
        setTimeout(() => {
          listener(update)
        }, LATE)
      })
    return late
  }

  function openLate() {
    const history = lateHistory(['/assistant/tasks'])
    mockApi(taskServer())
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), signedIn())
    const view = renderWithProviders(
      <HistoryRouter history={history}>
        <TasksPage />
        <Where />
      </HistoryRouter>,
      { queryClient, withRouter: false },
    )
    const search = () => screen.getByRole('searchbox', { name: 'Search tasks or companies' })
    return { history, search, ...view }
  }

  async function wait(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }

  /** Typing stops: the page writes the address, and its router hears it `LATE` ms on. */
  async function settleAndLand() {
    // Two steps: React runs the write as `act` ends, so its late landing starts after the first.
    await wait(SETTLE)
    await wait(LATE)
  }

  beforeEach(() => {
    asLaptop()
    // The clock moves only when a test moves it, so each key's time is exact. Not setInterval:
    // jsdom's animation frames run on it, and a frame asked for on the fake clock is lost when the
    // real one comes back, so Motion would never get another one in this file.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.stubGlobal('jest', { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) })
  })

  it('types "northwind" a key every 30ms, though the address lands 60ms late', async () => {
    const { search, user } = openLate()
    await loaded()
    await user.click(search())
    for (const letter of 'northwind') {
      await user.keyboard(letter)
      await wait(30)
    }
    expect(search()).toHaveValue('northwind')
    // The list follows the box at once.
    expect(rowNames()).toEqual(['To-do: Book the site visit', 'Email: Send the lease summary'])
    // The address waits for the typing to stop, then follows, and the box keeps every letter.
    expect(where()).toBe('/assistant/tasks')
    await settleAndLand()
    expect(where()).toBe('/assistant/tasks?q=northwind')
    expect(search()).toHaveValue('northwind')
  })

  it('leaving the box writes the address at once, so a page opened next comes back to it', async () => {
    const { search, user } = openLate()
    await loaded()
    await user.type(search(), 'north')
    await user.tab()
    // Well before typing would have settled.
    await wait(LATE)
    expect(where()).toBe('/assistant/tasks?q=north')
    expect(search()).toHaveValue('north')
  })

  it('Back puts the old search back in the box, and a link to the page starts afresh', async () => {
    const { history, search, user } = openLate()
    await loaded()
    await user.type(search(), 'north')
    await settleAndLand()
    expect(where()).toBe('/assistant/tasks?q=north')

    // A link to the page, as the menu's Tasks row is: no search.
    act(() => {
      history.push('/assistant/tasks')
    })
    await wait(LATE)
    expect(where()).toBe('/assistant/tasks')
    expect(search()).toHaveValue('')
    expect(rowNames()).toHaveLength(5)

    // Back: the old search, in the box and in the list.
    act(() => {
      history.go(-1)
    })
    await wait(LATE)
    expect(where()).toBe('/assistant/tasks?q=north')
    expect(search()).toHaveValue('north')
    expect(rowNames()).toEqual(['To-do: Book the site visit', 'Email: Send the lease summary'])
    // Nothing is written again.
    await settleAndLand()
    expect(where()).toBe('/assistant/tasks?q=north')
    expect(search()).toHaveValue('north')
  })
})

describe('the focus after a change to the last open task (the T3-5 check)', () => {
  /** Mine with one open task, and Done lately with one. */
  const lastOne = (done = [doneTask()]) => taskServer({ mine: tasks({ tasks: [item()], done }) })

  /** The focus is there, and stays: nothing takes it away once the page is still. */
  async function focusStays(where: () => HTMLElement) {
    await waitFor(() => {
      expect(where()).toHaveFocus()
    })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(where()).toHaveFocus()
  }

  const doneLately = () => screen.getByRole('button', { name: 'Done lately (2)' })

  it.each(WIDTHS)(
    'at %s, D on it: the focus goes to Done lately, not the page’s body',
    async (_, setWidth) => {
      setWidth()
      const { posts, user } = openTasks({ server: lastOne() })
      await loaded()
      await user.keyboard('j')
      expect(row('Call: Call about the quote')).toHaveFocus()
      await user.keyboard('d')
      await focusStays(doneLately)
      expect(posts(`${LIST}/t1/done`)).toHaveLength(1)
    },
  )

  it('Done in its panel, on a laptop: the focus goes to Done lately', async () => {
    asLaptop()
    const { user } = openTasks({ server: lastOne() })
    await loaded()
    const panel = await openPanel(user, 'Call: Call about the quote')
    await user.click(panel.getByRole('button', { name: 'Done: Call about the quote' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await focusStays(doneLately)
  })

  it('Done in its sheet, on a phone: the focus goes to Done lately', async () => {
    asPhone()
    const { user } = openTasks({ server: lastOne() })
    await loaded()
    const sheet = await openPanel(user, 'Call: Call about the quote')
    await user.click(sheet.getByRole('button', { name: 'Done: Call about the quote' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await focusStays(doneLately)
  })

  it('moved to another day: the focus stays with the task, in its new group', async () => {
    asLaptop()
    const { user } = openTasks({ server: lastOne([]) })
    await loaded()
    const panel = await openPanel(user, 'Call: Call about the quote')
    await user.click(panel.getByRole('button', { name: 'Tomorrow: Call about the quote' }))
    await waitFor(() => {
      expect(groupTitles()).toEqual(['This week'])
    })
    await focusStays(() => row('Call: Call about the quote'))
  })

  it('with no Done lately (My team): the focus goes to "No open tasks."', async () => {
    asLaptop()
    // My team lists my own tasks too, as I am in my teams.
    let open = [item()]
    const { user } = openTasks({
      route: '/assistant/tasks?view=team',
      server: taskServer(
        {},
        {
          [LIST]: () =>
            Response.json(tasks({ view: 'team', team_state: 'ready', tasks: open, done: [] })),
          [`${LIST}/t1/done`]: () => {
            open = []
            return noContent()
          },
        },
      ),
    })
    await loaded()
    await user.keyboard('j')
    await user.keyboard('d')
    const line = await screen.findByRole('heading', { name: 'No open tasks.' })
    const search = screen.getByRole('searchbox', { name: 'Search tasks or companies' })
    // On the empty line: not the page's body, nor anything as big as the page.
    await waitFor(() => {
      expect(document.activeElement).toContainElement(line)
    })
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).not.toContainElement(search)
  })
})

describe('J and K in the task’s panel (the T3-5 check)', () => {
  /** The active row's name, even under a phone's sheet (which hides the page from a reader). */
  function activeRow(): string {
    const active = screen
      .queryAllByRole('article', { hidden: true })
      .find((one) => one.getAttribute('aria-current') === 'true' && !one.closest('[inert]'))
    const id = active?.getAttribute('aria-labelledby') ?? ''
    return document.getElementById(id)?.textContent?.trim() ?? ''
  }

  it('on a laptop, they move on the list beside it, and the focus goes to the row', async () => {
    asLaptop()
    const { user } = openTasks()
    await loaded()
    const panel = await openPanel(user, 'Call: Call about the quote')
    expect(panel.getByRole('heading', { name: /Call about the quote$/ })).toBeVisible()
    await user.keyboard('j')
    expect(activeRow()).toBe('Email: Email the floor plan')
    expect(row('Email: Email the floor plan')).toHaveFocus()
    // The panel stays on its task: Enter on the row shows that one.
    expect(screen.getByRole('dialog', { name: /Call about the quote$/ })).toBeInTheDocument()
    await user.keyboard('k')
    expect(activeRow()).toBe('Call: Call about the quote')
    expect(row('Call: Call about the quote')).toHaveFocus()
  })

  it('on a phone, the sheet holds the screen: they do nothing there', async () => {
    asPhone()
    const { user } = openTasks()
    await loaded()
    await openPanel(user, 'Call: Call about the quote')
    const sheet = screen.getByRole('dialog', { name: /Call about the quote$/ })
    const focused = document.activeElement
    expect(sheet).toContainElement(focused instanceof HTMLElement ? focused : null)
    await user.keyboard('j')
    expect(activeRow()).toBe('Call: Call about the quote')
    expect(document.activeElement).toBe(focused)
  })
})

describe('Sync (choice 7, as Today)', () => {
  it('reads the view from HubSpot again, and the line says when', async () => {
    asLaptop()
    const { reads, user } = openTasks({
      server: taskServer(
        {},
        {
          [LIST]: (call: Call) =>
            Response.json(
              call.search.includes('fresh=true')
                ? tasks({ checked_at: '2026-11-19T09:30:00+11:00' })
                : tasks(),
            ),
        },
      ),
    })
    expect(await screen.findByText('Checked 8:12 am', undefined, { timeout: LAZY })).toBeVisible()
    await user.click(screen.getByRole('button', { name: /^Sync/ }))
    expect(await screen.findByText('Checked 9:30 am')).toBeVisible()
    expect(reads()).toEqual(['?view=mine', '?view=mine&fresh=true'])
  })
})

describe('every state', () => {
  beforeEach(() => {
    asLaptop()
  })

  it('the tasks can’t load: says so in plain words, with Try again', async () => {
    openTasks({
      server: {
        [LIST]: () => Response.json({ title: 'Server error', status: 500 }, { status: 500 }),
      },
    })
    expect(
      await screen.findByText("Your tasks couldn't be loaded.", undefined, { timeout: LAZY }),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: /Try again/ })).toBeVisible()
  })

  it('HubSpot didn’t answer: the server’s sentence, and Try again reads it fresh', async () => {
    const sentence = "HubSpot didn't answer, so your tasks can't show. Try again in a minute."
    const { reads, user } = openTasks({
      server: taskServer({ mine: tasks({ state: 'failed', sentence, tasks: [], done: [] }) }),
    })
    expect(await screen.findByText(sentence, undefined, { timeout: LAZY })).toBeVisible()
    expect(screen.queryByText('No open tasks.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(reads()).toEqual(['?view=mine', '?view=mine&fresh=true'])
    })
  })

  it('no HubSpot user: no tasks of their own, and Assigned by me is one click away', async () => {
    const { user } = openTasks({
      server: taskServer({ mine: tasks({ state: 'none', tasks: [], done: [] }) }),
    })
    expect(
      await screen.findByRole(
        'heading',
        { level: 2, name: 'No tasks of your own to show.' },
        { timeout: LAZY },
      ),
    ).toBeVisible()
    // Nothing to read again from HubSpot.
    expect(screen.queryByRole('button', { name: /^Sync/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Assigned by me' }))
    await waitFor(() => {
      expect(where()).toBe('/assistant/tasks?view=assigned')
    })
  })

  it('sign-in off: no "whose tasks", as there is no "me"', async () => {
    openTasks({ signIn: { state: 'off' } })
    await loaded()
    expect(screen.queryByRole('radiogroup', { name: 'Whose tasks' })).toBeNull()
  })

  it('a Viewer reads the tasks, with no Done, Open again or Move it to', async () => {
    const { user } = openTasks({
      signIn: signedIn('viewer'),
      server: taskServer({
        mine: tasks({
          tasks: [item({ can_change: false })],
          done: [doneTask({ can_change: false })],
        }),
      }),
    })
    await loaded()
    expect(screen.queryByRole('button', { name: /^Done:/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Done lately (1)' }))
    expect(screen.queryByRole('button', { name: /^Open again/ })).toBeNull()
    const panel = await openPanel(user, 'Call: Call about the quote')
    expect(panel.queryByRole('group', { name: 'Move it to' })).toBeNull()
    expect(panel.queryByText(/can change this task/)).toBeNull()
  })

  it('a person with neither the Call logs nor the Meetings tick can’t open it', async () => {
    const noTicks: SignIn = {
      state: 'signed_in',
      user: {
        ...(signedIn() as Extract<SignIn, { state: 'signed_in' }>).user,
        features: ['companies.companies'],
      },
    }
    const { reads } = openTasks({ signIn: noTicks })
    expect(
      await screen.findByText(/^You don't have access to Tasks\./, undefined, { timeout: LAZY }),
    ).toBeVisible()
    expect(reads()).toEqual([])
  })
})
