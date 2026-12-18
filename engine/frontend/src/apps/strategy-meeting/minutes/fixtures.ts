/**
 * Minutes, made up for the tests and the browser check: the meeting of Tuesday 15 Dec 2026, 9:00
 * to 9:52 am in Melbourne, with 2 tasks, 1 change, 2 deal notes and 3 emails to send, and the
 * meeting of 8 Dec before it. Each test changes what it needs. With a fake server that answers
 * Minutes' routes and records what was sent. Only tests load it. Made-up names only.
 */
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient } from '@/test/render'
import type { EmailPreview, Finding, Meeting, MeetingList, Minutes, SendResult } from './queries'

export const MEETING_ID = '7a1d2c3b-0000-4000-8000-000000000015'
export const EARLIER_ID = '7a1d2c3b-0000-4000-8000-000000000008'
export const NORTHWIND = '5e000000-0000-4000-8000-00000000000a'
export const HARBOURLINE = '5e000000-0000-4000-8000-00000000000b'

export const SAM = { id: '9a000000-0000-4000-8000-000000000001', name: 'Sam Sample' }
export const JO = { id: '9a000000-0000-4000-8000-000000000002', name: 'Jo Sample' }
export const CHRIS = { id: '9a000000-0000-4000-8000-000000000003', name: 'Chris Sample' }

export const TASK_ONE = 'task:1'
export const TASK_TWO = 'task:2'
export const CHANGE_ONE = 'change:1'
export const NOTE_NORTHWIND = `note:${NORTHWIND}`
export const NOTE_HARBOURLINE = `note:${HARBOURLINE}`
export const EMAIL_JO = `email:${JO.id}`
export const EMAIL_SAM = `email:${SAM.id}`
export const EMAIL_CHRIS = `email:${CHRIS.id}`
export const HUBSPOT_KEYS = [TASK_ONE, TASK_TWO, CHANGE_ONE, NOTE_NORTHWIND, NOTE_HARBOURLINE]
export const EMAIL_KEYS = [EMAIL_JO, EMAIL_SAM, EMAIL_CHRIS]

export const API = '/api/v1/strategy-meeting/meetings'
export const MINUTES_API = `${API}/${MEETING_ID}/minutes`

