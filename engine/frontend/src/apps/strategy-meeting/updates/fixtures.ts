/**
 * Status updates, made up, for the tests and the browser check (`scripts/strategy-updates.js`):
 * the day before the meeting (Monday 21 Dec 2026 in Melbourne; the meeting is Tuesday 22 Dec at
 * 9:00 am). Sam Sample is signed in and owns 4 key projects: 2 drafts to check and 2 already up to
 * date. Jo Sample hasn't started. Made-up names only, and no vitest here, so the browser check can
 * load it too. Each test changes what it needs.
 */
import type {
  StrategyPerson,
  StrategySavePreview,
  StrategySaveResult,
  StrategyTeam,
  StrategyTeamRow,
  StrategyUpdate,
  StrategyUpdateCount,
  StrategyUpdateEdit,
  StrategyUpdatePlace,
  StrategyUpdates,
} from '@/api/hooks/strategy-updates'

/** Monday 21 Dec 2026, the day before the meeting, in Melbourne. */
export const DAY_BEFORE = '2026-12-21'
/** 4:12 pm that day, in Melbourne (AEDT, UTC+11). */
export const DAY_BEFORE_AT = '2026-12-21T05:12:00Z'
export const MEETING_DAY = '2026-12-22'
/** 9:00 am on the meeting's day, in Melbourne. */
export const MEETING_AT = '2026-12-21T22:00:00Z'

/** The person signed in, as the app's sample user (`test/fake-auth.ts`). */
export const SAM: StrategyPerson = {
  id: '11111111-2222-3333-4444-555555555555',
  name: 'Sam Sample',
}
export const JO: StrategyPerson = { id: '22222222-3333-4444-5555-666666666601', name: 'Jo Sample' }
export const PAT: StrategyPerson = {
  id: '22222222-3333-4444-5555-666666666602',
  name: 'Pat Sample',
}
export const LEE: StrategyPerson = {
  id: '22222222-3333-4444-5555-666666666603',
  name: 'Lee Sample',
}

export const NORTHWIND = '33333333-4444-5555-6666-777777777701'
export const CONTOSO = '33333333-4444-5555-6666-777777777702'
export const FABRIKAM = '33333333-4444-5555-6666-777777777703'
export const TAILSPIN = '33333333-4444-5555-6666-777777777704'

export const NORTHWIND_DRAFT =
  'Met their CFO on 14 Dec. They want a test fit for Level 12 before their board meets in February.'
export const NORTHWIND_NOW = 'Waiting on their lease advice.'
export const CONTOSO_DRAFT =
  'Contract terms went to their legal team on 15 Dec. They answer by Friday.'
export const CONTOSO_NOW = 'Final contract terms with their legal team.'

/** Where each part of a save goes: the status and the next action to HubSpot, the rest kept here. */
export function places(statusIn: 'hubspot' | 'contour' = 'hubspot'): StrategyUpdatePlace[] {
  return [
    {
      field: 'status',
      label: 'Status update',
      where: statusIn,
      hubspot_field: statusIn === 'hubspot' ? 'Strategy status' : null,
    },
    {
      field: 'next_action',
      label: 'Next action',
      where: statusIn,
      hubspot_field: statusIn === 'hubspot' ? 'Next step' : null,
    },
    { field: 'close_date', label: 'Contract by', where: 'hubspot', hubspot_field: 'Close date' },
    { field: 'amount', label: 'Amount', where: 'hubspot', hubspot_field: 'Amount' },
    { field: 'strategy_on', label: 'Strategy by', where: 'contour', hubspot_field: null },
    { field: 'rating', label: 'Rating', where: 'contour', hubspot_field: null },
    { field: 'list', label: 'Place on the list', where: 'contour', hubspot_field: null },
  ]
}

