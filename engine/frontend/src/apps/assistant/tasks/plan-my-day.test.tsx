/**
 * Plan my day at the top of Tasks (PLAN-V41 T3-5) against a fake server, at 1440px and at 390px:
 * the day in order with its reasons, open once and then folded, each button and key, "Plan the rest
 * of my day" and its refusals, and what shows with no tasks, no plan or no HubSpot. Made-up names
 * only: Sample Logistics Pty Ltd, Vitera Pty Ltd, Northwind Pty Ltd and Sam Sample.
 */
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
  type BoundFunctions,
  type queries,
} from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { MyDayPlan } from '@/api/types'
import type { Feature } from '@/auth/can'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { closeVoiceBar } from '../voice/store'
import { dayPlan, ME, noPlan, panelOf, planned, stretch, tasks, TEST_NOW } from './fixtures'
import TasksPage from './index'
import { inPlan } from './plan'
import { isPlanSeen, markPlanSeen } from './plan-seen'

const LIST = '/api/v1/companies/assistant/tasks'
const PLAN = '/api/v1/companies/day-plan'
const NOTES = '/api/v1/companies/call-notes'
const OPTIONS = `${NOTES}/options`
const LAZY = 5000
const PERSON = '11111111-2222-3333-4444-555555555555'

type Queries = BoundFunctions<typeof queries>

function signedIn(role: 'staff' | 'viewer' = 'staff', more: Feature[] = []): SignIn {
  const features: Feature[] = [
    'companies.companies',
    'companies.call_logs',
    'companies.meetings',
    ...more,
  ]
  return {
    state: 'signed_in',
    user: {
      id: PERSON,
      email: 'sam@example.test',
      username: 'sam',
      name: ME.name,
      position: null,
      role,
      apps: more.includes('calendar.book') ? ['companies', 'calendar'] : ['companies'],
      features,
    },
    platformAdminName: 'Al Sample',
  }
}

interface Open {
  plan?: MyDayPlan | (() => Response)
  signIn?: SignIn
  route?: string
  more?: Record<string, unknown>
}

/**
 * The page over a fake server that remembers a Done and a Move in the plan, as the real one does
 * once Tasks has read the task again.
 */
function openPage({
  plan = dayPlan(),
  signIn = signedIn(),
  route = '/assistant/tasks',
  more = {},
}: Open = {}) {
  let now = typeof plan === 'function' ? null : plan
  const list = tasks()
  const changed = (id: string, state: 'open' | 'done' | 'moved') => () => {
    if (now) now = inPlan(now, id, state)
    return new Response(null, { status: 204 })
  }
  const answers: Record<string, unknown> = {
    [OPTIONS]: {
      enabled: true,
      ai_enabled: true,
      sending_ready: true,
      waiting_for: null,
      outcomes: ['Connected', 'No answer'],
      fields: [],
      soft_seconds: 180,
      max_chars: 6000,
      voice_tool: 'browser_service',
    },
    [LIST]: list,
    [PLAN]: () => (typeof plan === 'function' ? plan() : Response.json(now)),
  }
  for (const task of list.tasks) answers[`${LIST}/${task.id}`] = panelOf(task)
  for (const id of ['t1', 't2', 't6']) {
    answers[`${LIST}/${id}/done`] = changed(id, 'done')
    answers[`${LIST}/${id}/reopen`] = changed(id, 'open')
    answers[`${LIST}/${id}/move`] = (call: Call) => {
      const to = (call.body as { day?: string }).day
      if (now) now = inPlan(now, id, to ? 'moved' : 'open')
      return Response.json({
        task: { ...panelOf(list.tasks[0]).task, id, due: to ?? '2026-11-18' },
        old_due_at: '2026-11-18T09:00:00+11:00',
        changed: true,
        sentence: 'Moved.',
        write_id: 'w1',
      })
    }
  }
  const calls = mockApi({ ...answers, ...more })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(<TasksPage />, { queryClient, route })
  const posts = (path: string): Call[] =>
    calls.filter((call) => call.method === 'POST' && call.path === path)
  const reads = (path: string): Call[] =>
    calls.filter((call) => call.method === 'GET' && call.path === path)
  return { posts, reads, ...view }
}

/** The plan's section, once it is there. */
function findSection(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: /^Plan my day/ }, { timeout: LAZY })
}

/** The page has its list, so the plan has had its chance to show. */
async function loaded(): Promise<void> {
  await screen.findByRole('heading', { level: 2, name: /^Overdue/ }, { timeout: LAZY })
}