export function minutesOf(change: Partial<Minutes> = {}): Minutes {
  return {
    id: MEETING_ID,
    meeting_on: '2026-12-15',
    state: 'ended',
    chair: SAM,
    // 9:00 to 9:52 am in Melbourne (AEDT, UTC+11).
    started_at: '2026-12-14T22:00:00Z',
    ended_at: '2026-12-14T22:52:00Z',
    minutes_long: 52,
    came: [SAM, JO, CHRIS],
    projects: 18,
    discussed: 14,
    not_discussed: ['Saltbush Labs', 'Meridian Institute', 'Tidewater Co', 'Lumen Studio'],
    actions: 2,
    changes: 1,
    last_words: '5 of 7 actions from 8 Dec done',
    bd_now_cents: 1_920_000_000,
    bd_now_start_cents: 1_820_000_000,
    summary: {
      lines: [
        'Northwind fit-out moves to the proposal stage.',
        'Harbourline wants a second layout option before Christmas.',
      ],
      by: 'ai',
      note: null,
      edited_by: null,
      edited_at: null,
      can_go_back: false,
      added: [],
    },
    outgoing: {
      tasks: [
        {
          key: TASK_ONE,
          action_id: 'ac000000-0000-4000-8000-000000000001',
          project_id: NORTHWIND,
          deal_name: 'Northwind fit-out',
          what: 'Send the test fit',
          owner: JO,
          due_on: '2026-12-18',
          tag: null,
          state: 'waiting',
          error: null,
          problem: null,
          done: false,
        },
        {
          key: TASK_TWO,
          action_id: 'ac000000-0000-4000-8000-000000000002',
          project_id: HARBOURLINE,
          deal_name: 'Harbourline refit',
          what: 'Send the second layout option',
          owner: CHRIS,
          due_on: '2026-12-22',
          tag: 'From the transcript · 09:24',
          state: 'waiting',
          error: null,
          problem: null,
          done: false,
        },
      ],
      changes: [
        {
          key: CHANGE_ONE,
          change_id: 'ch000000-0000-4000-8000-000000000001',
          kind: 'deal',
          project_id: NORTHWIND,
          deal_name: 'Northwind fit-out',
          // A change the tab writes (a deal's close date): its stage never changes from here.
          field_label: 'Close date',
          from_value: 'Fri 12 Mar 2027',
          to_value: 'Fri 9 Apr 2027',
          where: 'hubspot',
          state: 'waiting',
          error: null,
          problem: null,
        },
      ],
      notes: [
        {
          key: NOTE_NORTHWIND,
          project_id: NORTHWIND,
          deal_name: 'Northwind fit-out',
          lines: [
            'Strategy meeting, Tue 15 Dec',
            '',
            'Agreed:',
            '- Send the test fit (Jo Sample, by Fri 18 Dec)',
          ],
          state: 'waiting',
          error: null,
          problem: null,
        },
        {
          key: NOTE_HARBOURLINE,
          project_id: HARBOURLINE,
          deal_name: 'Harbourline refit',
          lines: ['Strategy meeting, Tue 15 Dec', '', 'Said in the meeting:', '- Budget is firm.'],
          state: 'waiting',
          error: null,
          problem: null,
        },
      ],
      emails: [
        {
          key: EMAIL_JO,
          person: JO,
          came: true,
          actions: 1,
          words: '1 action, then the summary',
          state: 'waiting',
          error: null,
          problem: null,
        },
        {
          key: EMAIL_SAM,
          person: SAM,
          came: true,
          actions: 0,
          words: 'No actions this time, then the summary',
          state: 'waiting',
          error: null,
          problem: null,
        },
        {
          key: EMAIL_CHRIS,
          person: CHRIS,
          came: true,
          actions: 1,
          words: '1 action, then the summary',
          state: 'waiting',
          error: null,
          problem: null,
        },
      ],
      hubspot_words: null,
    },
    findings: [],
    transcript_source: null,
    transcript_read_at: null,
    source_words: 'From the live notes',
    minutes_sent_at: null,
    summary_sent_at: null,
    sent_words: null,
    goes_to: 3,
    can_send: true,
    version: 3,
    ...change,
  }
}

/** The minutes with every part in these keys set to one state. */
export function withStates(
  minutes: Minutes,
  states: Record<string, { state: 'sent' | 'failed' | 'waiting'; error?: string | null }>,
): Minutes {
  const set = <T extends { key: string; state: string; error: string | null }>(part: T): T => {
    const next = states[part.key]
    return next ? { ...part, state: next.state, error: next.error ?? null } : part
  }
  return {
    ...minutes,
    outgoing: {
      ...minutes.outgoing,
      tasks: minutes.outgoing.tasks.map(set),
      changes: minutes.outgoing.changes.map(set),
      notes: minutes.outgoing.notes.map(set),
      emails: minutes.outgoing.emails.map(set),
    },
  }
}

export function meetingListOf(change: Partial<MeetingList> = {}): MeetingList {
  return {
    meetings: [
      {
        id: MEETING_ID,
        meeting_on: '2026-12-15',
        state: 'ended',
        came: 3,
        projects: 18,
        discussed: 14,
        actions: 2,
        actions_done: 0,
        actions_on_time: 0,
        bd_now_cents: 1_920_000_000,
        points: ['Northwind fit-out moves to the proposal stage.'],
        minutes_sent_at: null,
      },
      {
        id: EARLIER_ID,
        meeting_on: '2026-12-08',
        state: 'ended',
        came: 4,
        projects: 17,
        discussed: 15,
        actions: 7,
        actions_done: 5,
        actions_on_time: 5,
        bd_now_cents: 1_820_000_000,
        points: ['Kestrel Health rose A$400K.', 'Coral Bay moved to next quarter.'],
        minutes_sent_at: '2026-12-07T23:04:00Z',
      },
    ],
    words: '1 since 8 Dec · 5 of 7 actions on time',
    can_run: true,
    ...change,
  }
}

