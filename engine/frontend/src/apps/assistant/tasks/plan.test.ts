// @vitest-environment node
/** Plan my day's rules with no screen (PLAN-V41 T3-5, `plan.ts`). */
import { describe, expect, it } from 'vitest'
import { dayPlan, noPlan, planned, stretch } from './fixtures'
import {
  inPlan,
  isPlanRow,
  leftToDo,
  linesOf,
  moveDay,
  nextOf,
  plannedTasks,
  planRowId,
  shapeOf,
  taskOf,
} from './plan'

const DAY = '2026-11-19'

/** A moment of the day, in Melbourne. */
function at(time: string): Date {
  return new Date(`2026-11-19T${time}:00+11:00`)
}

describe('what the section is', () => {
  it('is the plan when there is one, or one is being made', () => {
    expect(shapeOf(dayPlan(), true)).toBe('plan')
    expect(shapeOf(dayPlan({ state: 'making' }), true)).toBe('plan')
    expect(shapeOf(dayPlan(), false)).toBe('plan') // a Viewer still reads it
  })

  it('asks when today is not planned yet, and only where a press would plan it', () => {
    const none = noPlan({ state: 'none', can_plan: true, plans_left: 6 })
    expect(shapeOf(none, true)).toBe('ask')
    expect(shapeOf(none, false)).toBe('nothing')
    expect(shapeOf({ ...none, can_plan: false }, true)).toBe('nothing')
  })

  it.each(['weekend', 'hubspot_off', 'signed_out', 'not_linked', 'no_hubspot_user'] as const)(
    'is nothing for %s',
    (state) => {
      expect(shapeOf(noPlan({ state }), true)).toBe('nothing')
    },
  )

  it('is nothing before the plan has come', () => {
    expect(shapeOf(undefined, true)).toBe('nothing')
  })
})

describe('the lines of the day', () => {
  it('leaves a free stretch out of a plan with tasks, and shows it in one without', () => {
    expect(linesOf(dayPlan()).map((item) => item.kind)).toEqual(['task', 'task', 'meeting', 'busy'])
    const missing = dayPlan({
      tasks_missing: true,
      items: [
        stretch('09:00', '10:00', { kind: 'gap' }),
        stretch('10:00', '11:00', { kind: 'busy' }),
      ],
      did_not_fit: [],
    })
    expect(linesOf(missing).map((item) => item.kind)).toEqual(['gap', 'busy'])
  })

  it('counts what is left, and knows what comes next', () => {
    const plan = dayPlan()
    expect(leftToDo(plan)).toBe(3)
    expect(nextOf(plan, at('08:30'))?.task?.id).toBe('t1')
    // Its ten minutes are over: the next one is the email.
    expect(nextOf(plan, at('09:10'))?.task?.id).toBe('t2')
    const called = inPlan(plan, 't1', 'done')
    expect(leftToDo(called)).toBe(2)
    expect(nextOf(called, at('08:30'))?.task?.id).toBe('t2')
    expect(nextOf(plan, at('15:00'))).toBeNull()
  })
})

describe('a task that changes', () => {
  it('keeps its place and says what happened to it', () => {
    const plan = inPlan(dayPlan(), 't2', 'done')
    expect(plan.items[1]?.task).toMatchObject({ id: 't2', state: 'done' })
    expect(plan.items[0]?.task?.state).toBe('open')
    expect(inPlan(plan, 't6', 'moved').did_not_fit[0]?.state).toBe('moved')
  })

  it('leaves the plan when it is gone from HubSpot', () => {
    const plan = inPlan(inPlan(dayPlan(), 't1', null), 't6', null)
    expect(plannedTasks(plan).map((task) => task.id)).toEqual(['t2'])
    expect(plan.items.map((item) => item.kind)).toEqual(['task', 'gap', 'meeting', 'busy'])
  })
})

describe('the page’s own actions on a planned task', () => {
  it('has a row of its own, so J and K never mix it up with its row in the list', () => {
    expect(planRowId(planned())).toBe('plan:t1')
    expect(isPlanRow('plan:t1')).toBe(true)
    expect(isPlanRow('overdue:t1')).toBe(false)
  })

  it('is a task of mine, late until today, with its company', () => {
    expect(taskOf(planned(), DAY)).toEqual({
      id: 't1',
      subject: 'Call about the quote',
      kind: 'call',
      group: 'overdue',
      due: '2026-11-17',
      due_at: '2026-11-17T09:00:00+11:00',
      company: { key: '201', name: 'Sample Logistics Pty Ltd' },
      hubspot_url: 'https://app.hubspot.com/tasks/1/view/t1',
      can_change: true,
    })
    expect(taskOf(planned({ state: 'done' }), DAY).group).toBe('done')
    expect(taskOf(planned({ company_key: null, company_name: null }), DAY).company).toBeNull()
  })

  it('moves to tomorrow, or to Monday from a Friday', () => {
    expect(moveDay('2026-11-20', DAY)).toBe('tomorrow')
    expect(moveDay('2026-11-23', '2026-11-20')).toBe(1)
  })
})
