/**
 * Key projects, made up for the tests and the browser check (`scripts/strategy-projects.js`): the
 * day before the meeting on Tue 22 Dec 2026, with 18 projects, 14 in Business development and 4 in
 * Client relations, 4 to talk about first and 6 changed since the last meeting on 15 Dec. Every
 * total is the sum of its rows, as the server's are. Made-up companies and people only. Only tests
 * and the browser check load it.
 */
import type {
  StrategyCard,
  StrategyDeal,
  StrategyGroupKey,
  StrategyHandover,
  StrategyMeetingSettings,
  StrategyMinutesPeople,
  StrategyNews,
  StrategyProject,
  StrategyProjectActions,
  StrategyProjectMeeting,
  StrategyProjectMeetings,
  StrategyProjectPanel,
  StrategyProjects,
  StrategyRep,
  StrategySectionKey,
  StrategyWinPlan,
} from '@/api/hooks/strategy-projects'
import type { Action } from '../actions/queries'

/** Monday 21 Dec 2026, the day before the meeting, in Melbourne. */
export const LIST_TODAY = '2026-12-21'
/** The last meeting. */
export const LAST_MEETING_ON = '2026-12-15'

export const JO: StrategyRep = {
  account_id: 'a0000000-0000-4000-8000-000000000001',
  name: 'Jo Sample',
}
export const SAM: StrategyRep = {
  account_id: 'a0000000-0000-4000-8000-000000000002',
  name: 'Sam Sample',
}
export const ALEX: StrategyRep = {
  account_id: 'a0000000-0000-4000-8000-000000000003',
  name: 'Alex Sample',
}
export const KIM: StrategyRep = {
  account_id: 'a0000000-0000-4000-8000-000000000004',
  name: 'Kim Sample',
}

export const SECTION_NAMES: Record<StrategySectionKey, string> = {
  bd_now: 'To handover/strategy this quarter',
  bd_next: 'To handover/strategy next quarter',
  bd_focus: 'Focus follow-up projects',
  cr_now: 'To contract this quarter',
  cr_next: 'To contract next quarter',
}

const GROUP_NAMES: Record<StrategyGroupKey, string> = {
  bd: 'Business development',
  cr: 'Client relations',
}

const GROUP_SECTIONS: Record<StrategyGroupKey, StrategySectionKey[]> = {
  bd: ['bd_now', 'bd_next', 'bd_focus'],
  cr: ['cr_now', 'cr_next'],
}

/** A project's id from its number: "p0000000-…-000000000007". */
export function projectId(number: number): string {
  return `b0000000-0000-4000-8000-${String(number).padStart(12, '0')}`
}

/** One project: Northwind's new head office, Jo's, this quarter. Each test changes what it needs. */
export function strategyProject(change: Partial<StrategyProject> = {}): StrategyProject {
  return {
    id: projectId(1),
    hubspot_deal_id: '9001',
    deal_name: 'Head office over two levels',
    company_name: 'Northwind Traders',
    location: 'Melbourne',
    stage: 'Proposal',
    group: 'bd',
    section: 'bd_now',
    focus: false,
    amount_cents: 420_000_000,
    strategy_on: '2026-12-29',
    close_on: '2027-03-12',
    date_kind: 'strategy',
    date_on: '2026-12-29',
    date_passed: false,
    date_moves: 0,
    date_moved: false,
    after_next_quarter: false,
    rating: 4,
    status: 'The board meets on 18 Dec to pick between two buildings.',
    status_on: '2026-12-10',
    my_draft: false,
    ready: true,
    bd_rep: JO,
    cr_rep: null,
    mine: true,
    can_change: true,
    next_action: {
      what: 'Call the CFO after the board meets',
      due_on: '2026-12-23',
      owner: JO,
      late: false,
      source: 'action',
    },
    new: false,
    talk_first: false,
    value_change_cents: null,
    changes: [],
    in_the_news: false,
    in_copy: true,
    hubspot_url: 'https://app.hubspot.com/contacts/1/deal/9001',
    version: 1,
    ...change,
  }
}

interface Seed {
  company: string
  project: string
  place: string
  section: StrategySectionKey
  dollars: number | null
  rep: StrategyRep
  cr?: StrategyRep
  extra?: Partial<StrategyProject>
}

