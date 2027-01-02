/**
 * Today's answer for the tests (PLAN-V22 T2-2), with made-up names only: Sample Logistics Pty Ltd,
 * Vitera Pty Ltd, Northwind Pty Ltd, Jo Sample. Only tests import it; the app never does.
 */
import type {
  Today,
  TodayContext,
  TodayDeal,
  TodayDealStep,
  TodayItem,
  TodayMeeting,
  TodayMove,
  TodayNextMeeting,
  TodaySince,
  TodayTask,
  TodayWeek,
} from '@/api/types'
import type { TodayFirstCall, TodayFirstCalls } from './rows'

/** The day the tests run on (Melbourne): Thursday 19 November 2026. */
export const TEST_NOW = new Date('2026-11-19T09:00:00+11:00')
export const TEST_DAY = '2026-11-19'

export const SAMPLE = { key: '201', name: 'Sample Logistics Pty Ltd' }
export const VITERA = { key: '202', name: 'Vitera Pty Ltd' }
export const NORTHWIND = { key: '301', name: 'Northwind Pty Ltd' }

export function task(change: Partial<TodayTask> = {}): TodayTask {
  return {
    id: 't1',
    subject: 'Call Jo Sample about the quote',
    kind: 'call',
    group: 'overdue',
    overdue: true,
    due: '2026-11-17',
    due_at: '2026-11-17T09:00:00+11:00',
    company: SAMPLE,
    hubspot_url: 'https://app.hubspot.com/tasks/1/view/t1',
    priority: null,
    ...change,
  }
}

export function meeting(change: Partial<TodayMeeting> = {}): TodayMeeting {
  return {
    id: 'm1',
    title: 'Fitout catch-up',
    day: 'today',
    starts_at: '2026-11-19T10:00:00+11:00',
    ends_at: '2026-11-19T11:00:00+11:00',
    company: VITERA,
    form: null,
    hubspot_url: null,
    ...change,
  }
}

/** My next client meeting after today (PLAN-V41 T1-4): Northwind, Tue 1 Dec 2026, 10:00 am. */
export function nextMeeting(
  change: Partial<NonNullable<TodayNextMeeting['meeting']>> = {},
): TodayNextMeeting {
  return {
    state: 'found',
    meeting: {
      title: 'Design review',
      starts_at: '2026-12-01T10:00:00+11:00',
      company: NORTHWIND,
      ...change,
    },
  }
}

export function deal(change: Partial<TodayDeal> = {}): TodayDeal {
  return {
    id: 'd1',
    name: 'Stage 2 fitout',
    company: SAMPLE,
    stage: 'Qualified Deal',
    close_date: '2026-11-12',
    last_contact: '2026-10-28T09:00:00+11:00',
    reasons: ['close_date_passed'],
    why: 'Close date passed, 12 Nov',
    hubspot_url: 'https://app.hubspot.com/deals/1/d1',
    ...change,
  }
}

/**
 * A deal's next step (PLAN-V29 T5-6): its top check and one action, red first. Its id is HubSpot's
 * deal id, digits only, as the Not now route takes it.
 */
export function step(change: Partial<TodayDealStep> = {}): TodayDealStep {
  return {
    id: '501',
    name: 'Northwind fitout',
    company: NORTHWIND,
    stage: 'Qualified Deal',
    rating: 'red',
    flags: 3,
    check: 'senior_not_contacted',
    words: 'Not contacted for 3 months: the CFO',
    action: 'Call the CFO: not contacted for 3 months',
    task_kind: 'call',
    hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-3/501',
    ...change,
  }
}

/** A second line, amber: one flag, and its action a to-do. */
export function amberStep(change: Partial<TodayDealStep> = {}): TodayDealStep {
  return step({
    id: '502',
    name: 'Vitera new office',
    company: VITERA,
    stage: 'Strategy Proposal Request',
    rating: 'amber',
    flags: 1,
    check: 'no_next_step',
    words: 'No next step',
    action: 'Agree a next step and its date',
    task_kind: 'todo',
    hubspot_url: null,
    ...change,
  })
}

/**
 * A big move Core Signal saw (PLAN-V30 T2-3): a new COO at Northwind, found on 18 Nov (Melbourne).
 * Its id is the saved change's, so one change can give two moves of different kinds.
 */
