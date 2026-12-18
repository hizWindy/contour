/**
 * A made-up meeting for the meeting screen's tests and its browser check
 * (`scripts/strategy-meeting.js`): Tuesday 22 Dec 2026, started at 9:00 am in Melbourne, with 18
 * key projects after Last meeting's actions, so 19 steps. Plain data, with no test helper in it,
 * so the browser check can load it too. Made-up names only (Jo Sample, Northwind).
 */
import type {
  AgreedChange,
  Meeting,
  MeetingAction,
  MeetingItem,
  MeetingNote,
  MeetingNow,
  Person,
  Section,
} from './api'

/** 9:30 am on the meeting's day, in Melbourne (AEDT, UTC+11): half an hour in. */
export const IN_THE_MEETING = '2026-12-21T22:30:00Z'
export const MEETING_ON = '2026-12-22'
export const MEETING_ID = '6f0c1d2e-3a4b-4c5d-8e6f-000000000022'

function person(id: number, name: string): Person {
  return { id: `00000000-0000-4000-8000-0000000000${String(id).padStart(2, '0')}`, name }
}

export const JO = person(1, 'Jo Sample')
export const SAM = person(2, 'Sam Sample')
export const CHRIS = person(3, 'Chris Sample')
export const PRIYA = person(4, 'Priya Sample')
export const MIA = person(5, 'Mia Sample')
export const TOM = person(6, 'Tom Sample')
export const TEAM: Person[] = [JO, SAM, CHRIS, PRIYA, MIA, TOM]

function projectId(step: number): string {
  return `11111111-0000-4000-8000-0000000001${String(step).padStart(2, '0')}`
}

interface ItemPlan {
  company: string
  deal: string
  section: Section
  dollars: number | null
  closeOn: string | null
  strategyOn?: string | null
  rating: number | null
  status: string | null
  next?: string | null
  nextOn?: string | null
  rep: Person | null
  crRep?: string | null
  flags?: string[]
  ready?: boolean
  /** Where it is, as Key projects has it. */
  place?: string
  news?: boolean
  /** Since the meeting on 15 Dec. */
  changes?: MeetingItem['changes']
}

/** A change since the last meeting, as the server sends it. */
function change(
  kind: MeetingItem['changes'][number]['kind'],
  more: Partial<MeetingItem['changes'][number]> = {},
) {
  return {
    kind,
    from_cents: null,
    to_cents: null,
    from_on: null,
    to_on: null,
    from_section: null,
    to_section: null,
    ...more,
  }
}