/** The list's 18, in the server's order: section by section, the biggest first. */
const SEEDS: Seed[] = [
  {
    company: 'Northwind Traders',
    project: 'Head office over two levels',
    place: 'Melbourne',
    section: 'bd_now',
    dollars: 4_200_000,
    rep: JO,
    extra: {
      talk_first: true,
      date_moves: 2,
      date_moved: true,
      my_draft: true,
      changes: [
        {
          kind: 'strategy_on',
          from_on: '2026-12-12',
          to_on: '2026-12-29',
          from_cents: null,
          to_cents: null,
          from_section: null,
          to_section: null,
        },
      ],
    },
  },
  {
    company: 'Sample Legal',
    project: 'Move to 120 Collins St',
    place: 'Melbourne',
    section: 'bd_now',
    dollars: 2_100_000,
    rep: SAM,
    extra: {
      new: true,
      changes: [
        {
          kind: 'new',
          from_on: null,
          to_on: null,
          from_cents: null,
          to_cents: null,
          from_section: null,
          to_section: null,
        },
      ],
    },
  },
  {
    company: 'Acme Software',
    project: 'Refit of level 9',
    place: 'Sydney',
    section: 'bd_now',
    dollars: 1_900_000,
    rep: ALEX,
    extra: {
      talk_first: true,
      date_passed: true,
      strategy_on: '2026-12-09',
      date_on: '2026-12-09',
      next_action: {
        what: 'Send the revised plans',
        due_on: '2026-12-11',
        owner: ALEX,
        late: true,
        source: 'action',
      },
    },
  },
  {
    company: 'Contoso Freight',
    project: 'Warehouse offices',
    place: 'Brisbane',
    section: 'bd_now',
    dollars: 1_500_000,
    rep: JO,
    extra: {
      value_change_cents: 40_000_000,
      changes: [
        {
          kind: 'value',
          from_cents: 110_000_000,
          to_cents: 150_000_000,
          from_on: null,
          to_on: null,
          from_section: null,
          to_section: null,
        },
      ],
    },
  },
  {
    company: 'Fabrikam Health',
    project: 'Clinic fit-out',
    place: 'Perth',
    section: 'bd_now',
    dollars: 1_200_000,
    rep: SAM,
  },
  {
    company: 'Sample Energy',
    project: 'Project office',
    place: 'Adelaide',
    section: 'bd_now',
    dollars: 800_000,
    rep: KIM,
  },
  {
    company: 'Northwind Partners',
    project: 'Boardroom and reception',
    place: 'Melbourne',
    section: 'bd_now',
    dollars: null,
    rep: ALEX,
    extra: { rating: null },
  },
  {
    company: 'Acme Foods',
    project: 'Head office for 300',
    place: 'Sydney',
    section: 'bd_next',
    dollars: 3_100_000,
    rep: JO,
    extra: {
      new: true,
      in_the_news: true,
      changes: [
        {
          kind: 'new',
          from_on: null,
          to_on: null,
          from_cents: null,
          to_cents: null,
          from_section: null,
          to_section: null,
        },
      ],
    },
  },
  {
    company: 'Sample Insurance',
    project: 'Two floors at Southbank',
    place: 'Melbourne',
    section: 'bd_next',
    dollars: 2_400_000,
    rep: SAM,
  },
  {
    company: 'Contoso Data',
    project: 'Data hall offices',
    place: 'Melbourne',
    section: 'bd_next',
    dollars: 900_000,
    rep: KIM,
    extra: { after_next_quarter: true, strategy_on: '2027-05-04', date_on: '2027-05-04' },
  },
  {
    company: 'Fabrikam Legal',
    project: 'Library and meeting rooms',
    place: 'Perth',
    section: 'bd_next',
    dollars: 600_000,
    rep: ALEX,
  },
  {
    company: 'Northwind Group',
    project: 'Workplace strategy',
    place: 'Sydney',
    section: 'bd_focus',
    dollars: 5_000_000,
    rep: JO,
    extra: { focus: true },
  },
  {
    company: 'Sample Retail',
    project: 'Store support office',
    place: 'Brisbane',
    section: 'bd_focus',
    dollars: 1_100_000,
    rep: SAM,
    extra: { focus: true },
  },
  {
    company: 'Acme Health',
    project: 'Research floor',
    place: 'Melbourne',
    section: 'bd_focus',
    dollars: 700_000,
    rep: KIM,
    extra: { focus: true },
  },
  {
    company: 'Contoso Media',
    project: 'Studio and offices',
    place: 'Sydney',
    section: 'cr_now',
    dollars: 2_600_000,
    rep: JO,
    cr: SAM,
    extra: {
      talk_first: true,
      value_change_cents: -30_000_000,
      changes: [
        {
          kind: 'value',
          from_cents: 290_000_000,
          to_cents: 260_000_000,
          from_on: null,
          to_on: null,
          from_section: null,
          to_section: null,
        },
      ],
    },
  },
  {
    company: 'Sample Studio',
    project: 'Ground floor refit',
    place: 'Melbourne',
    section: 'cr_now',
    dollars: 1_300_000,
    rep: KIM,
    cr: JO,
  },
  {
    company: 'Northwind Freight',
    project: 'Depot offices',
    place: 'Adelaide',
    section: 'cr_next',
    dollars: 2_000_000,
    rep: ALEX,
    cr: KIM,
    extra: {
      talk_first: true,
      changes: [
        {
          kind: 'section',
          from_section: 'cr_now',
          to_section: 'cr_next',
          from_cents: null,
          to_cents: null,
          from_on: null,
          to_on: null,
        },
      ],
    },
  },
  {
    company: 'Fabrikam Systems',
    project: 'Level 3 and 4',
    place: 'Sydney',
    section: 'cr_next',
    dollars: 1_400_000,
    rep: SAM,
    cr: ALEX,
  },
]

