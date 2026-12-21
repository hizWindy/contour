/**
 * Made-up deals for the Deals tab's tests (PLAN-V29 T5-5): three active deals for two made-up
 * owners, red, amber and green, in the server's order. Names are made up: Northwind, Sample
 * Logistics, Sample Foods, Sample Freight, Jo Sample and Sam Sample.
 *
 * Their dates count from the checks' day, 30 Nov 2026 (`checked_on`), as the list's words do
 * (PLAN-V31 T5-2). Newest first and red first give the same order here (red, amber, green), so a
 * deal's page keeps its place in either. A test that needs them apart moves a created date.
 *
 * - Red: created 3 days ago, closes in 15 days, 52 days in its stage (stuck), last contact 3
 *   months ago, and Call now.
 * - Amber: created 5 days ago, closes in 8 days, 12 days in its stage, and Set a next step.
 * - Green: created 4 weeks ago, no close date, no amount, and Open.
 * - Overdue (not in the default list): its close date passed 19 days ago, and Fix the close date.
 * - One contact (not in the default list): only one contact on the deal, and Add a contact.
 *
 * Each deal's flags are the checks' own, in their order, so a close date that passed is always
 * the `close_date_passed` flag, first, as the backend gives it.
 *
 * The reviews: `readyReview` in PLAN-V32's shape, `oldReview` as one saved before it, `newReview`
 * in PLAN-V40's (a verdict, its reasons, "Based on…", Doesn't match and Ask {owner}), and the
 * sample deal (`sampleDeal`, with `sampleReview`), a full page for the page's height check.
 *
 * PLAN-V40: every deal's page has the checks' version of the verdict (`checks_verdict`) and its
 * gaps (`gaps`: missing, not updated for a while and doesn't match, with Send to {owner}'s task),
 * each worked out as the server does, unless a test gives its own.
 */
import type {
  DealFillOut,
  DealOut,
  DealOwners,
  DealPage,
  DealReviewOut,
  DealRow,
  Schemas,
} from '@/api/types'

type ChecksVerdict = Schemas['ChecksVerdict']
type DealGap = Schemas['DealGap']
type DealGaps = Schemas['DealGaps']
type DealScores = Schemas['DealScores']
type StaleField = Schemas['StaleField']

export const JO = '77'
export const SAM = '88'

export const RED_ID = '501'
export const AMBER_ID = '502'
export const GREEN_ID = '503'
export const OVERDUE_ID = '504'
export const ONE_CONTACT_ID = '505'
export const REVIEW_ID = '60000000-0000-4000-8000-000000000001'
export const WRITE_ID = '70000000-0000-4000-8000-000000000001'

/** The checks' day: the list's dates in words count from it. */
export const CHECKED_ON = '2026-11-30'

export const RED: DealRow = {
  deal_id: RED_ID,
  name: 'Northwind fitout',
  company_key: '201',
  company_name: 'Northwind',
  pipeline: 'Sales Pipeline',
  stage: 'Qualified Deal',
  days_in_stage: 52,
  amount_aud: '450000.00',
  close_date: '2026-12-15',
  last_contact: '2026-08-28',
  rating: 'red',
  flags: 3,
  top_flag: {
    id: 'no_contact',
    words: 'No contact for 3 months',
    action: 'Call the main contact this week',
  },
  owner_id: JO,
  owner: 'Jo Sample',
  hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-3/501',
  created_in_hubspot: '2026-11-27',
  next_step: 'call_now',
  flag_ids: ['no_contact', 'stuck_in_stage', 'few_contacts'],
  stage_entered: '2026-10-09',
  // PLAN-V40 choice 19: both scores on the row, as `redScores` has them on the page.
  scores: { admin: { value: 50, band: 'fair' }, engagement: { value: 10, band: 'weak' } },
}

export const AMBER: DealRow = {
  ...RED,
  deal_id: AMBER_ID,
  name: 'Sample Logistics new office',
  company_key: '202',
  company_name: 'Sample Logistics',
  stage: 'Strategy Proposal Request',
  days_in_stage: 12,
  amount_aud: '180000.00',
  close_date: '2026-12-08',
  last_contact: '2026-11-20',
  rating: 'amber',
  flags: 1,
  top_flag: { id: 'no_next_step', words: 'No next step', action: 'Agree a next step and its date' },
  hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-3/502',
  created_in_hubspot: '2026-11-25',
  next_step: 'set_next_step',
  flag_ids: ['no_next_step'],
  stage_entered: '2026-11-18',
  // The lowest Admin score; Engagement can't be judged yet (no calls or meetings in our copy).
  scores: { admin: { value: 30, band: 'weak' }, engagement: { value: null, band: null } },
}