/** The list, in the meeting's order: talked about first, then each section. */
const PLAN: ItemPlan[] = [
  {
    company: 'Northwind Logistics',
    deal: 'New head office, 2 floors',
    section: 'bd_now',
    dollars: 2_400_000,
    closeOn: '2027-01-29',
    strategyOn: '2026-12-10',
    rating: 4,
    status:
      'The board meets on 14 Jan. Their CFO wants a cost plan before then, and the lease ends in June.',
    next: 'Call the CFO after the board meets',
    nextOn: '2026-12-18',
    rep: JO,
    flags: ['Strategy date passed 12 days ago.'],
    place: 'Melbourne',
    changes: [
      change('value', { from_cents: 200_000_000, to_cents: 240_000_000 }),
      change('strategy_on', { from_on: '2026-12-03', to_on: '2026-12-10' }),
    ],
  },
  {
    company: 'Contoso Freight',
    deal: 'Warehouse offices refit',
    section: 'cr_now',
    dollars: 860_000,
    closeOn: '2027-02-12',
    rating: 3,
    status: 'Waiting on their landlord to agree the make good.',
    next: 'Send the revised programme',
    nextOn: '2027-01-08',
    rep: SAM,
    crRep: 'Sam Sample',
    flags: ['No calls, emails or meetings for 35 days.'],
    ready: false,
  },
  {
    company: 'Harbourside Partners',
    deal: 'Level 12 fit-out',
    section: 'bd_now',
    dollars: 1_950_000,
    closeOn: '2027-03-12',
    strategyOn: '2027-01-15',
    rating: 4,
    status: 'Test fit agreed. They want two options for the reception.',
    next: 'Send the test fit',
    nextOn: '2027-01-08',
    rep: CHRIS,
    place: 'Sydney',
    news: true,
  },
  {
    company: 'Example Health',
    deal: 'Clinic and admin floors',
    section: 'bd_now',
    dollars: 3_100_000,
    closeOn: '2027-03-26',
    strategyOn: '2027-02-05',
    rating: 5,
    status: 'Board approved the budget. Tender opens in February.',
    rep: PRIYA,
    changes: [change('new')],
  },
  {
    company: 'Sample Partners',
    deal: 'Move to a new building',
    section: 'bd_now',
    dollars: 850_000,
    closeOn: '2027-03-19',
    rating: 2,
    status: null,
    rep: MIA,
    ready: false,
  },
  ...[
    ['Fabrikam Legal', 'Two floors in the city', 1_200_000],
    ['Tailspin Example Toys', 'Showroom and offices', 640_000],
    ['Woodgrove Sample Bank', 'Branch head office', 4_800_000],
  ].map(([company, deal, dollars]): ItemPlan => ({
    company: String(company),
    deal: String(deal),
    section: 'bd_now',
    dollars: Number(dollars),
    closeOn: '2027-03-31',
    rating: 3,
    status: 'On track for the strategy date.',
    rep: TOM,
  })),
  ...[
    ['Adventure Works Cycles', 'Head office move', 1_700_000],
    ['Litware Sample Labs', 'Lab offices', 950_000],
    ['Proseware Example', 'Level 4 refresh', 420_000],
    ['Lucerne Publishing', 'New studio', 780_000],
  ].map(([company, deal, dollars]): ItemPlan => ({
    company: String(company),
    deal: String(deal),
    section: 'bd_next',
    dollars: Number(dollars),
    closeOn: '2027-05-28',
    rating: 3,
    status: 'Early talks. The brief comes in March.',
    rep: SAM,
  })),
  ...[
    ['Margie’s Travel', 'Flagship store offices', 380_000],
    ['Blue Yonder Airlines', 'Crew base', 2_200_000],
  ].map(([company, deal, dollars]): ItemPlan => ({
    company: String(company),
    deal: String(deal),
    section: 'bd_focus',
    dollars: Number(dollars),
    closeOn: null,
    rating: null,
    status: 'Follow up after the holidays.',
    rep: JO,
  })),
  ...[
    ['Coho Winery', 'Cellar door offices', 560_000],
    ['Alpine Ski House', 'Head office', 1_100_000],
  ].map(([company, deal, dollars]): ItemPlan => ({
    company: String(company),
    deal: String(deal),
    section: 'cr_now',
    dollars: Number(dollars),
    closeOn: '2027-02-26',
    rating: 4,
    status: 'Contract with their lawyers.',
    rep: null,
    crRep: 'Priya Sample',
  })),
  ...[
    ['Wide World Importers', 'Distribution offices', 730_000],
    ['Fourth Coffee', 'Roastery offices', 290_000],
  ].map(([company, deal, dollars]): ItemPlan => ({
    company: String(company),
    deal: String(deal),
    section: 'cr_next',
    dollars: Number(dollars),
    closeOn: '2027-05-14',
    rating: 3,
    status: 'Contract terms agreed in principle.',
    rep: null,
    crRep: 'Chris Sample',
  })),
]

export function meetingItem(plan: ItemPlan, step: number): MeetingItem {
  return {
    project_id: projectId(step),
    step,
    group: plan.flags && plan.flags.length > 0 ? 'first' : plan.section,
    section: plan.section,
    deal_name: plan.deal,
    company_name: plan.company,
    hubspot_deal_id: String(9000 + step),
    amount_cents: plan.dollars === null ? null : plan.dollars * 100,
    close_on: plan.closeOn,
    strategy_on: plan.strategyOn ?? null,
    rating: plan.rating,
    status_text: plan.status,
    next_action: plan.next ?? null,
    next_action_on: plan.nextOn ?? null,
    next_action_late: plan.nextOn !== undefined && plan.nextOn !== null && plan.nextOn < MEETING_ON,
    owner: plan.rep,
    owner_name: plan.rep?.name ?? null,
    cr_rep_name: plan.crRep ?? null,
    flags: plan.flags ?? [],
    ready: plan.ready ?? true,
    discussed: false,
    nothing_to_discuss: false,
    open_actions: [],
    location: plan.place ?? null,
    in_the_news: plan.news ?? false,
    // As the server works them out from the changes.
    new: (plan.changes ?? []).some((one) => one.kind === 'new'),
    value_change_cents: valueChange(plan.changes ?? []),
    changes: plan.changes ?? [],
  }
}

/** The value's change, when the changes have one with both values. */
function valueChange(changes: MeetingItem['changes']): number | null {
  const value = changes.find((one) => one.kind === 'value')
  return value?.from_cents != null && value.to_cents != null
    ? value.to_cents - value.from_cents
    : null
}

export const ITEMS: MeetingItem[] = PLAN.map((plan, index) => meetingItem(plan, index + 1))

/** The project at a step (1 is the first project). */
export function itemAt(step: number): MeetingItem {
  const item = ITEMS[step - 1]
  if (!item) throw new Error(`No project at step ${String(step)}`)
  return item
}