/** The seeds as projects, numbered from 1, with `me` as the signed-in person. */
function seeded(seeds: readonly Seed[], me: StrategyRep, start = 1): StrategyProject[] {
  return seeds.map((seed, index) => {
    const group: StrategyGroupKey = seed.section.startsWith('cr') ? 'cr' : 'bd'
    const owner = group === 'cr' ? (seed.cr ?? null) : seed.rep
    const mine = owner?.account_id === me.account_id
    const number = start + index
    const close =
      group === 'cr' ? (seed.section === 'cr_now' ? '2026-12-30' : '2027-02-26') : '2027-03-12'
    return strategyProject({
      id: projectId(number),
      hubspot_deal_id: String(9000 + number),
      hubspot_url: `https://app.hubspot.com/contacts/1/deal/${String(9000 + number)}`,
      company_name: seed.company,
      deal_name: seed.project,
      location: seed.place,
      group,
      section: seed.section,
      amount_cents: seed.dollars === null ? null : seed.dollars * 100,
      bd_rep: seed.rep,
      cr_rep: group === 'cr' ? (seed.cr ?? null) : null,
      date_kind: group === 'cr' ? 'close' : 'strategy',
      strategy_on: group === 'cr' ? null : seed.section === 'bd_now' ? '2026-12-29' : '2027-02-17',
      close_on: close,
      date_on: group === 'cr' ? close : seed.section === 'bd_now' ? '2026-12-29' : '2027-02-17',
      status:
        number % 5 === 0
          ? null
          : 'Waiting on their board to approve the budget, then the brief goes to three builders.',
      status_on: number % 5 === 0 ? null : '2026-12-10',
      mine,
      can_change: mine,
      next_action: {
        what: 'Walk through the test fit with their COO',
        due_on: '2026-12-23',
        owner: owner ?? seed.rep,
        late: false,
        source: 'update',
      },
      ...seed.extra,
    })
  })
}

/** The four cards, in order. Jo's first. AI's questions are on for two of them. */
function cardsOf(projects: readonly StrategyProject[]): StrategyCard[] {
  const card = (
    company: string,
    reasons: StrategyCard['reasons'],
    ask: StrategyRep | null,
    question: string | null,
  ): StrategyCard | null => {
    const project = projects.find((one) => one.company_name === company)
    if (!project) return null
    return {
      project_id: project.id,
      company_name: project.company_name,
      deal_name: project.deal_name,
      group: project.group,
      section: project.section,
      reasons,
      ask,
      question,
      // Its company in HubSpot, as `/companies/<key>` has it, and no status update yet.
      company_key: `7${project.hubspot_deal_id.slice(1)}`,
      update_version: 0,
    }
  }
  return [
    card(
      'Northwind Traders',
      [
        {
          kind: 'moved',
          words: 'Strategy date moved 2 times.',
          source: 'Contour HQ: strategy date was 5 Dec, then 12 Dec, now 29 Dec',
        },
      ],
      JO,
      'Has the board signed off the budget?',
    ),
    card(
      'Acme Software',
      [
        {
          kind: 'date_passed',
          words: 'Strategy date passed 12 days ago.',
          source: 'Contour HQ: strategy date 9 Dec',
        },
        {
          kind: 'late_action',
          words: 'Its next action is 10 days late.',
          source: 'Meeting of 1 Dec: action due 11 Dec, still open',
        },
      ],
      ALEX,
      'Is the strategy still going ahead this year?',
    ),
    card(
      'Contoso Media',
      [
        {
          kind: 'quiet',
          words: 'No calls, emails or meetings for 24 days.',
          source: 'HubSpot: last activity on 27 Nov',
        },
      ],
      null,
      null,
    ),
    card(
      'Northwind Freight',
      [
        {
          kind: 'no_next_action',
          words: 'No next action.',
          source: 'Contour HQ and HubSpot: no next action or next step',
        },
      ],
      null,
      null,
    ),
  ].filter((one): one is StrategyCard => one !== null)
}