export const GREEN: DealRow = {
  ...RED,
  deal_id: GREEN_ID,
  name: 'Sample Foods refit',
  company_key: '203',
  company_name: 'Sample Foods',
  stage: 'Design Engagement',
  days_in_stage: 8,
  amount_aud: null,
  close_date: null,
  last_contact: '2026-11-27',
  rating: 'green',
  flags: 0,
  top_flag: null,
  owner_id: SAM,
  owner: 'Sam Sample',
  hubspot_url: null,
  created_in_hubspot: '2026-10-31',
  next_step: 'open',
  flag_ids: [],
  stage_entered: '2026-11-22',
  scores: { admin: { value: 90, band: 'strong' }, engagement: { value: 60, band: 'fair' } },
}

/**
 * A deal whose close date passed 19 days ago, its top flag: Reporting's Fix close dates finds it
 * (`flag=close_date_passed`). Not in the default list: a test adds it.
 */
export const OVERDUE: DealRow = {
  ...AMBER,
  deal_id: OVERDUE_ID,
  name: 'Sample Freight relocation',
  company_key: '204',
  company_name: 'Sample Freight',
  stage: 'Contract Sent',
  days_in_stage: 20,
  amount_aud: '95000.00',
  close_date: '2026-11-11',
  last_contact: '2026-11-24',
  top_flag: {
    id: 'close_date_passed',
    words: 'The close date passed 19 days ago',
    action: 'Agree a new close date with the client, then change it in HubSpot',
  },
  hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-3/504',
  created_in_hubspot: '2026-09-14',
  next_step: 'fix_close_date',
  flag_ids: ['close_date_passed'],
  stage_entered: '2026-11-10',
}

/**
 * A deal with one contact, its top flag: its next step is Add a contact, in HubSpot until Contour
 * has a flow for it (A8). Not in the default list: a test adds it.
 */
export const ONE_CONTACT: DealRow = {
  ...AMBER,
  deal_id: ONE_CONTACT_ID,
  name: 'Northwind second floor',
  company_key: '201',
  company_name: 'Northwind',
  stage: 'Design Engagement',
  days_in_stage: 6,
  amount_aud: '120000.00',
  close_date: '2027-02-26',
  last_contact: '2026-11-26',
  top_flag: {
    id: 'few_contacts',
    words: 'Only 1 contact on the deal',
    action: 'Add a second contact to the deal',
  },
  hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-3/505',
  created_in_hubspot: '2026-11-02',
  next_step: 'add_contact',
  flag_ids: ['few_contacts'],
  stage_entered: '2026-11-24',
}

/** Each rating group's count and open value, as the server adds them up (`groups_of`). */
export function groupsOf(rows: readonly DealRow[]): NonNullable<DealPage['groups']> {
  const total = (some: readonly DealRow[]) => {
    const cents = some.reduce(
      (sum, row) => sum + (row.amount_aud === null ? 0 : Math.round(Number(row.amount_aud) * 100)),
      0,
    )
    return { count: some.length, value_aud: (cents / 100).toFixed(2) }
  }
  return {
    all: total(rows),
    red: total(rows.filter((row) => row.rating === 'red')),
    amber: total(rows.filter((row) => row.rating === 'amber')),
    green: total(rows.filter((row) => row.rating === 'green')),
  }
}

export const OWNERS: DealOwners = {
  me: { owner_id: JO, name: 'Jo Sample', deals: 2, is_me: true },
  me_sentence: null,
  owners: [
    { owner_id: JO, name: 'Jo Sample', deals: 2, is_me: true },
    { owner_id: SAM, name: 'Sam Sample', deals: 1, is_me: false },
  ],
  everyone: 3,
}

/** A person whose account has no HubSpot owner: no Me. The sentence is the backend's own. */
export const NO_ME: DealOwners = {
  me: null,
  me_sentence:
    "Your account isn't linked to a HubSpot owner yet, so Me is empty. Everyone shows all active deals. An admin can link you in Admin, People.",
  owners: [
    { owner_id: JO, name: 'Jo Sample', deals: 2, is_me: false },
    { owner_id: SAM, name: 'Sam Sample', deals: 1, is_me: false },
  ],
  everyone: 3,
}

export function dealPage(changes: Partial<DealPage> = {}): DealPage {
  const items = changes.items ?? [RED, AMBER, GREEN]
  return {
    owner: 'me',
    owner_name: 'Jo Sample',
    sentence: null,
    items,
    total: items.length,
    counts: { red: 1, amber: 1, green: 1 },
    groups: groupsOf(items),
    limit: 50,
    offset: 0,
    checked_on: CHECKED_ON,
    ...changes,
  }
}

/** The call the reviews cite, as HubSpot records it. */
const CALL_URL = 'https://app.hubspot.com/contacts/1/record/0-48/9001'

/**
 * A review in PLAN-V32's shape (T2-2): This week and each step with its kind, a step's why, where
 * the deal stands, the questions for the next call, a missing field's line by its field, and the
 * checks' facts as their own kind, with who was on the call.
 */