export function action(change: Partial<MeetingAction> = {}): MeetingAction {
  return {
    id: '22222222-0000-4000-8000-000000000001',
    meeting_id: '6f0c1d2e-3a4b-4c5d-8e6f-000000000015',
    project_id: itemAt(3).project_id,
    deal_name: 'Level 12 fit-out',
    what: 'Send the test fit',
    owner: CHRIS,
    due_on: '2026-12-18',
    status: 'open',
    late: false,
    in_hubspot: true,
    replaces: null,
    can_remove: false,
    ...change,
  }
}

/** What the last meeting, on Tue 15 Dec, agreed: 5 of 7 done. */
const LAST_PLAN: [string, Person, MeetingAction['status'], string][] = [
  ['Send Northwind the cost plan', JO, 'done', '2026-12-18'],
  ['Book the site visit at Harbourside', CHRIS, 'done', '2026-12-17'],
  ['Ask Example Health for the tender dates', PRIYA, 'done', '2026-12-16'],
  ['Chase the landlord at Contoso Freight', SAM, 'open', '2026-12-19'],
  ['Update the Sample Partners value', MIA, 'done', '2026-12-16'],
  ['Draft the Woodgrove proposal', TOM, 'open', '2027-01-08'],
  ['Close the old Fabrikam task', TOM, 'done', '2026-12-16'],
]

const LAST_ACTIONS: MeetingAction[] = LAST_PLAN.map(([what, owner, status, dueOn], index) =>
  action({
    id: `22222222-0000-4000-8000-0000000002${String(index).padStart(2, '0')}`,
    what,
    owner,
    status,
    due_on: dueOn,
    late: status === 'open' && dueOn < MEETING_ON,
    deal_name: null,
  }),
)

const GROUP_TITLES = {
  last: "Last meeting's actions",
  first: 'Talk about these first',
  bd_now: 'BD this quarter',
  bd_next: 'BD next quarter',
  bd_focus: 'BD focus follow-up',
  cr_now: 'CR contract this quarter',
  cr_next: 'CR contract next quarter',
} as const

function groupsOf(items: MeetingItem[], lastTotal: number): Meeting['groups'] {
  const groups: Meeting['groups'] = [
    { key: 'last', title: GROUP_TITLES.last, first_step: 0, count: lastTotal },
  ]
  for (const item of items) {
    const top = groups.at(-1)
    if (top && top.key === item.group) top.count += 1
    else
      groups.push({
        key: item.group,
        title: GROUP_TITLES[item.group],
        first_step: item.step,
        count: 1,
      })
  }
  return groups
}

/** BD this quarter at the start: what counts in it, in cents. */
function totalOf(items: MeetingItem[], cr: boolean): number {
  return items
    .filter((item) => (cr ? item.section === 'cr_now' : item.section === 'bd_now'))
    .reduce((sum, item) => sum + (item.amount_cents ?? 0), 0)
}

export function meeting(change: Partial<Meeting> = {}): Meeting {
  const items = change.items ?? ITEMS
  const last = change.last ?? {
    meeting_on: '2026-12-15',
    words: 'Agreed on Tue 15 Dec · 5 of 7 done',
    done: 5,
    total: 7,
    actions: LAST_ACTIONS,
  }
  const actions = change.actions ?? []
  const discussed = items.filter((item) => item.discussed).length
  return {
    id: MEETING_ID,
    meeting_on: MEETING_ON,
    state: 'open',
    chair: JO,
    started_at: '2026-12-21T22:00:00Z',
    ended_at: null,
    started_words: 'Started 9:00 am',
    at_step: 0,
    steps: items.length + 1,
    step_words: `1 of ${String(items.length + 1)}`,
    version: 1,
    can_run: true,
    ai_on: true,
    voice_tool: 'browser_model',
    came: [],
    team: TEAM,
    last,
    groups: groupsOf(items, last.total),
    items,
    notes: [],
    actions,
    changes: [],
    so_far: {
      projects: items.length,
      discussed,
      nothing_to_discuss: items.filter((item) => item.nothing_to_discuss).length,
      actions: actions.length,
      changes: (change.changes ?? []).length,
      words: `${String(discussed)} of ${String(items.length)} discussed · ${String(actions.length)} ${actions.length === 1 ? 'action' : 'actions'}`,
      bd_now_cents: totalOf(items, false),
      bd_now_start_cents: totalOf(items, false),
      cr_now_cents: totalOf(items, true),
      cr_now_start_cents: totalOf(items, true),
      hubspot_words: 'Nothing goes to HubSpot until you check the minutes and send.',
    },
    ...change,
  }
}