export interface ListOptions {
  /** The projects, else the 18. */
  projects?: StrategyProject[]
  /** Who is looking: Jo, unless another. */
  me?: StrategyRep
  change?: Partial<StrategyProjects>
}

/** The list as `GET /strategy-meeting/projects` gives it. */
export function keyProjects({
  projects,
  me = JO,
  change = {},
}: ListOptions = {}): StrategyProjects {
  const all = projects ?? seeded(SEEDS, me)
  const sum = (rows: readonly StrategyProject[]) =>
    rows.reduce((total, row) => total + (row.amount_cents ?? 0), 0)
  const noValue = (rows: readonly StrategyProject[]) =>
    rows.filter((row) => row.amount_cents === null).length
  const groups = (['bd', 'cr'] as const).map((key) => {
    const sections = GROUP_SECTIONS[key].map((sectionKey) => {
      const rows = all.filter((project) => project.section === sectionKey)
      return {
        key: sectionKey,
        name: SECTION_NAMES[sectionKey],
        quarter: sectionKey.endsWith('now')
          ? ('this' as const)
          : sectionKey.endsWith('next')
            ? ('next' as const)
            : null,
        count: rows.length,
        total_cents: sum(rows),
        no_value: noValue(rows),
        projects: rows,
      }
    })
    const rows = all.filter((project) => project.group === key)
    return {
      key,
      name: GROUP_NAMES[key],
      count: rows.length,
      total_cents: sum(rows),
      no_value: noValue(rows),
      sections,
    }
  })
  const now = all.filter((project) => project.section === 'bd_now' || project.section === 'cr_now')
  const next = all.filter(
    (project) => project.section === 'bd_next' || project.section === 'cr_next',
  )
  const changed = all.filter((project) => project.changes.length > 0)
  return {
    today: LIST_TODAY,
    meeting_on: '2026-12-22',
    // 9:00 am in Melbourne (AEDT, UTC+11).
    meeting_at: '2026-12-21T22:00:00Z',
    this_quarter: {
      first_day: '2026-10-01',
      last_day: '2026-12-31',
      words: 'Oct to Dec 2026',
      count: now.length,
      total_cents: sum(now),
      no_value: noValue(now),
      change_cents: 262_000_000,
    },
    next_quarter: {
      first_day: '2027-01-01',
      last_day: '2027-03-31',
      words: 'Jan to Mar 2027',
      count: next.length,
      total_cents: sum(next),
      no_value: noValue(next),
      change_cents: null,
    },
    groups,
    cards: projects ? [] : cardsOf(all),
    changes: {
      since_on: LAST_MEETING_ON,
      projects: changed.length,
      new: 2,
      taken_off: 0,
      values_up: 1,
      values_down: 1,
      dates_moved: 1,
      sections_moved: 1,
      words: '2 new, 1 value up, 1 value down, 1 date moved and 1 moved section.',
      dropped: [],
    },
    count: all.length,
    // A fresh copy: three hours ago.
    copied_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    not_shown: { count: 2, as_of: new Date(Date.now() - 3 * 3_600_000).toISOString() },
    can_run: true,
    moved_times: 2,
    // Part 6 (lane L): no monthly check yet, and AI's realistic total switched off.
    list_check: null,
    realistic_total: null,
    ...change,
  }
}

/** A long list for the speed check: `count` projects across the five sections (choice 39). */
export function longList(count: number, me: StrategyRep = JO): StrategyProjects {
  const seeds: Seed[] = Array.from({ length: count }, (_, index) => {
    const seed = SEEDS[index % SEEDS.length] ?? SEEDS[0]
    if (!seed) throw new Error('no seed')
    const round = Math.floor(index / SEEDS.length)
    return {
      ...seed,
      company: round === 0 ? seed.company : `${seed.company} ${String(round + 1)}`,
      dollars: seed.dollars === null ? null : seed.dollars + round * 10_000,
    }
  })
  return keyProjects({ projects: seeded(seeds, me), me })
}

