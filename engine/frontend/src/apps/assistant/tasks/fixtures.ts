/**
 * The Tasks page's answers for the tests (PLAN-V33 T3-4), with made-up names only: Sample
 * Logistics Pty Ltd, Vitera Pty Ltd, Northwind Pty Ltd, Sam Sample (me) and Jo Sample (a
 * teammate). The day is Today's tests' day: Thursday 19 November 2026, Melbourne time, so This
 * week runs to Sunday 22 Nov. Only tests import it; the app never does.
 */
import type {
  AssistantTaskItem,
  AssistantTaskMoved,
  AssistantTaskPanel,
  AssistantTasks,
  MyDayPlan,
  PlannedItem,
  PlannedTask,
} from '@/api/types'
import { NORTHWIND, SAMPLE, VITERA } from '../today/fixtures'

export { TEST_DAY, TEST_NOW } from '../today/fixtures'

export const ME = { id: '9001', name: 'Sam Sample' }
export const TEAMMATE = { id: '9002', name: 'Jo Sample' }

/** My overdue call with Sample Logistics: the first row. */
export function item(change: Partial<AssistantTaskItem> = {}): AssistantTaskItem {
  return {
    id: 't1',
    subject: 'Call about the quote',
    kind: 'call',
    group: 'overdue',
    due: '2026-11-17',
    due_at: '2026-11-17T09:00:00+11:00',
    company: SAMPLE,
    hubspot_url: 'https://app.hubspot.com/tasks/1/view/t1',
    priority: null,
    owner: ME,
    can_change: true,
    done_at: null,
    status: 'WAITING',
    ...change,
  }
}

/** One task in each open group, soonest first, as the server sends them. */
export function openTasks(): AssistantTaskItem[] {
  return [
    item(),
    item({
      id: 't2',
      subject: 'Email the floor plan',
      kind: 'email',
      group: 'today',
      due: '2026-11-19',
      due_at: '2026-11-19T09:00:00+11:00',
      company: VITERA,
      hubspot_url: 'https://app.hubspot.com/tasks/1/view/t2',
    }),
    item({
      id: 't3',
      subject: 'Book the site visit',
      kind: 'todo',
      group: 'this_week',
      due: '2026-11-21',
      due_at: '2026-11-21T09:00:00+11:00',
      company: NORTHWIND,
      hubspot_url: 'https://app.hubspot.com/tasks/1/view/t3',
    }),
    item({
      id: 't4',
      subject: 'Send the lease summary',
      kind: 'email',
      group: 'later',
      due: '2026-12-02',
      due_at: '2026-12-02T09:00:00+11:00',
      company: NORTHWIND,
      hubspot_url: 'https://app.hubspot.com/tasks/1/view/t4',
    }),
    item({
      id: 't5',
      subject: 'Check the parking count',
      kind: 'todo',
      group: 'no_date',
      due: null,
      due_at: null,
      company: null,
      hubspot_url: null,
    }),
  ]
}

/** My task done yesterday, in Done lately. */
export function doneTask(change: Partial<AssistantTaskItem> = {}): AssistantTaskItem {
  return item({
    id: 't9',
    subject: 'Send the welcome pack',
    kind: 'email',
    group: 'done',
    due: '2026-11-18',
    due_at: '2026-11-18T09:00:00+11:00',
    company: VITERA,
    hubspot_url: 'https://app.hubspot.com/tasks/1/view/t9',
    done_at: '2026-11-18T15:00:00+11:00',
    status: 'COMPLETED',
    ...change,
  })
}

/** A teammate's task, in My team: read-only here. */
export function teammateTask(change: Partial<AssistantTaskItem> = {}): AssistantTaskItem {
  return item({
    id: 't7',
    subject: 'Call about the lease',
    group: 'today',
    due: '2026-11-19',
    due_at: '2026-11-19T09:00:00+11:00',
    company: NORTHWIND,
    hubspot_url: 'https://app.hubspot.com/tasks/1/view/t7',
    owner: TEAMMATE,
    can_change: false,
    ...change,
  })
}

/** One view of the page: Mine, with a task in each group and one done lately. */
export function tasks(change: Partial<AssistantTasks> = {}): AssistantTasks {
  return {
    view: 'mine',
    state: 'ok',
    sentence: null,
    team_state: null,
    tasks: openTasks(),
    more: 0,
    cap: 500,
    done: [doneTask()],
    done_more: 0,
    done_days: 14,
    checked_at: '2026-11-19T08:12:00+11:00',
    ...change,
  }
}

