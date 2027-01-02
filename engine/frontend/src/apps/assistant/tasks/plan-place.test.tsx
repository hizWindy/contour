/**
 * The plan's place on Tasks while the page loads (PLAN-V41 T3-9): the list and the plan come in
 * together, a plan that takes longer has its place held, and the list never moves as it comes in.
 * First the wait on its own, by the clock, then the page over a fake server. Made-up names only.
 */
import { act, renderHook, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { AssistantTasks, MyDayPlan } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { dayPlan, ME, noPlan, tasks, TEST_NOW } from './fixtures'
import TasksPage from './index'
import { mayHavePlan } from './plan'
import { lastPlanHeight, PLAN_WAIT_MS, usePlanPlace, type PlanPlaceOf } from './plan-place'
import { isPlanSeen, markPlanSeen } from './plan-seen'

const LIST = '/api/v1/companies/assistant/tasks'
const PLAN = '/api/v1/companies/day-plan'
const KEY = 'assistant.day-plan-height'
const LAZY = 5000
const PERSON = '11111111-2222-3333-4444-555555555555'
const DAY = '2026-11-19'

/** What the last visit left: an open plan, this tall. */
function keep(height: number, change: Record<string, unknown> = {}): void {
  window.localStorage.setItem(KEY, JSON.stringify({ who: PERSON, phone: false, height, ...change }))
}

/** Every box of the page is drawn, `height` tall. */
function drawn(height: number): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 300, height),
  )
}

beforeEach(() => {
  asLaptop()
  window.localStorage.clear()
})

afterEach(() => {
  toast.dismiss()
  window.localStorage.clear()
})