/** The list with nothing on it: the first visit. */
export function emptyList(change: Partial<StrategyProjects> = {}): StrategyProjects {
  return keyProjects({ projects: [], change: { changes: null, ...change } })
}

/** A project's panel. */
export function projectPanel(
  project: StrategyProject,
  change: Partial<StrategyProjectPanel> = {},
): StrategyProjectPanel {
  return {
    project,
    group_name: GROUP_NAMES[project.group],
    section_name: SECTION_NAMES[project.section],
    card: null,
    since_on: LAST_MEETING_ON,
    description: 'Taking an extra floor and refurbishing the one they have.',
    sources: [
      { fact: 'value', where: 'hubspot', words: "From HubSpot's Amount." },
      { fact: 'close_on', where: 'hubspot', words: "From HubSpot's Close Date." },
      { fact: 'strategy_on', where: 'contour', words: 'Kept in Contour HQ.' },
      { fact: 'rating', where: 'contour', words: 'Kept in Contour HQ.' },
      { fact: 'group', where: 'contour', words: 'Kept in Contour HQ.' },
      { fact: 'focus', where: 'contour', words: 'Kept in Contour HQ.' },
      { fact: 'status', where: 'hubspot', words: "From HubSpot's Sales Meeting Notes." },
      {
        fact: 'next_action',
        where: 'contour',
        words:
          "From an open action from a meeting, else the last status update, else HubSpot's next step.",
      },
      { fact: 'bd_rep', where: 'hubspot', words: "From HubSpot's Deal Owner." },
      { fact: 'location', where: 'hubspot', words: "From the company's city in HubSpot." },
    ],
    history: [
      {
        at: '2026-12-15T23:10:00Z',
        field: 'rating',
        from_value: '3',
        to_value: '4',
        via: 'hand',
        by: { id: SAM.account_id ?? '', name: SAM.name },
      },
      {
        at: '2026-11-24T22:00:00Z',
        field: 'added',
        from_value: null,
        to_value: null,
        via: 'set_up',
        by: { id: SAM.account_id ?? '', name: SAM.name },
      },
    ],
    action_count: 3,
    meeting_count: 2,
    ...change,
  }
}

