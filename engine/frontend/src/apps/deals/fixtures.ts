/**
 * Made-up deals for the Deals tab's tests (PLAN-V29 T5-5): three active deals for two made-up
 * owners, red, amber and green, in the server's order. Names are made up: Northwind, Sample
 * Logistics, Sample Foods, Jo Sample and Sam Sample.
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
export const REVIEW_ID = '60000000-0000-4000-8000-000000000001'
export const WRITE_ID = '70000000-0000-4000-8000-000000000001'

export const RED: DealRow = {
  deal_id: RED_ID,
  name: 'Northwind fitout',
  company_key: '201',
  company_name: 'Northwind',
  pipeline: 'Sales Pipeline',
  stage: 'Qualified Deal',
  days_in_stage: 52,
  amount_aud: '450000.00',
  close_date: '2026-11-15',
  last_contact: '2026-09-02',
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
  close_date: '2027-02-28',
  last_contact: '2026-11-20',
  rating: 'amber',
  flags: 1,
  top_flag: { id: 'no_next_step', words: 'No next step', action: 'Agree a next step and its date' },
  hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-3/502',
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
    limit: 50,
    offset: 0,
    checked_on: '2026-11-30',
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