describe('how long the list waits for the plan', () => {
  const on = (change: Partial<PlanPlaceOf> = {}): PlanPlaceOf => ({
    who: PERSON,
    seen: false,
    coming: true,
    listHere: true,
    ...change,
  })
  const pass = (ms: number): void => {
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('600 ms, from the moment the list itself is here', () => {
    const { result, rerender } = renderHook(usePlanPlace, { initialProps: on({ listHere: false }) })
    pass(5000) // HubSpot is slow: the plan, when it comes, comes before the list
    expect(result.current).toMatchObject({ waiting: true, opening: true })
    rerender(on())
    pass(PLAN_WAIT_MS - 1)
    expect(result.current).toMatchObject({ waiting: true, opening: true, late: false })
    pass(1)
    expect(result.current).toMatchObject({ waiting: false, opening: false, late: true })
  })

  it('no longer than the plan takes, and then no place is held', () => {
    const { result, rerender } = renderHook(usePlanPlace, { initialProps: on() })
    pass(300)
    rerender(on({ coming: false }))
    expect(result.current).toMatchObject({
      waiting: false,
      opening: false,
      late: false,
      folded: false,
    })
    pass(5000)
    expect(result.current.late).toBe(false)
  })

  it('once: a plan asked for again never takes the list away', () => {
    const { result, rerender } = renderHook(usePlanPlace, { initialProps: on({ coming: false }) })
    rerender(on()) // "Try again", on a plan that couldn't be read
    expect(result.current).toMatchObject({ waiting: false, opening: false })
  })

  it('not at all for someone with no plan today', () => {
    const { result } = renderHook(usePlanPlace, {
      initialProps: on({ coming: false, listHere: false }),
    })
    expect(result.current).toMatchObject({ waiting: false, opening: false })
  })

  it.each<[string, () => void, Partial<PlanPlaceOf>, { size: number | 'line'; folded: boolean }]>([
    ['as tall as last time', () => keep(546), {}, { size: 546, folded: false }],
    ['one line on a first visit', () => undefined, {}, { size: 'line', folded: true }],
    ['one line once seen today', () => keep(546), { seen: true }, { size: 'line', folded: false }],
    ["not another person's", () => keep(546, { who: 'sam' }), {}, { size: 'line', folded: true }],
    ["not a phone's", () => keep(1061, { phone: true }), {}, { size: 'line', folded: true }],
    ['not junk', () => keep(99_999), {}, { size: 'line', folded: true }],
  ])('the place held for a late plan: %s', (_name, before, change, place) => {
    before()
    const { result } = renderHook(usePlanPlace, { initialProps: on(change) })
    pass(PLAN_WAIT_MS)
    expect(result.current).toMatchObject({ late: true, ...place })
  })

  it('knows a weekend, and a list that says there is nobody to plan for', () => {
    expect(mayHavePlan(DAY, null)).toBe(true)
    expect(mayHavePlan(DAY, 'ok')).toBe(true)
    expect(mayHavePlan(DAY, 'failed')).toBe(true) // the plan is our own, and may be there
    for (const state of ['none', 'no_owner', 'off'] as const) {
      expect(mayHavePlan(DAY, state), state).toBe(false)
    }
    expect(mayHavePlan('2026-11-21', null)).toBe(false)
    expect(mayHavePlan('2026-11-22', null)).toBe(false)
  })
})

/** The page, with the plan's answer held back until the test lets it go. */
function openPage({
  plan = dayPlan(),
  list = tasks(),
}: { plan?: MyDayPlan; list?: AssistantTasks } = {}) {
  const signIn: SignIn = {
    state: 'signed_in',
    user: {
      id: PERSON,
      email: 'sam@example.test',
      username: 'sam',
      name: ME.name,
      position: null,
      role: 'staff',
      apps: ['companies'],
      features: ['companies.companies', 'companies.call_logs', 'companies.meetings'],
    },
    platformAdminName: 'Al Sample',
  }
  let letGo = (): void => undefined
  const held = new Promise<void>((done) => {
    letGo = done
  })
  mockApi({
    [LIST]: list,
    [PLAN]: async () => {
      await held
      return Response.json(plan)
    },
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(<TasksPage />, { queryClient, route: '/assistant/tasks' })
  return { letGo, ...view }
}

const overdue = () => screen.queryByRole('heading', { level: 2, name: /^Overdue/ })
const findOverdue = () =>
  screen.findByRole('heading', { level: 2, name: /^Overdue/ }, { timeout: LAZY })
const findPlan = () => screen.findByRole('region', { name: /^Plan my day/ }, { timeout: LAZY })
/** The plan's place while it is on its way. */
const grey = () => document.querySelector<HTMLElement>('[data-slot="plan-pending"]')
const box = () => document.querySelector<HTMLElement>('[data-slot="plan-box"]')

describe('the page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
  })

  it('shows the list and the plan at the same time, never the list first', async () => {
    // Each change of the page, as the person would see it: the list, and the plan above it.
    const seen = new Set<string>()
    const watch = new MutationObserver(() => {
      const plan = screen.queryByRole('region', { name: /^Plan my day/ })
      if (overdue() || plan) seen.add(`${overdue() ? 'list' : '-'} ${plan ? 'plan' : '-'}`)
    })
    const { letGo } = openPage()
    watch.observe(document.body, { childList: true, subtree: true })
    await waitFor(() => {
      expect(screen.getByText(/^Checked/)).toBeVisible() // the list is here
    })
    expect(overdue()).toBeNull()
    letGo()
    await findPlan()
    expect(overdue()).toBeVisible()
    watch.disconnect()
    expect([...seen]).toEqual(['list plan'])
    expect(box()?.style.minHeight).toBe('')
  })

  it('holds a late plan’s place at its last height, and the plan comes into it, open', async () => {
    keep(546)
    drawn(500)
    const { letGo } = openPage()
    await findOverdue()
    expect(screen.queryByRole('region', { name: /^Plan my day/ })).toBeNull()
    expect(grey()?.style.minHeight).toBe('546px')
    expect(screen.getByText('Loading your plan for today.')).toBeInTheDocument()
    letGo()
    const plan = within(await findPlan())
    expect(grey()).toBeNull()
    // A shorter day than last time: the place stays as tall as it was.
    expect(box()?.style.minHeight).toBe('546px')
    expect(plan.getByRole('button', { name: /^Plan my day/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await waitFor(() => {
      expect(isPlanSeen(PERSON, DAY)).toBe(true)
    })
    expect(lastPlanHeight(PERSON, false)).toBe(500)
  })

  it('a late plan that is taller than its place comes in folded, and a press opens it', async () => {
    keep(300)
    drawn(546)
    const { letGo, user } = openPage()
    await findOverdue()
    letGo()
    const plan = within(await findPlan())
    const fold = plan.getByRole('button', { name: /^Plan my day/ })
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(box()?.style.minHeight).toBe('300px')
    expect(isPlanSeen(PERSON, DAY)).toBe(false) // they haven't seen it: next time it is open
    expect(lastPlanHeight(PERSON, false)).toBe(546)
    await user.click(fold)
    expect(fold).toHaveAttribute('aria-expanded', 'true')
    expect(box()?.style.minHeight).toBe('') // their own press: nothing is held now
    await waitFor(() => {
      expect(isPlanSeen(PERSON, DAY)).toBe(true)
    })
  })

  it('a late plan on a first visit comes in folded, into the one line held for it', async () => {
    const { letGo } = openPage()
    await findOverdue()
    expect(grey()).toBeInTheDocument()
    expect(grey()?.style.minHeight).toBe('')
    letGo()
    const plan = within(await findPlan())
    expect(plan.getByRole('button', { name: /^Plan my day/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(plan.getByText('Next: 9:00 am, Call about the quote')).toBeVisible()
    expect(box()).toHaveClass('min-h-30', 'sm:min-h-15')
    expect(isPlanSeen(PERSON, DAY)).toBe(false)
  })

  it('keeps how tall an open plan was, for this person and this kind of screen', async () => {
    asPhone()
    drawn(1061)
    const { letGo } = openPage()
    letGo()
    await findPlan()
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')).toEqual({
      who: PERSON,
      phone: true,
      height: 1061,
    })
    expect(lastPlanHeight(PERSON, false)).toBeNull()
  })

  it('not how tall a folded one was', async () => {
    keep(546)
    markPlanSeen(PERSON, DAY)
    drawn(60)
    const { letGo } = openPage()
    letGo()
    await findPlan()
    await findOverdue()
    expect(lastPlanHeight(PERSON, false)).toBe(546)
  })

  it('no plan today: the list waits for nothing, and no place is held', async () => {
    vi.setSystemTime(new Date('2026-11-21T10:00:00+11:00')) // a Saturday
    keep(546)
    openPage({ plan: noPlan({ state: 'weekend' }) })
    await findOverdue()
    expect(grey()).toBeNull()
    expect(box()).toBeNull()
  })

  it('no HubSpot user: the same, once the list has said so', async () => {
    keep(546)
    openPage({ list: tasks({ state: 'none', tasks: [], done: [] }) })
    expect(
      await screen.findByRole('button', { name: 'Assigned by me' }, { timeout: LAZY }),
    ).toBeVisible()
    expect(grey()).toBeNull()
  })

  it('the Sync button has its place from the start, so a phone’s header doesn’t grow', async () => {
    asPhone()
    const { letGo } = openPage()
    expect(screen.getByRole('button', { name: /^Sync/ })).toBeDisabled()
    letGo()
    await findOverdue()
    expect(screen.getByRole('button', { name: /^Sync/ })).toBeEnabled()
  })
})