/** A task's panel: its note, the company's last contact and its deal. */
export function panelOf(task: AssistantTaskItem, change: Partial<AssistantTaskPanel> = {}) {
  const panel: AssistantTaskPanel = {
    task,
    note: 'Ask about the second floor.',
    last_contact: '2026-10-29',
    deal: {
      id: '501',
      name: 'Stage 2 fitout',
      stage: 'Qualified Deal',
      amount_aud: '250000',
      hubspot_url: 'https://app.hubspot.com/deals/1/501',
    },
    made_by: null,
    made_at: null,
    ...change,
  }
  return panel
}

/** The move's answer: the task in its new group, with the old due time for Undo. */
export function movedOf(
  task: AssistantTaskItem,
  to: Pick<AssistantTaskItem, 'group' | 'due' | 'due_at'>,
  sentence: string,
): AssistantTaskMoved {
  return {
    task: { ...task, ...to },
    old_due_at: task.due_at,
    changed: true,
    sentence,
    write_id: 'w1',
  }
}

// --- Plan my day (PLAN-V41 T3-5) -----------------------------------------------------------------

/** A task in my plan: the same overdue call as the list's first row. */
export function planned(change: Partial<PlannedTask> = {}): PlannedTask {
  return {
    id: 't1',
    subject: 'Call about the quote',
    kind: 'call',
    minutes: 10,
    due_at: '2026-11-17T09:00:00+11:00',
    reason: 'You promised an answer by today.',
    state: 'open',
    company_key: SAMPLE.key,
    company_name: SAMPLE.name,
    hubspot_url: 'https://app.hubspot.com/tasks/1/view/t1',
    ...change,
  }
}

/** One stretch of the day, from `HH:MM` to `HH:MM` in Melbourne. */
export function stretch(
  from: string,
  to: string,
  change: Pick<PlannedItem, 'kind'> & Partial<PlannedItem>,
): PlannedItem {
  return {
    starts_at: `2026-11-19T${from}:00+11:00`,
    ends_at: `2026-11-19T${to}:00+11:00`,
    ...change,
  }
}

/**
 * Today's plan, made at 6:56 am and ordered by AI: a call, an email, a meeting with Northwind and
 * a busy time, with one task that didn't fit.
 */
export function dayPlan(change: Partial<MyDayPlan> = {}): MyDayPlan {
  return {
    state: 'ready',
    day: '2026-11-19',
    time_zone: 'Australia/Melbourne',
    ai_written: true,
    notes: [],
    items: [
      stretch('09:00', '09:10', { kind: 'task', task: planned() }),
      stretch('09:10', '09:25', {
        kind: 'task',
        task: planned({
          id: 't2',
          subject: 'Email the floor plan',
          kind: 'email',
          minutes: 15,
          due_at: '2026-11-19T09:00:00+11:00',
          reason: 'Vitera meets you tomorrow.',
          company_key: VITERA.key,
          company_name: VITERA.name,
          hubspot_url: 'https://app.hubspot.com/tasks/1/view/t2',
        }),
      }),
      stretch('09:25', '10:00', { kind: 'gap' }),
      stretch('10:00', '11:00', {
        kind: 'meeting',
        meeting: { key: 'meeting:9001', company_key: NORTHWIND.key, company_name: NORTHWIND.name },
      }),
      stretch('11:30', '12:00', { kind: 'busy' }),
    ],
    did_not_fit: [
      planned({
        id: 't6',
        subject: 'Update the lease dates',
        kind: 'todo',
        minutes: 30,
        due_at: '2026-11-18T09:00:00+11:00',
        reason: 'Late since yesterday.',
        company_key: null,
        company_name: null,
        hubspot_url: null,
      }),
    ],
    tasks_missing: false,
    more_tasks: 0,
    planned_from: '2026-11-19T09:00:00+11:00',
    written_at: '2026-11-19T06:56:00+11:00',
    move_to: '2026-11-20',
    can_plan: true,
    why_not: null,
    plans_left: 6,
    stage: 2,
    steps: 2,
    ...change,
  }
}

/** No plan, and none to make: an account with no HubSpot user. The page shows nothing for it. */
export function noPlan(change: Partial<MyDayPlan> = {}): MyDayPlan {
  return dayPlan({
    state: 'no_hubspot_user',
    ai_written: false,
    items: [],
    did_not_fit: [],
    planned_from: null,
    written_at: null,
    can_plan: false,
    plans_left: 0,
    stage: 0,
    ...change,
  })
}