/** One meeting as its screen has it: its team and projects for the pickers, and its actions. */
export function meetingOf(id = MEETING_ID, change: Partial<Meeting> = {}): Meeting {
  return {
    id,
    meeting_on: id === EARLIER_ID ? '2026-12-08' : '2026-12-15',
    state: 'ended',
    started_at: '2026-12-14T22:00:00Z',
    started_words: 'Started 9:00 am',
    ended_at: '2026-12-14T22:52:00Z',
    chair: SAM,
    came: [SAM, JO, CHRIS],
    team: [SAM, JO, CHRIS],
    can_run: true,
    ai_on: true,
    voice_tool: 'browser_model',
    at_step: 0,
    steps: 0,
    step_words: '',
    groups: [],
    items: [
      {
        project_id: NORTHWIND,
        deal_name: 'Northwind fit-out',
        company_name: 'Northwind',
        hubspot_deal_id: '101',
        amount_cents: 120_000_000,
        close_on: null,
        cr_rep_name: null,
        discussed: true,
        flags: [],
        group: 'bd_now',
        section: 'bd_now',
        next_action: null,
        next_action_late: false,
        next_action_on: null,
        nothing_to_discuss: false,
        open_actions: [],
        owner: JO,
        owner_name: JO.name,
        rating: 3,
        ready: true,
        status_text: null,
        step: 1,
        strategy_on: null,
        location: null,
        in_the_news: false,
        new: false,
        value_change_cents: null,
        changes: [],
      },
      {
        project_id: HARBOURLINE,
        deal_name: 'Harbourline refit',
        company_name: 'Harbourline',
        hubspot_deal_id: '102',
        amount_cents: 80_000_000,
        close_on: null,
        cr_rep_name: null,
        discussed: true,
        flags: [],
        group: 'bd_now',
        section: 'bd_now',
        next_action: null,
        next_action_late: false,
        next_action_on: null,
        nothing_to_discuss: false,
        open_actions: [],
        owner: CHRIS,
        owner_name: CHRIS.name,
        rating: 2,
        ready: true,
        status_text: null,
        step: 2,
        strategy_on: null,
        location: null,
        in_the_news: false,
        new: false,
        value_change_cents: null,
        changes: [],
      },
    ],
    actions:
      id === EARLIER_ID
        ? [
            {
              id: 'ac000000-0000-4000-8000-000000000101',
              meeting_id: EARLIER_ID,
              project_id: NORTHWIND,
              deal_name: 'Northwind fit-out',
              what: 'Book the site visit',
              owner: JO,
              due_on: '2026-12-11',
              status: 'done',
              late: false,
              in_hubspot: true,
              can_remove: false,
              replaces: null,
            },
            {
              id: 'ac000000-0000-4000-8000-000000000102',
              meeting_id: EARLIER_ID,
              project_id: HARBOURLINE,
              deal_name: 'Harbourline refit',
              what: 'Call the MD',
              owner: CHRIS,
              due_on: '2026-12-10',
              status: 'open',
              late: true,
              in_hubspot: true,
              can_remove: false,
              replaces: null,
            },
          ]
        : [],
    changes: [],
    notes: [],
    last: { actions: [], done: 0, total: 0, meeting_on: null, words: '' },
    so_far: {
      actions: 2,
      changes: 1,
      discussed: 14,
      projects: 18,
      nothing_to_discuss: 0,
      bd_now_cents: 1_920_000_000,
      bd_now_start_cents: 1_820_000_000,
      cr_now_cents: 0,
      cr_now_start_cents: 0,
      hubspot_words: '',
      words: '',
    },
    version: 3,
    ...change,
  }
}