export function readyReview(changes: Partial<DealReviewOut> = {}): DealReviewOut {
  return {
    id: REVIEW_ID,
    deal_id: RED_ID,
    status: 'ready',
    error: null,
    waiting_ahead: null,
    review: {
      this_week: {
        text: 'Call the CFO before the board meets on Friday.',
        sources: ['F3', 'C1'],
        kind: 'call',
        from_checks: false,
      },
      where_it_stands: [
        { text: 'The CFO wants two floors in the CBD by March.', sources: ['C1'] },
        { text: 'The board meets on Friday to sign off the budget.', sources: ['C1'] },
      ],
      next_steps: [
        {
          text: 'Book a site walk with the CFO.',
          sources: ['C1'],
          kind: 'task',
          why: 'The CFO asked to see the space on the 12 Nov call.',
        },
        { text: 'Send the revised floor plan.', sources: ['F5'], kind: 'email', why: null },
      ],
      ask_next: [
        { text: 'Has the board approved the budget yet?', sources: ['C1'] },
        { text: 'Who else signs off on the fit-out?', sources: ['F4'] },
      ],
      missing: [{ text: 'No call names a budget yet.', sources: ['C1'], field: 'amount' }],
      fills: [
        {
          field: 'second_contact_talked_to',
          label: 'Second contact talked to',
          value: 'Yes',
          source: 'C1',
          call_id: '9001',
          call_url: CALL_URL,
          called_on: '2026-11-12',
        },
      ],
      email: {
        subject: 'Northwind: the revised floor plan',
        subject_sources: ['F5'],
        lines: [
          { text: 'Hi, thanks for your time on the call last week.', sources: ['C1'] },
          { text: 'Here is the revised floor plan we talked about.', sources: ['F5'] },
          { text: 'Could we walk the site before the board meets?', sources: ['F3'] },
        ],
      },
      dropped: 1,
    },
    sources: [
      { id: 'F3', kind: 'checks', label: 'Deal checks', url: null, date: null, who: null },
      { id: 'F4', kind: 'deal', label: 'HubSpot: deal', url: null, date: null, who: null },
      { id: 'F5', kind: 'checks', label: 'Deal playbook', url: null, date: null, who: null },
      {
        id: 'C1',
        kind: 'call',
        label: 'HubSpot call, 12 Nov 2026',
        url: CALL_URL,
        date: '2026-11-12',
        who: 'Jo Sample with Dana Reid',
      },
    ],
    report_used: false,
    reused: false,
    created_at: '2026-11-30T01:00:00Z',
    finished_at: '2026-11-30T01:00:20Z',
    ...changes,
  }
}

/**
 * A review saved before PLAN-V32, as the server still sends it: no kinds, no why, no "Where it
 * stands" or questions, missing lines with no field, the checks' facts as the deal's, and no one
 * named on a call. It must still show (T2-2).
 */
export function oldReview(changes: Partial<DealReviewOut> = {}): DealReviewOut {
  return readyReview({
    review: {
      this_week: { text: 'Call the CFO before the board meets on Friday.', sources: ['F3', 'C1'] },
      next_steps: [
        { text: 'Book a site walk with the CFO.', sources: ['C1'] },
        { text: 'Send the revised floor plan.', sources: ['F5'] },
      ],
      missing: [{ text: 'No decision maker is tagged on the deal.', sources: ['F4'] }],
      fills: [],
      email: null,
      dropped: 0,
    },
    sources: [
      { id: 'F3', kind: 'deal', label: 'Deal checks', url: null, date: null },
      { id: 'F4', kind: 'deal', label: 'HubSpot: deal', url: null, date: null },
      { id: 'F5', kind: 'deal', label: 'Deal playbook', url: null, date: null },
      {
        id: 'C1',
        kind: 'call',
        label: 'Call with the CFO',
        url: CALL_URL,
        date: '2026-11-12',
      },
    ],
    ...changes,
  })
}

/**
 * The red deal's two scores (PLAN-V40 Part 1), as the server words them: half of its checklist
 * done (two empty must-haves and nothing booked ahead), and Engagement 10, Weak (one person reached,
 * nobody senior, no meeting, and no real contact for 3 months).
 */