/** The meetings a project's past names, the newest first: 15 Dec, 8 Dec, 1 Dec and so on back. */
const MEETING_IDS = Array.from(
  { length: 12 },
  (_, index) => `0a9c0000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
) as [string, ...string[]]
const MEETING_DAYS = [
  '2026-12-15',
  '2026-12-08',
  '2026-12-01',
  '2026-11-24',
  '2026-11-17',
  '2026-11-10',
  '2026-11-03',
  '2026-10-27',
  '2026-10-20',
  '2026-10-13',
  '2026-10-06',
  '2026-09-29',
]

/** A project's number, from its id's last digits. */
function numberOf(id: string): number {
  return Number(id.slice(-4))
}

/** An action's id from its project and its place: "ac700000-…-000100000002". */
export function projectActionId(project: string, place: number): string {
  return `ac700000-0000-4000-8000-${String(numberOf(project)).padStart(4, '0')}${String(place).padStart(8, '0')}`
}

/** One action of a project, as the Actions page's row has it. Each test changes what it needs. */
export function projectAction(
  project: StrategyProject,
  place: number,
  change: Partial<Action> = {},
): Action {
  const name = project.company_name ?? project.deal_name
  return {
    id: projectActionId(project.id, place),
    what: 'Send the fee proposal',
    can_change: project.can_change,
    company: project.company_name,
    project: project.deal_name,
    project_id: project.id,
    hubspot_deal_id: project.hubspot_deal_id,
    due_on: '2026-12-23',
    done_at: null,
    done_by: null,
    from_words: `${name} · from the 15 Dec meeting`,
    group: 'this_week',
    head_start: null,
    looks_done: null,
    mark: { kind: 'this_week', words: 'Wed 23 Dec' },
    meeting_id: MEETING_IDS[0],
    meeting_on: LAST_MEETING_ON,
    mine: project.mine,
    on_time: null,
    owner: {
      id: project.bd_rep?.account_id ?? JO.account_id ?? '',
      name: project.bd_rep?.name ?? JO.name,
    },
    replaced_by: null,
    status: 'open',
    task: 'sent',
    task_words: null,
    ...change,
  }
}

/**
 * A project's actions from every meeting, as its panel's Actions tab reads them: a late one on
 * top, one due this week, then one done. `items` replaces them.
 */
export function projectActions(
  project: StrategyProject,
  items?: readonly Action[],
): StrategyProjectActions {
  const rows = items ?? [
    projectAction(project, 1, {
      what: 'Call the CFO about the new strategy date',
      due_on: '2026-12-18',
      group: 'late',
      mark: { kind: 'late', words: 'Late · due Fri 18 Dec' },
    }),
    projectAction(project, 2),
    projectAction(project, 3, {
      what: 'Book the site walk',
      status: 'done',
      group: 'done',
      due_on: '2026-12-11',
      done_at: '2026-12-10T03:00:00Z',
      done_by: { id: SAM.account_id ?? '', name: SAM.name },
      on_time: true,
      mark: { kind: 'done', words: 'Done · in HubSpot' },
      meeting_id: MEETING_IDS[1] ?? MEETING_IDS[0],
      meeting_on: '2026-12-08',
      from_words: `${project.company_name ?? project.deal_name} · from the 8 Dec meeting`,
    }),
  ]
  const open = rows.filter((row) => row.status === 'open')
  return {
    project: {
      id: project.id,
      hubspot_deal_id: project.hubspot_deal_id,
      deal_name: project.deal_name,
      company_name: project.company_name,
      on_list: true,
    },
    today: LIST_TODAY,
    items: [...rows],
    total: rows.length,
    open: open.length,
    late: open.filter((row) => row.group === 'late').length,
    done: rows.length - open.length,
    limit: 100,
    offset: 0,
  }
}

/** One meeting, as far as it was about a project: a note, an action agreed and a change agreed. */
export function projectMeeting(
  project: StrategyProject,
  place: number,
  change: Partial<StrategyProjectMeeting> = {},
): StrategyProjectMeeting {
  const day = MEETING_DAYS[place] ?? '2026-09-22'
  return {
    meeting_id: MEETING_IDS[place] ?? MEETING_IDS[0],
    meeting_on: day,
    state: 'ended',
    minutes_sent_at: `${day}T05:00:00Z`,
    notes: [
      {
        id: `0a9c1000-0000-4000-8000-${String(place + 1).padStart(12, '0')}`,
        body:
          place === 0
            ? 'The board picks between two buildings on 18 Dec. We are on both shortlists.'
            : `Still waiting on their board (meeting ${String(place + 1)}).`,
        author: { id: SAM.account_id ?? '', name: SAM.name },
        created_at: `${day}T02:10:00Z`,
      },
    ],
    actions:
      place === 0
        ? [
            {
              id: projectActionId(project.id, 1),
              what: 'Call the CFO about the new strategy date',
              owner: { id: JO.account_id ?? '', name: JO.name },
              due_on: '2026-12-18',
              status: 'open',
              late: true,
            },
          ]
        : [],
    changes:
      place === 0
        ? [
            {
              id: '0a9c2000-0000-4000-8000-000000000001',
              kind: 'deal',
              field: 'close_date',
              field_label: 'Close date',
              from_value: 'Fri 12 Feb 2027',
              to_value: 'Fri 12 Mar 2027',
              action_what: null,
              where: 'hubspot',
            },
          ]
        : [],
    ...change,
  }
}

/**
 * A project's meetings as its panel's Meetings tab reads them, the newest first: `count` in all,
 * and the newest `limit` of them in this answer.
 */
export function projectMeetings(
  project: StrategyProject,
  count = 2,
  limit = 50,
): StrategyProjectMeetings {
  const all = Array.from({ length: count }, (_, place) => projectMeeting(project, place))
  return {
    project: {
      id: project.id,
      hubspot_deal_id: project.hubspot_deal_id,
      deal_name: project.deal_name,
      company_name: project.company_name,
      on_list: true,
    },
    today: LIST_TODAY,
    items: all.slice(0, limit),
    total: count,
    limit,
    offset: 0,
  }
}

/** Northwind's Research report, as the win plan's sources and Research's button name it. */
export const NORTHWIND_REPORT = 'c0000000-0000-4000-8000-000000000001'

/**
 * A win plan written by AI (T6-1): its three lines from the Research report, a call and the news,
 * and two questions. Each test changes what it needs, like its `state` and `words`.
 */
export function winPlan(change: Partial<StrategyWinPlan> = {}): StrategyWinPlan {
  return {
    state: 'ready',
    words: null,
    lines: [
      {
        kind: 'who_decides',
        label: 'Who decides',
        text: 'Their CFO signs off, then the board approves the budget in February.',
        source: 'Research report, 3 Dec',
        source_kind: 'report',
        source_url: null,
      },
      {
        kind: 'what_to_pitch',
        label: 'What to pitch',
        text: 'A fit-out in two stages, so the second floor can wait for the board.',
        source: 'Call with their CFO on 2 Dec',
        source_kind: 'call',
        source_url: 'https://app.hubspot.com/contacts/1234/record/0-48/5551',
      },
      {
        kind: 'main_risk',
        label: 'Main risk',
        text: 'Another builder already did their Sydney office.',
        source: 'News: example.com, 14 Dec',
        source_kind: 'news',
        source_url: 'https://example.com/northwind-docklands',
      },
    ],
    questions: [
      'Has the board set a date to approve the budget?',
      'Who else are they talking to for the fit-out?',
    ],
    ai_written: true,
    made_at: '2026-12-20T19:30:00Z',
    research: {
      company_name: 'Northwind Traders',
      city: 'Melbourne',
      domain: 'northwind.example.com',
      hubspot_id: '1234',
      report_id: NORTHWIND_REPORT,
      report_on: '2026-12-03',
    },
    can_research: true,
    ...change,
  }
}

const NO_WIN_PLAN_WORDS: Record<Exclude<StrategyWinPlan['state'], 'ready'>, string> = {
  no_report: 'No Research report yet.',
  waiting: "AI writes the win plan each morning. This one isn't written yet.",
  failed: "AI couldn't write the win plan this time. It tries again tomorrow morning.",
  off: "The win plan isn't written by AI yet: it is switched off. An admin can switch it on in Admin, Settings.",
  unavailable: "The Research report couldn't be read just now. Try again in a moment.",
}

/** No win plan, and why in the server's words, with the company to research (no report yet). */
export function noWinPlan(
  state: Exclude<StrategyWinPlan['state'], 'ready'>,
  change: Partial<StrategyWinPlan> = {},
): StrategyWinPlan {
  const research = winPlan().research
  return winPlan({
    state,
    words: NO_WIN_PLAN_WORDS[state],
    lines: [],
    questions: [],
    ai_written: false,
    made_at: null,
    research: research ? { ...research, report_id: null, report_on: null } : null,
    ...change,
  })
}

/**
 * A handover note (T6-2), written by AI when the project moved from BD to CR on 2 Dec. Each test
 * changes what it needs: an edit, or who may edit. Being written: `handoverWriting()`.
 */
export function handoverNote(change: Partial<StrategyHandover> = {}): StrategyHandover {
  return {
    state: 'ready',
    who: 'Their COO runs the move. Their office manager books the site visits.',
    promised: "A test fit by 20 Jan, and the builders' prices before the board meets.",
    watch: 'Their lease ends in June, so the dates are tight.',
    line: 'Written by AI when Jo handed it to Sam on 2 Dec.',
    ai_written: true,
    ai_writing: false,
    edited: false,
    edited_by: null,
    edited_at: null,
    moved_on: '2026-12-02',
    can_edit: true,
    version: 3,
    ...change,
  }
}

/**
 * A handover note being written, a few seconds after the move (T6-2): by AI (`ai_writing`), or as
 * code's own draft from its history while AI's handover note is off. The server's words for each.
 */
export function handoverWriting(
  byAi = true,
  change: Partial<StrategyHandover> = {},
): StrategyHandover {
  return handoverNote({
    state: 'writing',
    who: '',
    promised: '',
    watch: '',
    ai_written: false,
    ai_writing: byAi,
    line: byAi
      ? 'AI is writing the handover note.'
      : 'The handover note is being drafted from its history.',
    ...change,
  })
}

/** News that matters at a project's company (T6-4): two items, newest first. */
export function projectNews(change: Partial<StrategyNews> = {}): StrategyNews {
  return {
    items: [
      {
        kind: 'lease',
        kind_label: 'Lease',
        what: 'Northwind Traders signed a lease for two floors in Docklands.',
        why_it_matters: 'A new lease often comes with a fit-out.',
        happened_on: '2026-12-14',
        url: 'https://example.com/northwind-docklands',
        site: 'example.com',
      },
      {
        kind: 'hiring',
        kind_label: 'Hiring',
        what: 'Northwind Traders is hiring 40 people in Melbourne.',
        why_it_matters: 'More people soon need more room.',
        happened_on: '2026-12-09',
        url: 'https://news.example.org/northwind-hiring',
        site: 'news.example.org',
      },
    ],
    searched_at: '2026-12-20T19:30:00Z',
    ai_written: true,
    ...change,
  }
}

/** Set up Key projects' suggested list: open deals of A$2M or more. */
export function suggestedDeals(): {
  min_value_cents: number
  more: boolean
  deals: StrategyDeal[]
} {
  const deal = (
    id: string,
    company: string,
    name: string,
    dollars: number,
    group: StrategyGroupKey,
    takenOff: string | null = null,
  ): StrategyDeal => ({
    hubspot_deal_id: id,
    deal_name: name,
    company_name: company,
    amount_cents: dollars * 100,
    close_on: '2027-03-31',
    pipeline: group === 'bd' ? 'Whales Pipeline' : 'Sales Pipeline',
    stage: 'Proposal',
    owner: 'Jo Sample',
    group,
    taken_off_on: takenOff,
  })
  return {
    min_value_cents: 200_000_000,
    more: true,
    deals: [
      deal('9101', 'Northwind Traders', 'Head office over two levels', 4_200_000, 'bd'),
      deal('9102', 'Sample Insurance', 'Two floors at Southbank', 2_400_000, 'bd'),
      deal('9103', 'Contoso Media', 'Studio and offices', 2_600_000, 'cr'),
      deal('9104', 'Acme Foods', 'Head office for 300', 2_200_000, 'bd', '2026-11-03'),
    ],
  }
}

/**
 * A longer suggested list, in all three value bands (20 Dec 2026): A$10M or more (2 deals, A$30M),
 * A$5M to A$10M (4, A$27M, one of exactly A$5M) and A$2M to A$5M (6, A$18.2M, with Acme Foods
 * taken off). Some deal names start with their company, as HubSpot's often do.
 */
export function manySuggestedDeals(): ReturnType<typeof suggestedDeals> {
  const few = suggestedDeals()
  const [northwind, sample, contoso, acme] = few.deals
  const deal = (
    id: string,
    company: string,
    name: string,
    dollars: number,
    group: StrategyGroupKey,
  ): StrategyDeal => ({
    ...few.deals[0],
    hubspot_deal_id: id,
    company_name: company,
    deal_name: name,
    amount_cents: dollars * 100,
    pipeline: group === 'bd' ? 'Whales Pipeline' : 'Sales Pipeline',
    group,
  })
  return {
    min_value_cents: few.min_value_cents,
    more: false,
    deals: [
      deal('9201', 'Fabrikam Health', 'Fabrikam Health - New head office', 18_000_000, 'bd'),
      deal('9202', 'Tailspin Toys', 'Campus fit-out', 12_000_000, 'cr'),
      deal('9203', 'Woodgrove Bank', 'Three floors at Barangaroo', 9_000_000, 'bd'),
      deal('9204', 'Litware', 'Litware: Melbourne office', 7_000_000, 'bd'),
      deal('9205', 'Proseware', 'Studio and offices', 6_000_000, 'cr'),
      deal('9206', 'Coho Winery', 'Head office', 5_000_000, 'bd'),
      northwind,
      deal('9207', 'Alpine Ski House', 'Alpine Ski House', 4_000_000, 'bd'),
      deal('9208', 'Fourth Coffee', 'Fourth Coffee - Roastery offices', 2_800_000, 'bd'),
      contoso,
      sample,
      acme,
    ],
  }
}

/** The meeting's settings, as `GET /strategy-meeting/settings` gives them. */
/** On the team, with a Contour address, but on no key project: only the team's list offers them. */
export const PAT = { id: 'a0000000-0000-4000-8000-000000000009', name: 'Pat Sample' }

/** Who can get the minutes (`GET /strategy-meeting/settings/people`): the team, by name. */
export function minutesPeople(): StrategyMinutesPeople {
  const team = [ALEX, JO, KIM, SAM].map((rep) => ({ id: rep.account_id ?? '', name: rep.name }))
  return {
    people: [...team, PAT]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((person) => ({
        ...person,
        email: `${person.name.toLowerCase().replace(' ', '.')}@example.test`,
      })),
  }
}

export function meetingSettings(
  change: Partial<StrategyMeetingSettings> = {},
): StrategyMeetingSettings {
  return {
    day: 'tuesday',
    time: '09:00',
    every: 'weekly',
    time_zone: 'Australia/Melbourne',
    next_meeting_on: '2026-12-22',
    next_meeting_at: '2026-12-21T22:00:00Z',
    remind: true,
    minutes_to: [{ id: KIM.account_id ?? '', name: KIM.name }],
    saved_to: "The status update is saved to HubSpot's Sales Meeting Notes.",
    can_change: true,
    ...change,
  }
}