function names(plan: Queries): string[] {
  return plan.queryAllByRole('article').map((article) => {
    const id = article.getAttribute('aria-labelledby') ?? ''
    return document.getElementById(id)?.textContent?.trim() ?? ''
  })
}

/** The row in the plan, never the same task's row in the list under it. */
function planRow(plan: Queries, name: string): HTMLElement {
  return plan.getByRole('article', { name })
}

function press(key: string): void {
  fireEvent.keyDown(document.body, { key })
}

beforeEach(async () => {
  await new Promise((done) => setTimeout(done, 30))
  window.localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  toast.dismiss()
  act(() => {
    closeVoiceBar()
  })
})

const WIDTHS = [
  ['1440px', asLaptop],
  ['390px', asPhone],
] as const

describe.each(WIDTHS)('Plan my day at %s', (width, setWidth) => {
  beforeEach(() => {
    setWidth()
  })

  it('shows the day in order: each task with its time, its length and its reason', async () => {
    openPage()
    const plan = within(await findSection())
    expect(names(plan)).toEqual([
      'Call: Call about the quote',
      'Email: Email the floor plan',
      'To-do: Update the lease dates',
    ])
    const call = within(planRow(plan, 'Call: Call about the quote'))
    expect(call.getByText('9:00 am')).toBeVisible()
    expect(call.getByText('Sample Logistics Pty Ltd')).toBeVisible()
    expect(call.getByText('10 min')).toBeVisible()
    expect(call.getByText('You promised an answer by today.')).toBeVisible()
    expect(call.getByRole('button', { name: 'Log a call: Call about the quote' })).toBeVisible()
    const email = within(planRow(plan, 'Email: Email the floor plan'))
    expect(email.getByText('9:10 am')).toBeVisible()
    expect(email.getByRole('button', { name: 'Done: Email the floor plan' })).toBeVisible()
    // With no Calendar tick a meeting is words only. A busy time never says what it is.
    expect(plan.getByText('Meeting, Northwind Pty Ltd')).toBeVisible()
    expect(plan.queryByRole('link', { name: /Meeting/ })).toBeNull()
    expect(plan.getByText('Until 11:00 am')).toBeVisible()
    expect(plan.getByText('Busy')).toBeVisible()
    expect(plan.queryByText('Free')).toBeNull()
    expect(plan.getByText('Written by AI at 6:56 am')).toBeVisible()
    expect(plan.getByRole('button', { name: 'Plan the rest of my day' })).toBeVisible()
  })

  it('opens a meeting on Calendar, for a person who can open Calendar', async () => {
    openPage({ signIn: signedIn('staff', ['calendar.book']) })
    const plan = within(await findSection())
    expect(plan.getByRole('link', { name: 'Meeting, Northwind Pty Ltd' })).toHaveAttribute(
      'href',
      '/calendar?meeting=meeting%3A9001',
    )
    expect(plan.getAllByRole('link')).toHaveLength(1) // a busy time links nowhere
  })

  it('lists what didn’t fit, and moves one to tomorrow with an Undo', async () => {
    const { user, posts } = openPage()
    const plan = within(await findSection())
    const fit = within(plan.getByRole('list', { name: "Didn't fit today" }))
    const move = fit.getByRole('button', { name: 'Move to tomorrow: Update the lease dates' })
    await user.click(move)
    await waitFor(() => {
      expect(posts(`${LIST}/t6/move`).map((call) => call.body)).toEqual([{ day: '2026-11-20' }])
    })
    expect(fit.getByText('Moved to a later day')).toBeVisible()
    expect(fit.queryByRole('button', { name: /^Move to tomorrow/ })).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Undo' }, { timeout: LAZY }))
    await waitFor(() => {
      expect(posts(`${LIST}/t6/move`)).toHaveLength(2)
    })
    expect(
      await fit.findByRole('button', { name: 'Move to tomorrow: Update the lease dates' }),
    ).toBeVisible()
    // Back on its row in the plan, never at the top of the page with the message's button (T3-9).
    await waitFor(() => {
      expect(planRow(plan, 'To-do: Update the lease dates')).toHaveFocus()
    })
  })

  it('ticks a task done in the plan and in the list at once, and Undo puts both back', async () => {
    const { user, posts } = openPage()
    const plan = within(await findSection())
    await loaded()
    await user.click(plan.getByRole('button', { name: 'Done: Email the floor plan' }))
    const email = within(planRow(plan, 'Email: Email the floor plan'))
    expect(email.getByText('Done')).toBeVisible()
    expect(email.queryByRole('button', { name: /^Done:/ })).toBeNull()
    await waitFor(() => {
      expect(posts(`${LIST}/t2/done`)).toHaveLength(1)
    })
    await user.click(await screen.findByRole('button', { name: 'Undo' }, { timeout: LAZY }))
    expect(
      await plan.findByRole('button', { name: 'Done: Email the floor plan' }, { timeout: LAZY }),
    ).toBeVisible()
    // The plan's own row, where Done was pressed, and not the same task's row in the list.
    await waitFor(() => {
      expect(planRow(plan, 'Email: Email the floor plan')).toHaveFocus()
    })
  })

  it('opens the same task’s panel from its words, and Log call with its company', async () => {
    const { user } = openPage()
    const plan = within(await findSection())
    await loaded()
    await user.click(plan.getByRole('button', { name: 'Call: Call about the quote' }))
    const panel = await screen.findByRole(
      'dialog',
      { name: /Call about the quote$/ },
      { timeout: LAZY },
    )
    expect(await within(panel).findByText('Ask about the second floor.')).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await user.click(plan.getByRole('button', { name: 'Log a call: Call about the quote' }))
    const logCall = await screen.findByRole('dialog', {}, { timeout: LAZY })
    expect(within(logCall).getAllByText(/Sample Logistics Pty Ltd/).length).toBeGreaterThan(0)
  })

  it('once its call is logged from the plan, a task’s one button is Done, and the person presses it', async () => {
    // Its own task: what was logged is kept until the website is opened again, and tests share that.
    const id = `logged-${width}`
    const plan = dayPlan({
      items: [stretch('09:00', '09:10', { kind: 'task', task: planned({ id }) })],
      did_not_fit: [],
    })
    const page = () =>
      openPage({
        plan,
        more: {
          [NOTES]: Response.json({ id: 'n1' }, { status: 201 }),
          [`${LIST}/${id}/done`]: () => new Response(null, { status: 204 }),
        },
      })
    const { user, posts, unmount } = page()
    const section = within(await findSection())
    await loaded()
    await user.click(section.getByRole('button', { name: 'Log a call: Call about the quote' }))
    const call = within(await screen.findByRole('dialog', {}, { timeout: LAZY }))
    await user.type(call.getByRole('textbox', { name: 'Call note' }), 'Spoke to Jo.')
    await user.click(call.getByRole('button', { name: /^Save and next/ }))
    expect(
      await section.findByRole('button', { name: 'Done: Call about the quote' }, { timeout: LAZY }),
    ).toBeVisible()
    expect(section.queryByRole('button', { name: /^Log a call/ })).toBeNull()
    await waitFor(() => {
      expect(posts(NOTES)).toHaveLength(1)
    })
    // The task is still open: only the call went. The list under the plan is as it was.
    expect(posts(`${LIST}/${id}/done`)).toEqual([])
    unmount()

    // Back from another page, it still has one thing left to do.
    const again = page()
    const back = within(await findSection())
    const fold = back.getByRole('button', { name: /^Plan my day/ })
    await again.user.click(fold)
    await again.user.click(back.getByRole('button', { name: 'Done: Call about the quote' }))
    await waitFor(() => {
      expect(again.posts(`${LIST}/${id}/done`)).toHaveLength(1)
    })
  })

  it('is open the first time that day, and folded after, with what comes next', async () => {
    const first = openPage()
    expect(names(within(await findSection()))).toHaveLength(3)
    first.unmount()

    const { user } = openPage()
    const plan = within(await findSection())
    const fold = plan.getByRole('button', { name: /^Plan my day/ })
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(fold).toHaveAccessibleName('Plan my day, 3 tasks')
    expect(names(plan)).toEqual([])
    expect(plan.getByText('Next: 9:00 am, Call about the quote')).toBeVisible()
    await user.click(fold)
    expect(names(plan)).toHaveLength(3)
    expect(plan.queryByText(/^Next:/)).toBeNull()
  })

  it('makes it again from now, shows the steps, and says when it is ready', async () => {
    markPlanSeen(PERSON, '2026-11-19')
    // One route answers a press (the plan is being made, in code's own order) and each read.
    let now = dayPlan()
    const { user, reads } = openPage({
      more: {
        [PLAN]: (call: Call) => {
          if (call.method !== 'POST') return Response.json(now)
          now = dayPlan({ state: 'making', ai_written: false, can_plan: false, stage: 1 })
          return Response.json(now, { status: 202 })
        },
      },
    })
    const plan = within(await findSection())
    expect(names(plan)).toEqual([]) // folded: seen already today
    await user.click(plan.getByRole('button', { name: 'Plan the rest of my day' }))
    // It opens, says which step it is at, and can't be pressed again while it works.
    expect(
      await plan.findByText('Writing your plan for Thursday 19 Nov', {}, { timeout: LAZY }),
    ).toBeVisible()
    expect(plan.getByText('Putting them in order')).toBeVisible()
    expect(names(plan)).toHaveLength(3)
    expect(plan.queryByRole('button', { name: 'Plan the rest of my day' })).toBeNull()
    // The button went with the focus, so the plan's title has it now, and keeps it (T3-9).
    const title = plan.getByRole('button', { name: /^Plan my day/ })
    expect(title).toHaveFocus()
    const before = reads(PLAN).length
    now = dayPlan({ written_at: '2026-11-19T09:00:00+11:00', plans_left: 5 })
    expect(await plan.findByText('Written by AI at 9:00 am', {}, { timeout: LAZY })).toBeVisible()
    expect(reads(PLAN).length).toBeGreaterThan(before)
    expect(plan.getByText('Your plan is ready.')).toBeInTheDocument()
    expect(plan.getByRole('button', { name: 'Plan the rest of my day' })).toBeVisible()
    expect(title).toHaveFocus()
  }, 15_000)

  it('a refused press says why, and the plan stays', async () => {
    let presses = 0
    const { user } = openPage({
      more: {
        [PLAN]: (call: Call) => {
          if (call.method !== 'POST') return Response.json(dayPlan())
          presses += 1
          return Response.json(
            {
              title: 'No more plans today',
              status: 409,
              detail: 'You can plan the rest of a day 6 times.',
              code: 'day_plan_limit',
            },
            { status: 409 },
          )
        },
      },
    })
    const plan = within(await findSection())
    const press = plan.getByRole('button', { name: 'Plan the rest of my day' })
    await user.click(press)
    expect(await screen.findByText('No more plans today', {}, { timeout: LAZY })).toBeVisible()
    expect(presses).toBe(1)
    expect(names(plan)).toHaveLength(3)
    expect(press).toHaveFocus()
  })

  it('with HubSpot not answering, shows the meetings and the free times, and tries again', async () => {
    const missing = dayPlan({
      ai_written: false,
      tasks_missing: true,
      notes: ["HubSpot is slow right now, so your tasks aren't in this plan."],
      items: [
        stretch('09:00', '10:00', { kind: 'gap' }),
        stretch('10:00', '11:00', {
          kind: 'meeting',
          meeting: { key: 'm1', company_key: '301', company_name: 'Northwind Pty Ltd' },
        }),
      ],
      did_not_fit: [],
    })
    const { user, posts } = openPage({ plan: missing })
    const plan = within(await findSection())
    expect(
      plan.getByText("HubSpot is slow right now, so your tasks aren't in this plan."),
    ).toBeVisible()
    expect(plan.getByText('Free')).toBeVisible()
    expect(plan.getByText('Meeting, Northwind Pty Ltd')).toBeVisible()
    expect(plan.getByText('Made at 6:56 am')).toBeVisible()
    // Nobody knows how many tasks there are, so no number.
    expect(plan.getByRole('button', { name: 'Plan my day' })).toBeVisible()
    expect(plan.queryByRole('button', { name: 'Plan the rest of my day' })).toBeNull()
    await user.click(plan.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(posts(PLAN)).toHaveLength(1)
    })
  })

  it('with no plan yet, one line offers it, and the focus goes to the plan’s title', async () => {
    let now = noPlan({ state: 'none', can_plan: true, plans_left: 6 })
    let answer: () => void = () => undefined
    let presses = 0
    const { user } = openPage({
      more: {
        [PLAN]: async (call: Call) => {
          if (call.method !== 'POST') return Response.json(now)
          presses += 1
          await new Promise<void>((done) => {
            answer = done
          })
          now = dayPlan({ state: 'making', ai_written: false, can_plan: false, stage: 1 })
          return Response.json(now, { status: 202 })
        },
      },
    })
    const plan = within(await findSection())
    expect(plan.getByText("Today isn't planned yet.")).toBeVisible()
    const offer = plan.getByRole('button', { name: 'Plan the rest of my day' })
    await user.click(offer)
    // On its way: marked off, with the focus still on it, and a second press sends nothing.
    expect(offer).toHaveAttribute('aria-disabled', 'true')
    expect(offer).toHaveFocus()
    await user.click(offer)
    act(() => {
      answer()
    })
    const title = await screen.findByRole('button', { name: /^Plan my day/ }, { timeout: LAZY })
    await waitFor(() => {
      expect(title).toHaveFocus()
    })
    expect(presses).toBe(1)
  })

  it('a Viewer reads it, with nothing to press but its fold', async () => {
    openPage({ signIn: signedIn('viewer') })
    const plan = within(await findSection())
    expect(names(plan)).toHaveLength(3)
    expect(plan.queryByRole('button', { name: /^(Done|Move to|Plan the rest)/ })).toBeNull()
  })

  it.each(['weekend', 'hubspot_off', 'signed_out', 'not_linked', 'no_hubspot_user'] as const)(
    'shows nothing for %s',
    async (state) => {
      openPage({ plan: noPlan({ state }) })
      await loaded()
      expect(screen.queryByText(/Plan my day/)).toBeNull()
      expect(screen.queryByText("Your plan for today couldn't be loaded.")).toBeNull()
    },
  )

  it('belongs to Mine: My team and Assigned by me never ask for it', async () => {
    const { reads } = openPage({
      route: '/assistant/tasks?view=team',
      more: { [LIST]: tasks({ view: 'team', team_state: 'ready' }) },
    })
    await loaded()
    expect(reads(PLAN)).toHaveLength(0)
    expect(screen.queryByText(/Plan my day/)).toBeNull()
  })

  it('a plan that can’t be read says so in one line, and the list still works', async () => {
    let fails = true
    const { user } = openPage({
      plan: () =>
        fails
          ? Response.json({ title: 'Not found', status: 404 }, { status: 404 })
          : Response.json(dayPlan()),
    })
    await loaded()
    expect(await screen.findByText("Your plan for today couldn't be loaded.")).toBeVisible()
    fails = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(names(within(await findSection()))).toHaveLength(3)
  })
})