export function move(change: Partial<TodayMove> = {}): TodayMove {
  return {
    id: 41,
    name: NORTHWIND.name,
    hubspot_id: NORTHWIND.key,
    link: null,
    kind: 'new_leader',
    words: 'Jump on this now: a new COO',
    on: '2026-11-12',
    found_at: '2026-11-17T20:00:00Z',
    ...change,
  }
}

/**
 * What another project adds to Today (PLAN-V35 T1-4), from a made-up project, "sample": a claim
 * sent back to fix, for Next up, with no due time. Its id is the server's: the project, a colon,
 * then the project's own key.
 */
export function item(change: Partial<TodayItem> = {}): TodayItem {
  return {
    id: 'sample:claim_sent_back:7f3a',
    app: 'sample',
    kind: 'claim_sent_back',
    title: 'Fix the claim sent back',
    line: 'Add the receipt for the taxi',
    link: '/sample/claims/7f3a',
    place: 'next_up',
    due_at: null,
    weight: 50,
    count: null,
    button: null,
    ...change,
  }
}

/** One that waits on me: 4 claims to approve, with the project's own word on its button. */
export function waitingItem(change: Partial<TodayItem> = {}): TodayItem {
  return item({
    id: 'sample:claims_to_approve',
    kind: 'claims_to_approve',
    title: 'Claims to approve',
    line: 'The oldest has waited 8 days',
    link: '/sample/approve',
    place: 'waiting',
    weight: 70,
    count: 4,
    button: 'Approve',
    ...change,
  })
}

/** A full day: a task in each group, a meeting today and tomorrow, calls waiting, and a deal. */
export function today(change: Partial<Today> = {}): Today {
  return {
    parts: ['tasks', 'meetings', 'calls', 'deals'],
    tasks: [
      task(),
      task({
        id: 't2',
        subject: 'Email the floor plan',
        kind: 'email',
        group: 'today',
        overdue: false,
        due: '2026-11-19',
        due_at: '2026-11-19T09:00:00+11:00',
        company: null,
        hubspot_url: null,
      }),
      task({
        id: 't3',
        subject: 'Book the site visit',
        kind: 'todo',
        group: 'soon',
        overdue: false,
        due: '2026-11-24',
        due_at: '2026-11-24T09:00:00+11:00',
        company: VITERA,
      }),
    ],
    tasks_state: 'ok',
    tasks_sentence: null,
    tasks_more: 0,
    meetings: [
      meeting(),
      meeting({
        id: 'm2',
        title: 'Design review',
        day: 'tomorrow',
        starts_at: '2026-11-20T14:00:00+11:00',
        ends_at: null,
        company: SAMPLE,
        form: {
          id: '0f3c9a2e-1111-2222-3333-444444444444',
          status: 'draft',
          sent_at: null,
          sent_count: 0,
          sent_names: [],
        },
      }),
    ],
    calls: { to_confirm: 3, needs_look: 1 },
    deals: [deal()],
    deals_more: 0,
    quiet_days: 14,
    checked_at: '2026-11-19T08:12:00+11:00',
    ...change,
  }
}

// --- Today as a bento (PLAN-V33 Part 4) ------------------------------------------------------------

/**
 * Next up's context: the last contact three weeks before the test day, on a call whose note says
 * what was said, and the company's deal at Proposal.
 */
const CONTEXT_DEAL: NonNullable<TodayContext['deal']> = {
  id: '901',
  name: 'Sample Logistics fitout',
  stage: 'Proposal',
  amount_aud: '250000.00',
}

export function context(change: Partial<TodayContext> = {}): TodayContext {
  return {
    last_contact: '2026-10-29',
    last_call: { called_at: '2026-10-29T10:00:00+11:00', note: 'Send the floor plan.' },
    deal: CONTEXT_DEAL,
    ...change,
  }
}

/** Since yesterday: a count of each kind, each with its link but the news. */
export function since(change: Partial<TodaySince> = {}): TodaySince {
  return {
    day: '2026-11-18',
    start: '2026-11-18T00:00:00+11:00',
    words: 'Since yesterday',
    new_leads: { count: 2, link: '/leads/results?since=2026-11-18' },
    deals_moved: {
      count: 1,
      link: '/deals/501',
      deals: [
        {
          id: '501',
          name: 'Northwind fitout',
          company: NORTHWIND,
          stage: 'Proposal',
          moved_at: '2026-11-18T15:00:00+11:00',
        },
      ],
    },
    news: { count: 1, link: null },
    pre_reads: { count: 1, link: '/assistant/meetings/0f3c9a2e-1111-2222-3333-555555555555' },
    ...change,
  }
}