export function redScores(): DealScores {
  return {
    admin: {
      value: 50,
      band: 'fair',
      got: 3,
      of: 6,
      note: null,
      lost: [
        {
          kind: 'missing',
          field: 'amount',
          label: 'Amount',
          detail: 'empty',
          words: 'Missing: amount',
          got: 0,
          of: 1,
        },
        {
          kind: 'missing',
          field: 'close_date',
          label: 'Close date',
          detail: 'empty',
          words: 'Missing: close date',
          got: 0,
          of: 1,
        },
        {
          kind: 'nothing_booked',
          field: 'next_activity',
          label: 'Next activity',
          detail: 'none ahead',
          words: 'Nothing booked ahead',
          got: 0,
          of: 1,
        },
      ],
    },
    engagement: {
      value: 10,
      band: 'weak',
      got: 10,
      of: 100,
      note: null,
      lost: [
        {
          kind: 'last_contact',
          field: null,
          label: 'Last real contact',
          detail: '3 months ago',
          words: 'The last real contact was 3 months ago',
          got: 0,
          of: 40,
        },
        {
          kind: 'meetings',
          field: null,
          label: 'Meetings, 90 days',
          detail: 'none',
          words: 'No meeting in 90 days',
          got: 0,
          of: 25,
        },
        {
          kind: 'people',
          field: null,
          label: 'People reached',
          detail: 'one person',
          words: 'Only one person reached in 90 days',
          got: 10,
          of: 20,
        },
        {
          kind: 'senior',
          field: null,
          label: 'A senior person',
          detail: 'none',
          words: 'No senior person reached in 90 days',
          got: 0,
          of: 15,
        },
      ],
    },
  }
}

/** The four fields' ages (PLAN-V40 T1-1), none stale: a deal with nothing "not updated". */
export function staleFields(
  changes: Partial<Record<StaleField['id'], Partial<StaleField>>> = {},
): StaleField[] {
  const base: StaleField[] = [
    {
      id: 'next_step',
      label: 'Next step',
      changed_on: null,
      days: null,
      limit_days: 30,
      stale: false,
    },
    {
      id: 'deal_overview',
      label: 'Deal overview',
      changed_on: '2026-11-02',
      days: 28,
      limit_days: 90,
      stale: false,
    },
    { id: 'amount', label: 'Amount', changed_on: null, days: null, limit_days: null, stale: false },
    {
      id: 'close_date',
      label: 'Close date',
      changed_on: null,
      days: null,
      limit_days: null,
      stale: false,
    },
  ]
  return base.map((field) => ({ ...field, ...changes[field.id] }))
}

/**
 * A review in PLAN-V40's form (T2-1): the verdict's sentence with its sources, 2 reasons, "Based
 * on…" (code's words), a field a call disagrees with (Doesn't match), and questions for the
 * owner's check-in (Ask {owner}). It has no Where it stands: the verdict takes its place.
 */
export function newReview(changes: Partial<DealReviewOut> = {}): DealReviewOut {
  const body = readyReview().review
  if (!body) throw new Error('The ready review has no body')
  return readyReview({
    review: {
      ...body,
      where_it_stands: [],
      verdict: {
        word: 'off_track',
        text: 'The CFO wants to move by March, but nobody has called since 12 Nov.',
        sources: ['C1', 'F3'],
        from_checks: false,
        thin: false,
      },
      reasons: [
        { text: 'The board meets on Friday to sign off the budget.', sources: ['C1'] },
        { text: 'No call or meeting is booked ahead.', sources: ['F3'] },
      ],
      based_on: 'Based on 1 call and HubSpot.',
      doesnt_match: [
        {
          field: 'deal_overview',
          label: 'Deal overview',
          text: 'HubSpot says two floors in the CBD. On the 12 Nov call the CFO said one floor is enough.',
          sources: ['C1'],
        },
      ],
      ask_owner: [
        { text: "What's stopping a call with the CFO this week?", sources: ['F3'] },
        { text: 'Has the CFO said who else signs off the fit-out?', sources: ['C1'] },
      ],
    },
    ...changes,
  })
}

/** The verdict's words for a thin deal, as code writes them (PLAN-V40 choice 10). */
export const THIN_WORDS = 'Not enough to judge: no calls, meetings or research in 90 days.'

const VERDICT_WORDS: Record<DealRow['rating'], ChecksVerdict['word']> = {
  green: 'on_track',
  amber: 'needs_a_look',
  red: 'off_track',
}

/**
 * The verdict from the deal's checks alone (PLAN-V40 choice 13), as the server makes it: the
 * rating's word, and the first 3 flags with words as reasons. A thin deal's has code's words.
 */
export function checksVerdictOf(
  out: Pick<DealOut, 'deal' | 'checks'>,
  thin = false,
): ChecksVerdict {
  return {
    word: VERDICT_WORDS[out.deal.rating],
    thin,
    text: thin ? THIN_WORDS : null,
    reasons: out.checks
      .filter((check) => check.state === 'flag' && check.words)
      .slice(0, 3)
      .map((check) => ({ id: check.id, text: check.words ?? '' })),
  }
}

/** A missing field's words, and the line with no gap, as the server words them (`gaps.py`). */
export const MISSING_WORDS = 'Empty. Needed at this stage.'
export const UP_TO_DATE = 'HubSpot is up to date.'
/** Send to {owner}'s due day: 2 working days after the checks' day, Monday 30 Nov. */
export const GAPS_DUE = '2026-12-02'