export function previewOf(person = JO): EmailPreview {
  return {
    person,
    subject: 'Strategy meeting, Tue 15 Dec: your 1 action',
    preview: 'Your 1 action from the strategy meeting, then its summary.',
    text: [
      'Strategy meeting, Tue 15 Dec',
      `Hi ${person.name.split(' ')[0] ?? ''},`,
      "Here's what you agreed to do at the strategy meeting on Tue 15 Dec.",
      '- Send the test fit · Northwind fit-out · by Fri 18 Dec',
      'Summary of the meeting',
      '- Northwind fit-out moves to the proposal stage.\n- Harbourline wants a second layout option before Christmas.',
      'See every action in Contour HQ:\nhttps://hq.example.test/strategy-meeting/actions',
    ].join('\n\n'),
    html: '<p>Not shown</p>',
    problem: null,
  }
}

/** What AI found in a transcript: one action the live notes missed, and two recommendations. */
export function findingsOf(): Finding[] {
  const base = {
    action_id: null,
    owner: null,
    due_on: null,
    due_reason: null,
    field_label: null,
    to_value: null,
    ask_owner: false,
    state: 'new' as const,
  }
  return [
    {
      ...base,
      id: 'f1000000-0000-4000-8000-000000000001',
      kind: 'missed',
      recommend_kind: null,
      project_id: HARBOURLINE,
      deal_name: 'Harbourline refit',
      what: 'Send the second layout option',
      why: null,
      quote: 'The second layout is what matters now.',
      said_by: 'Sam Sample',
      said_at_seconds: 1440,
      said_at_words: '24:00',
      owner: CHRIS,
      due_on: '2026-12-22',
      button: 'Add to the minutes',
      done_words: 'Added to the minutes',
    },
    {
      ...base,
      id: 'f1000000-0000-4000-8000-000000000002',
      kind: 'recommend',
      recommend_kind: 'talk_first',
      project_id: null,
      deal_name: null,
      what: 'Talk about Meridian Institute first next week',
      why: "It didn't come up today, and their new CEO may change the 2027 budget.",
      quote: "We'll pick up the long-term ones next week.",
      said_by: 'Sam Sample',
      said_at_seconds: 3000,
      said_at_words: '50:00',
      button: 'Put it first next week',
      done_words: "On next week's Talk about these first",
    },
    {
      ...base,
      id: 'f1000000-0000-4000-8000-000000000003',
      kind: 'recommend',
      recommend_kind: 'action',
      project_id: NORTHWIND,
      deal_name: 'Northwind fit-out',
      what: 'Send the co-working to office case study',
      why: 'The team agreed to send it, but nobody took it.',
      quote: 'Someone should send them our case study.',
      said_by: 'Chris Sample',
      said_at_seconds: 2280,
      said_at_words: '38:00',
      ask_owner: true,
      button: 'Add to the minutes',
      done_words: 'Added to the minutes',
    },
  ]
}

/** A point for the summary AI found (not an action, a change or Put it first next week). */
export const SUMMARY_POINT = 'Meridian Institute may hold its 2027 budget until the new CEO starts.'

export function summaryPointOf(state: Finding['state'] = 'new'): Finding {
  return {
    id: 'f1000000-0000-4000-8000-000000000004',
    kind: 'recommend',
    recommend_kind: 'other',
    state,
    action_id: null,
    project_id: null,
    deal_name: null,
    owner: null,
    due_on: null,
    due_reason: null,
    field_label: null,
    to_value: null,
    ask_owner: false,
    what: SUMMARY_POINT,
    why: 'It matters for the pipeline, and the summary is where the team reads it.',
    quote: 'Their budget may wait for the new CEO.',
    said_by: 'Jo Sample',
    said_at_seconds: 2700,
    said_at_words: '45:00',
    button: 'Add to the minutes',
    done_words: 'Added to the summary',
  }
}

/** The minutes a send leaves: the keys sent, and the failed ones with why. */
export function sentResult(
  minutes: Minutes,
  sent: readonly string[],
  failed: Record<string, string> = {},
  words = 'Sent: 2 tasks, 1 change and a note on 2 deals in HubSpot, and 3 emails to the team.',
): SendResult {
  const states: Record<string, { state: 'sent' | 'failed'; error?: string | null }> = {}
  for (const key of sent) states[key] = { state: 'sent' }
  for (const [key, error] of Object.entries(failed)) states[key] = { state: 'failed', error }
  return {
    words,
    sent: sent.length,
    failed: Object.entries(failed).map(([key, why]) => ({ key, words: why })),
    minutes: withStates(minutes, states),
  }
}