/** Northwind: BD, AI's draft from a call, and AI's fill of its empty Contract by. */
export function northwind(change: Partial<StrategyUpdate> = {}): StrategyUpdate {
  return {
    project_id: NORTHWIND,
    update_id: '44444444-5555-6666-7777-888888888801',
    version: 1,
    deal_id: '9001',
    deal_name: 'Level 12 fit-out',
    company_name: 'Northwind Traders',
    hubspot_url: null,
    group: 'bd',
    focus: false,
    section: 'bd_now',
    amount_cents: 125_000_000,
    close_on: null,
    strategy_on: '2027-02-26',
    rating: 4,
    owners: [SAM],
    ready: false,
    ready_reason: null,
    state: 'draft',
    error: null,
    choice: 'draft',
    draft: {
      text: NORTHWIND_DRAFT,
      by: 'ai',
      source: 'the call with their CFO on 14 Dec',
      next_action: { what: 'Send the Level 12 test fit', due_on: '2026-12-23', owner: SAM },
      note: null,
      made_at: '2026-12-20T19:00:00Z',
    },
    own_text: null,
    next_action: null,
    no_next_action: false,
    now: {
      text: NORTHWIND_NOW,
      next_action: 'Call their CFO',
      // In parts: the last save's day and person, as its words are that save's.
      action: { what: 'Call their CFO', due_on: '2027-01-08', owner: SAM },
      saved_at: '2026-12-09T23:00:00Z',
      where: 'hubspot',
    },
    fields: [
      {
        field: 'close_date',
        label: 'Contract by',
        source: 'ai',
        value_on: '2027-06-30',
        value_cents: null,
        value_int: null,
        value_text: null,
        value_flag: null,
        clears: false,
        why: 'from the 9 Dec meeting notes',
        fill: true,
        where: 'hubspot',
      },
    ],
    will_save: NORTHWIND_DRAFT,
    goes_to_hubspot: true,
    saved_at: null,
    saved_by: null,
    can_edit: true,
    ...change,
  }
}

/** Contoso: CR next quarter, AI's draft from a meeting, no fill. */
export function contoso(change: Partial<StrategyUpdate> = {}): StrategyUpdate {
  return northwind({
    project_id: CONTOSO,
    update_id: '44444444-5555-6666-7777-888888888802',
    deal_id: '9002',
    deal_name: 'Melbourne office move',
    company_name: 'Contoso Pharmaceuticals',
    group: 'cr',
    section: 'cr_next',
    amount_cents: 48_000_000,
    close_on: '2027-03-31',
    strategy_on: null,
    rating: 3,
    draft: {
      text: CONTOSO_DRAFT,
      by: 'ai',
      source: 'the meeting on 15 Dec',
      next_action: null,
      note: null,
      made_at: '2026-12-20T19:00:00Z',
    },
    now: {
      text: CONTOSO_NOW,
      next_action: 'Follow up their legal team',
      // Changed in HubSpot since the last save: its words only.
      action: { what: 'Follow up their legal team', due_on: null, owner: null },
      saved_at: '2026-12-07T23:00:00Z',
      where: 'hubspot',
    },
    fields: [],
    will_save: CONTOSO_DRAFT,
    ...change,
  })
}

/** Fabrikam: nothing new since the update on 11 Dec, so it is ready. */
export function fabrikam(change: Partial<StrategyUpdate> = {}): StrategyUpdate {
  return northwind({
    project_id: FABRIKAM,
    update_id: null,
    version: 0,
    deal_name: 'Head office refit',
    company_name: 'Fabrikam',
    ready: true,
    ready_reason: 'nothing_new',
    draft: {
      text: 'Signed the head of agreement on 11 Dec. Nothing new in calls or meetings since 11 Dec.',
      by: 'code',
      source: null,
      next_action: null,
      note: null,
      made_at: null,
    },
    now: {
      text: 'Signed the head of agreement on 11 Dec.',
      next_action: null,
      action: null,
      saved_at: '2026-12-10T23:00:00Z',
      where: 'hubspot',
    },
    fields: [],
    will_save: 'Signed the head of agreement on 11 Dec.',
    ...change,
  })
}

/** Tailspin: saved today, 8:40 am, so it is ready. */
export function tailspin(change: Partial<StrategyUpdate> = {}): StrategyUpdate {
  return northwind({
    project_id: TAILSPIN,
    update_id: '44444444-5555-6666-7777-888888888804',
    version: 3,
    deal_name: 'Studio expansion',
    company_name: 'Tailspin Toys',
    ready: true,
    ready_reason: 'updated',
    state: 'saved',
    fields: [],
    saved_at: '2026-12-20T21:40:00Z',
    saved_by: SAM,
    ...change,
  })
}