/** The meeting half way: on Example Health, 3 discussed, 1 with nothing to discuss, 3 actions and a value changed. */
export function meetingUnderWay(): Meeting {
  const items = ITEMS.map((item) =>
    item.step < 4 || item.step === 5
      ? { ...item, discussed: item.step !== 5, nothing_to_discuss: item.step === 5 }
      : item,
  )
  const actions = [
    action({
      id: '22222222-0000-4000-8000-000000000301',
      meeting_id: MEETING_ID,
      project_id: itemAt(1).project_id,
      deal_name: 'New head office, 2 floors',
      what: 'Send the cost plan to the CFO',
      owner: JO,
      due_on: '2027-01-08',
      in_hubspot: false,
      can_remove: true,
    }),
    action({
      id: '22222222-0000-4000-8000-000000000302',
      meeting_id: MEETING_ID,
      project_id: itemAt(2).project_id,
      deal_name: 'Warehouse offices refit',
      what: 'Call the landlord about the make good',
      owner: SAM,
      due_on: '2026-12-23',
      in_hubspot: false,
      can_remove: true,
    }),
    action({
      id: '22222222-0000-4000-8000-000000000303',
      meeting_id: MEETING_ID,
      project_id: itemAt(3).project_id,
      deal_name: 'Level 12 fit-out',
      what: 'Send two reception options',
      owner: CHRIS,
      due_on: '2027-01-15',
      in_hubspot: false,
      can_remove: true,
    }),
  ]
  const changes: AgreedChange[] = [
    {
      id: '33333333-0000-4000-8000-000000000001',
      kind: 'deal',
      project_id: itemAt(3).project_id,
      deal_name: 'Level 12 fit-out',
      field: 'amount',
      field_label: 'Value',
      from_value: 'A$1,950,000',
      to_value: 'A$2,350,000',
      action_id: null,
      action_what: null,
      where: 'hubspot',
      can_remove: true,
    },
  ]
  const base = meeting({ items, actions, changes })
  return {
    ...base,
    at_step: 4,
    step_words: '5 of 19',
    so_far: {
      ...base.so_far,
      words: '3 of 18 discussed · 3 actions',
      bd_now_cents: base.so_far.bd_now_start_cents + 40_000_000,
    },
  }
}

/** A note AI read, on a project: an action and a HubSpot change, to Add both or leave. */
export function heardNote(change: Partial<MeetingNote> = {}): MeetingNote {
  const project = change.project_id ?? itemAt(3).project_id
  return {
    id: '44444444-0000-4000-8000-000000000001',
    client_key: 'n-test-1',
    project_id: project,
    author: JO,
    body: 'Chris sends two reception options by the 15th, and the value goes up to 2.35 million',
    created_at: IN_THE_MEETING,
    ai_state: 'done',
    ai_words: null,
    actions: [
      {
        key: 'a1',
        state: 'new',
        project_id: project,
        what: 'Send two reception options',
        owner: CHRIS,
        owner_heard: null,
        ask_owner: false,
        due_on: '2027-01-15',
        due_reason: null,
        replaces: null,
        action_id: null,
      },
    ],
    changes: [
      {
        key: 'c1',
        state: 'new',
        kind: 'deal',
        project_id: project,
        field: 'amount',
        field_label: 'Value',
        from_value: 'A$1,950,000',
        to_value: 'A$2,350,000',
        action_id: null,
        action_what: null,
        change_id: null,
      },
    ],
    already_open: [],
    dropped: 0,
    ...change,
  }
}

/** A note where AI isn't sure who owns the action: the card asks, and never guesses. */
export function unsureNote(change: Partial<MeetingNote> = {}): MeetingNote {
  const note = heardNote(change)
  const first = note.actions[0]
  return {
    ...note,
    id: '44444444-0000-4000-8000-000000000002',
    client_key: 'n-test-2',
    body: 'Jay sends the layout by Friday',
    actions: first
      ? [{ ...first, what: 'Send the layout', owner: null, owner_heard: 'Jay', ask_owner: true }]
      : [],
    changes: [],
    ...change,
  }
}

/** A note kept as it is: AI is off. */
export function keptNote(change: Partial<MeetingNote> = {}): MeetingNote {
  return {
    ...heardNote(change),
    id: '44444444-0000-4000-8000-000000000003',
    client_key: 'n-test-3',
    body: 'Jo sends the layout by Friday',
    ai_state: 'kept',
    ai_words: 'AI is off, so this note is kept as it is. Add any action by hand.',
    actions: [],
    changes: [],
    ...change,
  }
}

/** Where things stand: no meeting running, and I may start one. */
export function noMeeting(canRun = true): MeetingNow {
  return { meeting: null, can_run: canRun }
}