export interface ServeMinutes {
  minutes?: Minutes
  list?: MeetingList
  meeting?: (id: string) => Meeting
  send?: (keys: string[]) => Response
  /** May answer later: a promise of a Response. */
  summary?: (text: string | null) => Response | Promise<Response>
  /** New minutes are kept as the server's; a Response is sent as it is. May answer later. */
  transcript?: (call: Call) => Answer | Promise<Answer>
  /** May answer later, as the transcript may. */
  finding?: (id: string, move: string, call: Call) => Answer | Promise<Answer>
}

/** A write's answer: the minutes it leaves, or a Response of its own (a refusal). */
type Answer = Response | Minutes

/**
 * A fake server for Minutes' routes, for this person, and a client that knows them. A write's
 * answer comes from its handler, or the minutes as they are.
 */
export function serveMinutes(signIn: SignIn, given: ServeMinutes = {}) {
  let minutes = given.minutes ?? minutesOf()
  const list = given.list ?? meetingListOf()
  /** New minutes become the server's, so a read after the write sees them. */
  const keep = (answer: Answer): Response => {
    if (answer instanceof Response) return answer
    minutes = answer
    return Response.json(answer)
  }
  const answers: Record<string, unknown> = {
    '/api/v1/auth/me': () =>
      Response.json({
        auth_required: true,
        user: signIn.state === 'signed_in' ? signIn.user : null,
        session: null,
      }),
    [API]: list,
    [MINUTES_API]: () => Response.json(minutes),
    [`${API}/${MEETING_ID}`]: () => Response.json((given.meeting ?? meetingOf)(MEETING_ID)),
    [`${API}/${EARLIER_ID}`]: () => Response.json((given.meeting ?? meetingOf)(EARLIER_ID)),
    [`${API}/${MEETING_ID}/send`]: (call: Call) => {
      const keys = (call.body as { keys: string[] }).keys
      if (given.send) return given.send(keys)
      const result = sentResult(minutes, keys)
      minutes = result.minutes
      return Response.json(result)
    },
    [`${API}/${MEETING_ID}/summary`]: (call: Call) => {
      const text = (call.body as { text: string | null }).text
      if (given.summary) return given.summary(text)
      // As the server keeps it: the summary's own points, then the ones added from the transcript.
      const own = text === null ? minutesOf().summary.lines : text.split('\n')
      const added = minutes.summary.added.filter((point) => !own.includes(point))
      minutes = {
        ...minutes,
        summary: {
          ...minutes.summary,
          lines: [...own, ...added],
          by: text === null ? 'ai' : 'you',
          can_go_back: text !== null,
        },
      }
      return Response.json(minutes)
    },
    // A promise is fine: the fake fetch waits for it.
    [`${API}/${MEETING_ID}/transcript`]: (call: Call) => {
      const answer = given.transcript ? given.transcript(call) : minutes
      return (answer instanceof Promise ? answer.then(keep) : keep(answer)) as Response
    },
  }
  for (const finding of [...findingsOf(), ...minutes.findings]) {
    for (const move of ['add', 'undo', 'not-now']) {
      answers[`${API}/${MEETING_ID}/findings/${finding.id}/${move}`] = (call: Call) => {
        const answer = given.finding ? given.finding(finding.id, move, call) : minutes
        return (answer instanceof Promise ? answer.then(keep) : keep(answer)) as Response
      }
    }
  }
  for (const each of [JO, SAM, CHRIS]) {
    answers[`${API}/${MEETING_ID}/emails/${each.id}`] = previewOf(each)
  }
  const calls = mockApi(answers)
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return {
    calls,
    queryClient,
    /** The minutes as the server has them now. */
    now: () => minutes,
    set: (next: Minutes) => {
      minutes = next
    },
  }
}

/** The writes sent to a path ending this way. */
export function writesTo(calls: readonly Call[], end: string): Call[] {
  return calls.filter((call) => call.method !== 'GET' && call.path.endsWith(end))
}