/** My week: 12 of 14 calls, 2 of 4 first meetings, and 3 tasks done today. */
export function week(change: Partial<TodayWeek> = {}): TodayWeek {
  return {
    calls: 12,
    calls_target: 14,
    first_meetings: 2,
    first_meetings_target: 4,
    tasks_done_today: 3,
    week_start: '2026-11-16T00:00:00+11:00',
    month_start: '2026-11-01T00:00:00+11:00',
    ...change,
  }
}

/**
 * A busy day with every tile: the full day, its overdue task with context, its meeting at 10:00
 * with who is coming and the deal, a pre-read sent to me, an Off track deal step, a big move at
 * Northwind, My week and Since yesterday.
 */
export function bentoDay(change: Partial<Today> = {}): Today {
  const day = today()
  const [overdue, ...tasks] = day.tasks
  const [soon, ...meetings] = day.meetings
  return today({
    parts: ['tasks', 'meetings', 'pre_reads', 'calls', 'deals'],
    tasks: [...(overdue ? [{ ...overdue, context: context() }] : []), ...tasks],
    meetings: [
      ...(soon
        ? [
            {
              ...soon,
              attendees: [
                { name: 'Sam Sample', side: 'contour' as const },
                { name: 'Jo Client', side: 'client' as const },
                { name: 'Lee Client', side: 'client' as const },
                { name: 'Max Client', side: 'client' as const },
              ],
              pre_read: 'not_started' as const,
              context: context({ deal: { ...CONTEXT_DEAL, name: 'Vitera fitout' } }),
            },
          ]
        : []),
      ...meetings,
    ],
    pre_reads: [
      {
        form_id: '0f3c9a2e-1111-2222-3333-555555555555',
        company: NORTHWIND,
        title: 'Workplace strategy',
        starts_at: '2026-11-20T11:00:00+11:00',
        sent_by: 'Sam Sample',
        context: null,
      },
    ],
    deal_steps: [step({ context: context() })],
    moves: [move()],
    my_week: week(),
    since_yesterday: since(),
    ...change,
  })
}

// --- First calls (PLAN-V35 T5-3) -------------------------------------------------------------------

/** One first call: a late task at Sample Logistics, with AI's why now and first line. */
export function firstCall(change: Partial<TodayFirstCall> = {}): TodayFirstCall {
  return {
    company: SAMPLE,
    why_now: 'The fit-out quote has waited since 2 Nov, and their lease ends in March.',
    first_line: 'Jo, I said I would come back on the fit-out quote, and I have it here.',
    reasons: ['A task is late: it was due 2 Nov.', 'A deal needs a nudge: no step in 21 days.'],
    kinds: ['late_task', 'deal'],
    ai_written: true,
    ...change,
  }
}

/** A first call picked by our own rules: code's reasons as its why now, and no first line. */
export function codeFirstCall(change: Partial<TodayFirstCall> = {}): TodayFirstCall {
  return firstCall({
    company: NORTHWIND,
    why_now: 'Worth a call this month: a new lease was signed. A new lead was sent to HubSpot.',
    first_line: null,
    reasons: [
      'Worth a call this month: a new lease was signed.',
      'A new lead was sent to HubSpot.',
    ],
    kinds: ['account_pick', 'new_lead'],
    ai_written: false,
    ...change,
  })
}

/** This morning's first calls on the test day: three companies, written by AI at 6:50 am. */
export function firstCalls(change: Partial<TodayFirstCalls> = {}): TodayFirstCalls {
  return {
    day: TEST_DAY,
    made_at: '2026-11-19T06:50:00+11:00',
    ai_written: true,
    note: null,
    picks: [
      firstCall(),
      firstCall({
        company: VITERA,
        why_now: 'Their proposal goes to the board on Friday.',
        first_line: 'Is there anything the board still needs from us before Friday?',
        reasons: ['A deal needs a nudge: no step in 14 days.'],
        kinds: ['deal'],
      }),
      codeFirstCall(),
    ],
    ...change,
  }
}