const GAP_TITLES: Record<DealGap['kind'], string> = {
  missing: 'Missing',
  not_updated: 'Not updated for a while',
  doesnt_match: "Doesn't match",
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function capital(words: string): string {
  return words.slice(0, 1).toUpperCase() + words.slice(1)
}

/** "Last changed 4 Aug, 3 months ago." or "Last changed 12 Oct, 49 days ago." (`gaps.py`). */
export function lastChangedWords(changedOn: string, days: number, today = CHECKED_ON): string {
  const [year, month, day] = changedOn.split('-')
  const when = `${String(Number(day))} ${MONTHS[Number(month) - 1] ?? ''}${year === today.slice(0, 4) ? '' : ` ${year ?? ''}`}`
  const ago =
    days < 90
      ? days <= 0
        ? 'today'
        : `${String(days)} day${days === 1 ? '' : 's'} ago`
      : `${String(Math.floor(days / 30))} months ago`
  return `Last changed ${when}, ${ago}.`
}

/** "HubSpot needs 4 fixes: next step, decision maker tagged, overview, close date." */
function gapsSentence(items: readonly DealGap[]): string {
  if (items.length === 0) return UP_TO_DATE
  const names = items.map((gap) => {
    const words = gap.label.toLowerCase()
    return words.startsWith('deal ') ? words.slice(5) : words
  })
  return `HubSpot needs ${String(items.length)} fix${items.length === 1 ? '' : 'es'}: ${names.join(', ')}.`
}

/** The task's words: one line a gap, under its group, the groups apart by a blank line. */
export function gapsBody(items: readonly DealGap[]): string {
  return (Object.keys(GAP_TITLES) as DealGap['kind'][])
    .map((kind) => {
      const lines = items
        .filter((gap) => gap.kind === kind)
        .map((gap) => `- ${gap.label}. ${gap.words}`)
      return lines.length > 0 ? [`${GAP_TITLES[kind]}:`, ...lines].join('\n') : ''
    })
    .filter((part) => part !== '')
    .join('\n\n')
}

/**
 * The deal's gaps (PLAN-V40 choices 17 and 18), as the server works them out (`gaps.py`): each
 * stage must-have that is empty (Missing, with `fill` when the ready review fills it), each filled
 * field older than its limit (Not updated for a while), then each field the ready review says a
 * call disagrees with (Doesn't match), each field once. Send to {owner}'s task is null with
 * nothing to fix, no owner, or for someone who may not send (a Viewer, no HubSpot user).
 */
export function gapsOf(
  out: DealOut,
  { maySend = true, waiting = null }: { maySend?: boolean; waiting?: string | null } = {},
): DealGaps {
  const body = out.review?.status === 'ready' ? out.review.review : null
  const fills = new Set((body?.fills ?? []).map((fill) => fill.field))
  const empty = new Set(out.missing.map((field) => field.id))
  const mismatches: DealGap[] = []
  for (const line of body?.doesnt_match ?? []) {
    if (empty.has(line.field) || mismatches.some((gap) => gap.field === line.field)) continue
    mismatches.push({
      kind: 'doesnt_match',
      field: line.field,
      label: capital(line.label),
      words: line.text,
      changed_on: null,
      days: null,
      sources: [...line.sources],
      fill: false,
    })
  }
  const named = new Set(mismatches.map((gap) => gap.field))
  const missing: DealGap[] = out.missing.map((field) => ({
    kind: 'missing',
    field: field.id,
    label: capital(field.label),
    words: MISSING_WORDS,
    changed_on: null,
    days: null,
    sources: [],
    fill: fills.has(field.id),
  }))
  const old: DealGap[] = (out.stale ?? []).flatMap((age) =>
    age.stale &&
    age.changed_on !== null &&
    age.days !== null &&
    !empty.has(age.id) &&
    !named.has(age.id)
      ? [
          {
            kind: 'not_updated' as const,
            field: age.id,
            label: capital(age.label),
            words: lastChangedWords(age.changed_on, age.days),
            changed_on: age.changed_on,
            days: age.days,
            sources: [],
            fill: false,
          },
        ]
      : [],
  )
  const items = [...missing, ...old, ...mismatches]
  const owner = out.deal.owner_id
  return {
    items,
    sentence: gapsSentence(items),
    task:
      items.length === 0 || owner === null || !maySend
        ? null
        : {
            owner_id: owner,
            owner: out.deal.owner ?? `HubSpot owner ${owner}`,
            subject: `Fix ${String(items.length)} thing${items.length === 1 ? '' : 's'} on ${out.deal.name} in HubSpot`,
            body: gapsBody(items),
            due: GAPS_DUE,
            can_write: waiting === null,
            waiting_for: waiting,
          },
  }
}

export function dealOut(row: DealRow = RED, changes: Partial<DealOut> = {}): DealOut {
  const out = dealOutOnly(row, changes)
  // Worked out from the checks and the fields, as the server does, unless the test gives its own
  // (or none).
  return {
    ...out,
    ...('checks_verdict' in changes ? {} : { checks_verdict: checksVerdictOf(out) }),
    ...('gaps' in changes ? {} : { gaps: gapsOf(out) }),
  }
}

function dealOutOnly(row: DealRow, changes: Partial<DealOut>): DealOut {
  return {
    deal: row,
    next_step: null,
    next_activity: null,
    stage_entered: '2026-10-09',
    contacts_count: 1,
    checked_on: '2026-11-30',
    // Lower case, as the backend sends Contour's own fields: the page shows it in sentence case
    fields: [{ id: 'deal_overview', label: 'deal overview', value: 'Two floors in the CBD.' }],
    contacts: null,
    checks: [
      {
        id: 'no_contact',
        state: 'flag',
        words: 'No contact for 3 months',
        action: 'Call the main contact this week',
      },
      { id: 'stuck_in_stage', state: 'flag', words: 'In one stage for 52 days', action: null },
      {
        id: 'senior_not_contacted',
        state: 'needs_contacts',
        words: 'Needs HubSpot contacts',
        action: null,
      },
      { id: 'no_next_step', state: 'clear', words: null, action: null },
      { id: 'close_date_passed', state: 'clear', words: null, action: null },
    ],
    missing: [
      { id: 'amount', label: 'amount' },
      { id: 'close_date', label: 'close date' },
    ],
    missing_words: 'Missing: amount, close date',
    next_steps: ['Confirm the budget holder', 'Book a site visit'],
    stage_listed: true,
    review: null,
    review_can_start: true,
    review_note: null,
    fills: null,
    position: 1,
    total: 3,
    previous: null,
    next: { deal_id: AMBER_ID, name: AMBER.name },
    // PLAN-V40: both scores, the four fields' ages, and whether the deal is the viewer's own.
    scores: redScores(),
    stale: staleFields(),
    mine: false,
    ...changes,
  }
}

export function fillsOut(changes: Partial<DealFillOut> = {}): DealFillOut {
  return {
    deal_id: RED_ID,
    review_id: REVIEW_ID,
    write_id: WRITE_ID,
    status: 'previewed',
    can_write: true,
    waiting_for: null,
    fills: [
      {
        field: 'second_contact_talked_to',
        label: 'Second contact talked to',
        value: 'Yes',
        source: 'C1',
        call_id: '9001',
        call_url: 'https://app.hubspot.com/contacts/1/record/0-48/9001',
        called_on: '2026-11-12',
        state: 'new',
        reason: null,
      },
    ],
    detail: null,
    hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-3/501',
    ...changes,
  }
}

/** The sample deal's own review. */
export const SAMPLE_REVIEW_ID = '60000000-0000-4000-8000-000000000002'
/** The research report its news comes from. */
export const SAMPLE_REPORT_ID = '80000000-0000-4000-8000-000000000001'

const DANA_CALL = 'https://app.hubspot.com/contacts/1/record/0-48/9101'
const TOM_CALL = 'https://app.hubspot.com/contacts/1/record/0-48/9102'

/**
 * The sample deal (PLAN-V32 T2-4): a full page, for the page's tests and its height check
 * (`scripts/deal-page.js`). Northwind Logistics, 38 days in its stage, A$1.2M, closing in 15 days
 * from the checks' day, Priya Nair's: 2 risks and 6 clear checks, 3 people, 2 missing fields, 3
 * signs since the last contact, and Claude's review with every part full. Since PLAN-V40, like the
 * plan's made-up page: Admin 70 · Fair and Engagement 35 · Weak, a deal overview not updated for
 * 3 months, and a review in the new form (the verdict, 3 reasons, Doesn't match and Ask Priya).
 */
export function sampleDeal(changes: Partial<DealOut> = {}): DealOut {
  const row: DealRow = {
    ...RED,
    name: 'Northwind Logistics Sydney office',
    company_name: 'Northwind Logistics',
    days_in_stage: 38,
    amount_aud: '1200000.00',
    close_date: '2026-12-15',
    last_contact: '2026-11-02',
    flags: 2,
    top_flag: {
      id: 'no_decision_maker',
      words: 'No decision maker tagged',
      action: 'Find the decision maker and tag them on the deal',
    },
    owner: 'Priya Nair',
    next_step: 'open',
    flag_ids: ['no_decision_maker', 'incumbent_or_competitor'],
    stage_entered: '2026-10-23',
  }
  return dealOut(row, {
    next_step: null,
    next_activity: '2026-12-04',
    stage_entered: '2026-10-23',
    contacts_count: 3,
    fields: [
      {
        id: 'deal_overview',
        label: 'deal overview',
        value: 'Two floors in the Sydney CBD for 120 staff, from June.',
      },
      { id: 'strong_incumbent', label: 'strong incumbent', value: 'No' },
      {
        id: 'risks_and_challenges',
        label: 'risks and challenges',
        value: 'A competitor pitched in October.',
      },
      { id: 'lead_source', label: 'lead source', value: 'Property Daily' },
    ],
    contacts: [
      {
        name: 'Dana Reid',
        job_title: 'COO',
        last_contact: '2026-11-02',
        last_call: '2026-11-02',
        last_call_outcome: 'No answer',
      },
      {
        name: 'Tom Hale',
        job_title: 'CFO',
        last_contact: '2026-10-19',
        last_call: '2026-10-19',
        last_call_outcome: 'Connected',
      },
      {
        name: 'Sam Sample',
        job_title: 'Office manager',
        last_contact: '2026-09-08',
        last_call: null,
        last_call_outcome: null,
      },
    ],
    checks: [
      {
        id: 'no_decision_maker',
        state: 'flag',
        words: 'No decision maker tagged',
        action: 'Find the decision maker and tag them on the deal',
      },
      {
        id: 'incumbent_or_competitor',
        state: 'flag',
        words: 'A competitor is named in the risks',
        action: 'Plan how we win against them, and write it in the deal overview',
      },
      { id: 'close_date_passed', state: 'clear', words: null, action: null },
      { id: 'no_next_step', state: 'clear', words: null, action: null },
      { id: 'no_contact', state: 'clear', words: null, action: null },
      { id: 'stuck_in_stage', state: 'clear', words: null, action: null },
      { id: 'senior_not_contacted', state: 'clear', words: null, action: null },
      { id: 'few_contacts', state: 'clear', words: null, action: null },
    ],
    missing: [
      { id: 'next_step', label: 'next step' },
      { id: 'decision_maker_tagged', label: 'decision maker tagged' },
    ],
    missing_words: 'Missing: next step, decision maker tagged',
    next_steps: [
      'Book a first meeting to understand the brief',
      'Ask who else they are talking to',
    ],
    since_last_contact: {
      last_contact: '2026-11-02',
      by_call: true,
      report_id: SAMPLE_REPORT_ID,
      items: [
        {
          date: '2026-11-28',
          label: 'Hiring',
          what_happened: 'Started hiring 40 roles in Sydney.',
          source: 'web',
          source_url: 'https://jobs.example.com/northwind-logistics',
        },
        {
          date: '2026-11-20',
          label: 'Office search',
          what_happened: 'Named as looking for a bigger Sydney office.',
          source: 'property_daily',
          source_url: 'https://news.example.com/northwind-office-search',
        },
        {
          date: '2026-11',
          label: 'Growth',
          what_happened: 'Staff numbers up 12% since June.',
          source: 'signalhire',
          source_url: null,
        },
      ],
    },
    review: sampleReview(),
    review_can_start: true,
    fills: null,
    position: 3,
    total: 20,
    previous: { deal_id: AMBER_ID, name: AMBER.name },
    next: { deal_id: GREEN_ID, name: GREEN.name },
    scores: sampleScores(),
    stale: staleFields({
      deal_overview: { changed_on: '2026-08-04', days: 118, stale: true },
      close_date: { changed_on: '2026-09-02', days: 89 },
    }),
    ...changes,
  })
}

/** The sample deal's scores, as the plan's made-up page has them. */
export function sampleScores(): DealScores {
  return {
    admin: {
      value: 70,
      band: 'fair',
      got: 7,
      of: 10,
      note: null,
      lost: [
        {
          kind: 'missing',
          field: 'next_step',
          label: 'Next step',
          detail: 'empty',
          words: 'Missing: next step',
          got: 0,
          of: 1,
        },
        {
          kind: 'missing',
          field: 'decision_maker_tagged',
          label: 'Decision maker tagged',
          detail: 'empty',
          words: 'Missing: decision maker tagged',
          got: 0,
          of: 1,
        },
        {
          kind: 'not_updated',
          field: 'deal_overview',
          label: 'Deal overview',
          detail: 'last changed 3 months ago',
          words: "The deal overview hasn't changed for 3 months",
          got: 0,
          of: 1,
        },
      ],
    },
    engagement: {
      value: 35,
      band: 'weak',
      got: 35,
      of: 100,
      note: null,
      lost: [
        {
          kind: 'last_contact',
          field: null,
          label: 'Last real contact',
          detail: '42 days ago',
          words: 'The last real contact was 42 days ago',
          got: 10,
          of: 40,
        },
        {
          kind: 'meetings',
          field: null,
          label: 'Meetings, 90 days',
          detail: 'none',
          words: 'No meeting in 90 days',
          got: 0,
          of: 25,
        },
        {
          kind: 'people',
          field: null,
          label: 'People reached',
          detail: 'one person',
          words: 'Only one person reached in 90 days',
          got: 10,
          of: 20,
        },
      ],
    },
  }
}

/**
 * Claude's review of the sample deal, with every part full, in PLAN-V40's form: the verdict and
 * its 3 reasons in place of Where it stands, "Based on…", one field a call disagrees with, and 2
 * questions for Priya's check-in.
 */
export function sampleReview(changes: Partial<DealReviewOut> = {}): DealReviewOut {
  return readyReview({
    id: SAMPLE_REVIEW_ID,
    review: {
      verdict: {
        word: 'off_track',
        text: "The need is real, but Dana has gone quiet and the board hasn't signed the lease.",
        sources: ['C1', 'C2'],
        from_checks: false,
        thin: false,
      },
      reasons: [
        { text: "Dana didn't answer the call on 2 Nov.", sources: ['C1'] },
        {
          text: 'Tom Hale, the CFO, wants 120 staff in one Sydney office by June.',
          sources: ['C2'],
        },
        { text: "They're hiring 40 people in Sydney, so they'll need the room.", sources: ['R1'] },
      ],
      based_on: 'Based on 2 calls, HubSpot and a research report from 28 Nov.',
      doesnt_match: [
        {
          field: 'close_date',
          label: 'Close date',
          text: 'HubSpot says 15 Dec. On the 19 Oct call Tom said the board signs the lease in February.',
          sources: ['C2'],
        },
      ],
      ask_owner: [
        { text: "What's stopping a meeting with Dana and Tom?", sources: ['C1'] },
        { text: 'Is 15 Dec still right if the board signs in February?', sources: ['C2'] },
      ],
      this_week: {
        text: 'Email Dana Reid (COO) today, and open with their Sydney hiring news. Two calls since 19 Oct went unanswered, and the deal closes in 15 days.',
        sources: ['F2', 'C1', 'C2'],
        kind: 'email',
        from_checks: false,
      },
      where_it_stands: [],
      next_steps: [
        {
          text: 'Send the revised proposal with a Green Star option.',
          why: 'They asked about Green Star on the 19 Oct call.',
          kind: 'email',
          sources: ['C2'],
        },
        {
          text: 'Book a site walk with Tom Hale before 12 Dec.',
          why: 'He wants to see the space before the board meets.',
          kind: 'call',
          sources: ['C2'],
        },
        {
          text: 'Tag Tom Hale as the decision maker in HubSpot.',
          why: 'He signs off the budget, as he said on the 19 Oct call.',
          kind: 'task',
          sources: ['C2', 'F4'],
        },
      ],
      ask_next: [
        { text: 'Has the board approved the new lease yet?', sources: ['C2'] },
        { text: 'Who else is pitching for the fit-out?', sources: ['F6'] },
        { text: 'When do the 40 new staff start?', sources: ['C1'] },
      ],
      missing: [
        {
          text: 'Send the revised proposal by 5 Dec, agreed on the 19 Oct call',
          sources: ['C2'],
          field: 'next_step',
        },
        {
          text: 'Tom Hale, CFO, named on the 19 Oct call',
          sources: ['C2'],
          field: 'decision_maker_tagged',
        },
      ],
      fills: [
        {
          field: 'next_step',
          label: 'Next step',
          value: 'Send the revised proposal by 5 Dec',
          source: 'C2',
          call_id: '9102',
          call_url: TOM_CALL,
          called_on: '2026-10-19',
        },
        {
          field: 'second_contact_talked_to',
          label: 'Second contact talked to',
          value: 'Yes',
          source: 'C2',
          call_id: '9102',
          call_url: TOM_CALL,
          called_on: '2026-10-19',
        },
      ],
      email: {
        subject: 'Northwind Logistics: your Sydney office',
        subject_sources: ['C2'],
        lines: [
          { text: 'Hi Dana, congratulations on the 40 new roles in Sydney.', sources: ['C1'] },
          {
            text: 'Tom mentioned Green Star on our 19 Oct call, so the revised proposal has that option.',
            sources: ['C2'],
          },
          { text: 'Could we walk the space with Tom before 12 Dec?', sources: ['C2'] },
        ],
      },
      dropped: 2,
    },
    sources: [
      {
        id: 'F2',
        kind: 'deal',
        label: 'HubSpot: last contact',
        url: null,
        date: '2026-11-02',
        who: null,
      },
      { id: 'F4', kind: 'deal', label: 'HubSpot: contact', url: null, date: null, who: null },
      { id: 'F6', kind: 'checks', label: 'Deal checks', url: null, date: null, who: null },
      {
        id: 'C1',
        kind: 'call',
        label: 'HubSpot call, 2 Nov 2026',
        url: DANA_CALL,
        date: '2026-11-02',
        who: 'Priya Nair with Dana Reid',
      },
      {
        id: 'C2',
        kind: 'call',
        label: 'HubSpot call, 19 Oct 2026',
        url: TOM_CALL,
        date: '2026-10-19',
        who: 'Priya Nair with Tom Hale',
      },
      {
        id: 'R1',
        kind: 'report',
        label: 'Research report, 28 Nov 2026',
        url: null,
        date: '2026-11-28',
        who: null,
      },
    ],
    report_used: true,
    created_at: '2026-11-29T20:02:00Z',
    finished_at: '2026-11-29T20:02:25Z',
    ...changes,
  })
}