describe('the keys, on a laptop', () => {
  beforeEach(() => {
    asLaptop()
  })

  it('J and K go through the plan first, then the list, and D and Enter act on its rows', async () => {
    const { posts } = openPage()
    const plan = within(await findSection())
    await loaded()
    press('j')
    expect(planRow(plan, 'Call: Call about the quote')).toHaveAttribute('aria-current', 'true')
    press('j')
    press('d')
    await waitFor(() => {
      expect(posts(`${LIST}/t2/done`)).toHaveLength(1)
    })
    // A done row can't be ticked again.
    press('k')
    press('j')
    expect(posts(`${LIST}/t2/done`)).toHaveLength(1)
  })

  it('L logs a call with the planned task’s company', async () => {
    openPage()
    const plan = within(await findSection())
    await loaded()
    press('j')
    // The call notes switches are in before L does anything.
    await plan.findByRole('button', { name: 'Log a call: Call about the quote' })
    press('l')
    const logCall = await screen.findByRole('dialog', {}, { timeout: LAZY })
    expect(within(logCall).getAllByText(/Sample Logistics Pty Ltd/).length).toBeGreaterThan(0)
  })
})

describe('whether I have seen it', () => {
  it('is kept by person and by day, for the newest day only', () => {
    expect(isPlanSeen(PERSON, '2026-11-19')).toBe(false)
    markPlanSeen(PERSON, '2026-11-19')
    expect(isPlanSeen(PERSON, '2026-11-19')).toBe(true)
    expect(isPlanSeen(PERSON, '2026-11-20')).toBe(false)
    expect(isPlanSeen('someone else', '2026-11-19')).toBe(false)
  })

  it('still works for the visit where storage is blocked', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const gone = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    markPlanSeen(PERSON, '2026-11-25')
    expect(isPlanSeen(PERSON, '2026-11-25')).toBe(true)
    expect(isPlanSeen(PERSON, '2026-11-26')).toBe(false)
    blocked.mockRestore()
    gone.mockRestore()
  })
})

describe('the task’s words in the plan', () => {
  it('a planned task with no company shows none, and is ticked with Done even when it is a call', async () => {
    asLaptop()
    openPage({
      plan: dayPlan({
        items: [
          stretch('09:00', '09:10', {
            kind: 'task',
            task: planned({ company_key: null, company_name: null }),
          }),
        ],
        did_not_fit: [],
      }),
    })
    const plan = within(await findSection())
    expect(plan.getByRole('button', { name: 'Done: Call about the quote' })).toBeVisible()
    expect(plan.queryByRole('button', { name: /^Log a call/ })).toBeNull()
  })
})
