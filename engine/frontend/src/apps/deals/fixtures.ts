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
 */
import type {
  DealFillOut,
  DealOut,
  DealOwners,
  DealPage,
  DealReviewOut,
  DealRow,
} from '@/api/types'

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

export function readyReview(changes: Partial<DealReviewOut> = {}): DealReviewOut {
  return {
    id: REVIEW_ID,
    deal_id: RED_ID,
    status: 'ready',
    error: null,
    waiting_ahead: null,
    review: {
      this_week: { text: 'Call the CFO before the board meets on Friday.', sources: ['F3', 'C1'] },
      next_steps: [
        { text: 'Book a site walk with the CFO.', sources: ['C1'] },
        { text: 'Send the revised floor plan.', sources: ['F5'] },
      ],
      missing: [{ text: 'No decision maker is tagged on the deal.', sources: ['F4'] }],
      fills: [
        {
          field: 'second_contact_talked_to',
          label: 'Second contact talked to',
          value: 'Yes',
          source: 'C1',
          call_id: '9001',
          call_url: 'https://app.hubspot.com/contacts/1/record/0-48/9001',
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
      { id: 'F3', kind: 'deal', label: 'Deal checks', url: null, date: null },
      { id: 'F4', kind: 'deal', label: 'HubSpot: deal', url: null, date: null },
      { id: 'F5', kind: 'deal', label: 'Deal playbook', url: null, date: null },
      {
        id: 'C1',
        kind: 'call',
        label: 'Call with the CFO',
        url: 'https://app.hubspot.com/contacts/1/record/0-48/9001',
        date: '2026-11-12',
      },
    ],
    report_used: false,
    reused: false,
    created_at: '2026-11-30T01:00:00Z',
    finished_at: '2026-11-30T01:00:20Z',
    ...changes,
  }
}

export function dealOut(row: DealRow = RED, changes: Partial<DealOut> = {}): DealOut {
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