/** My page: 4 key projects, 2 drafts to check. */
export function updatesPage(change: Partial<StrategyUpdates> = {}): StrategyUpdates {
  return {
    meeting_on: MEETING_DAY,
    meeting_at: MEETING_AT,
    person: SAM,
    is_me: true,
    can_save: true,
    ai_on: true,
    hubspot_ready: true,
    ready_words: 'Ready means updated, or nothing new since the last update.',
    places: places(),
    tiles: {
      projects: 18,
      ready: 11,
      not_started: [{ person: JO, total: 4, drafted: 4, reminded_today: false }],
      mine_up_to_date: [
        {
          project_id: FABRIKAM,
          deal_name: 'Head office refit',
          company_name: 'Fabrikam',
          reason: 'nothing_new',
          saved_at: '2026-12-10T23:00:00Z',
        },
        {
          project_id: TAILSPIN,
          deal_name: 'Studio expansion',
          company_name: 'Tailspin Toys',
          reason: 'updated',
          saved_at: '2026-12-20T21:40:00Z',
        },
      ],
    },
    items: [northwind(), contoso(), fabrikam(), tailspin()],
    ...change,
  }
}

function row(change: Partial<StrategyTeamRow> & Pick<StrategyTeamRow, 'person'>): StrategyTeamRow {
  return {
    role: 'BD rep',
    total: 3,
    ready: 3,
    mark: 'ready',
    last_saved_at: '2026-12-20T22:00:00Z',
    reminded_today: false,
    is_me: false,
    can_remind: false,
    projects: [],
    ...change,
  }
}

/** The team: me in progress, Jo not started, Pat and Lee ready. */
export function teamPage(change: Partial<StrategyTeam> = {}): StrategyTeam {
  return {
    meeting_on: MEETING_DAY,
    rows: [
      row({
        person: SAM,
        role: 'BD and CR rep',
        total: 4,
        ready: 2,
        mark: 'in_progress',
        last_saved_at: '2026-12-20T21:40:00Z',
        is_me: true,
        projects: [
          {
            project_id: NORTHWIND,
            deal_name: 'Level 12 fit-out',
            company_name: 'Northwind Traders',
            group: 'bd',
            focus: false,
            section: 'bd_now',
            status: NORTHWIND_NOW,
            saved_at: '2026-12-09T23:00:00Z',
            ready: false,
            ready_reason: null,
            state: 'draft_waiting',
          },
          {
            project_id: TAILSPIN,
            deal_name: 'Studio expansion',
            company_name: 'Tailspin Toys',
            group: 'bd',
            focus: false,
            section: 'bd_now',
            status: 'Design brief signed off.',
            saved_at: '2026-12-20T21:40:00Z',
            ready: true,
            ready_reason: 'updated',
            state: 'up_to_date',
          },
        ],
      }),
      row({
        person: JO,
        total: 4,
        ready: 0,
        mark: 'not_started',
        last_saved_at: '2026-12-09T23:00:00Z',
        can_remind: true,
        projects: [
          {
            project_id: '33333333-4444-5555-6666-777777777711',
            deal_name: 'New head office',
            company_name: 'Wide World Importers',
            group: 'bd',
            focus: true,
            section: 'bd_focus',
            status: 'Shortlisted two buildings.',
            saved_at: '2026-11-23T23:00:00Z',
            ready: false,
            ready_reason: null,
            state: 'draft_waiting',
          },
        ],
      }),
      row({ person: PAT, role: 'CR rep' }),
      row({ person: LEE, last_saved_at: null }),
    ],
    ...change,
  }
}

export function updatesCount(toCheck = 2): StrategyUpdateCount {
  return { meeting_on: MEETING_DAY, to_check: toCheck }
}

/** The check before a save: each card's HubSpot preview, and what it changes. */
export function previewOf(cards: readonly StrategyUpdate[]): StrategySavePreview {
  return {
    items: cards.map((card) => ({
      project_id: card.project_id,
      update_id: card.update_id ?? '44444444-5555-6666-7777-888888888899',
      version: card.version === 0 ? 1 : card.version,
      write_id: card.goes_to_hubspot ? `write-${card.project_id.slice(-2)}` : null,
      changes:
        card.choice === 'keep_old'
          ? []
          : [
              {
                field: 'status',
                label: 'Status update',
                where: card.now.where,
                before: card.now.text,
                after: card.will_save,
                written: true,
                reason: null,
                fill: false,
              },
            ],
      problem: null,
    })),
  }
}

/** The save's answer: each card saved, at 4:12 pm the day before. */
export function savedOf(cards: readonly StrategyUpdate[]): StrategySaveResult {
  return {
    items: cards.map((card) => ({
      project_id: card.project_id,
      saved: true,
      problem: null,
      card: {
        ...card,
        version: card.version + 1,
        state: 'saved',
        ready: true,
        ready_reason: 'updated',
        saved_at: DAY_BEFORE_AT,
        saved_by: SAM,
      },
    })),
  }
}

/** The page once these were saved: each one ready, and in the up-to-date tile. */
export function pageAfter(page: StrategyUpdates, saved: readonly string[]): StrategyUpdates {
  const items = page.items.map((card) =>
    saved.includes(card.project_id)
      ? {
          ...card,
          state: 'saved' as const,
          ready: true,
          ready_reason: 'updated' as const,
          saved_at: DAY_BEFORE_AT,
        }
      : card,
  )
  return {
    ...page,
    items,
    tiles: {
      ...page.tiles,
      ready: page.tiles.ready + saved.length,
      mine_up_to_date: [
        ...page.tiles.mine_up_to_date,
        ...items
          .filter((card) => saved.includes(card.project_id))
          .map((card) => ({
            project_id: card.project_id,
            deal_name: card.deal_name,
            company_name: card.company_name,
            reason: 'updated' as const,
            saved_at: DAY_BEFORE_AT,
          })),
      ],
    },
  }
}

const PEOPLE = [SAM, JO, PAT, LEE]

/** A change to one card, as the server would keep it: its words, its next action, its fills. */
export function applyEdit(card: StrategyUpdate, body: StrategyUpdateEdit): StrategyUpdate {
  const choice = body.choice ?? card.choice
  const ownText = body.own_text ?? card.own_text
  // "No next action" keeps none (T3-5); a next action sent, or null for the draft's, ends it.
  const none =
    body.no_next_action === true
      ? true
      : body.next_action !== undefined
        ? false
        : (card.no_next_action ?? false)
  const nextAction =
    body.no_next_action === true || body.next_action === null
      ? null
      : body.next_action === undefined
        ? card.next_action
        : {
            what: body.next_action.what,
            due_on: body.next_action.due_on ?? null,
            owner: PEOPLE.find((person) => person.id === body.next_action?.owner_id) ?? null,
          }
  const fields = card.fields.map((field) => {
    const fill = body.fills?.find((item) => item.field === field.field)
    return fill && field.source === 'ai' ? { ...field, fill: fill.fill } : field
  })
  const willSave =
    choice === 'keep_old'
      ? (card.now.text ?? '')
      : choice === 'own'
        ? (ownText ?? card.draft.text)
        : card.draft.text
  // A kept update still saves its fills and the person's changes (T3-5), so it goes to HubSpot when
  // one of them does. A status that changes goes there too, in these made-up places.
  const keptGoes = fields.some(
    (field) => field.where === 'hubspot' && (field.source === 'rep' || field.fill),
  )
  return {
    ...card,
    version: card.version + 1,
    choice,
    own_text: ownText,
    next_action: nextAction,
    no_next_action: none,
    fields,
    will_save: willSave,
    goes_to_hubspot:
      choice === 'keep_old' ? keptGoes : card.choice === 'keep_old' || card.goes_to_hubspot,
    state: card.state === 'not_saved' || card.state === 'saved' ? 'draft' : card.state,
    error: null,
  }
}
