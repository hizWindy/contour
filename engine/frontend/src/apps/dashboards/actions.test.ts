/**
 * A dashboard row's buttons, each mapped to a flow the website already has (`actions.ts`, PLAN-V30
 * T4-1, choice 24): Call now opens call prep, Open a deal opens the deal or the company in HubSpot,
 * Draft the pre-read opens a draft that exists, and the drafts are the page's to open. A button
 * this person can't use is left out. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import {
  actionsOf,
  busyKey,
  doNextGroups,
  DRAFT_ALL,
  draftRowsOf,
  itemOf,
  stepGroup,
  type RowAccess,
} from './actions'
import { BD, CALL_ROW, FOLLOW_UP_ROW, FUNNEL, OPEN_DEAL_ROW, PRE_READ_ROW } from './fixtures'

const ALL: RowAccess = { companies: true, deals: true, hubspot: true }

describe('each button', () => {
  it('Call now opens the company with its call prep open', () => {
    expect(actionsOf(CALL_ROW, ALL)[0]).toMatchObject({
      key: 'call_now',
      label: 'Call now',
      kind: 'call',
      href: '/companies/305?prep=1',
      external: false,
    })
  })

  it('Set a reminder and Draft a follow-up are the page’s to open (in the Assistant)', () => {
    const [draft, remind] = actionsOf(FOLLOW_UP_ROW, ALL)
    expect(draft).toMatchObject({ key: 'draft_follow_up', kind: 'draft', href: null })
    expect(remind).toMatchObject({ key: 'set_reminder', kind: 'remind', href: null })
  })

  it('Open a deal opens the company in HubSpot, in a new tab, while it has no deal', () => {
    expect(actionsOf(OPEN_DEAL_ROW, ALL)).toEqual([
      {
        key: 'open_deal',
        label: 'Open a deal',
        kind: 'deal',
        busy: false,
        href: 'https://app.hubspot.com/contacts/12345/company/303',
        external: true,
      },
    ])
  })

  it('Open a deal opens the deal on the Deals tab when the row is about one', () => {
    const onDeal = { ...OPEN_DEAL_ROW, deal_id: '501' }
    expect(actionsOf(onDeal, ALL)[0]).toMatchObject({ href: '/deals/501', external: false })
    // Without the Deals tick, HubSpot's page instead.
    expect(actionsOf(onDeal, { ...ALL, deals: false })[0]).toMatchObject({ external: true })
  })

  it('Draft the pre-read opens a draft that exists, and is the page’s to start otherwise', () => {
    expect(actionsOf(PRE_READ_ROW, ALL)[0]).toMatchObject({ key: 'draft_pre_read', href: null })
    expect(actionsOf({ ...PRE_READ_ROW, form_id: 'f-9' }, ALL)[0]).toMatchObject({
      href: '/assistant/meetings/f-9',
    })
  })

  it('is left out when it would open what this person can’t', () => {
    // Call prep is on the company's page, which needs the Companies tick.
    expect(actionsOf(CALL_ROW, { ...ALL, companies: false }).map((one) => one.key)).toEqual([
      'set_reminder',
    ])
    // Someone marked "No HubSpot user" has no HubSpot to open.
    expect(actionsOf(OPEN_DEAL_ROW, { ...ALL, hubspot: false })).toEqual([])
    // A HubSpot link that isn't a plain web address is never drawn.
    const odd = {
      ...OPEN_DEAL_ROW,
      company: { ...OPEN_DEAL_ROW.company, hubspot_url: 'javascript:x' },
    }
    expect(actionsOf(odd, ALL)).toEqual([])
    // A reminder with nothing to remind is no button.
    const bare = {
      ...CALL_ROW,
      actions: [{ action: 'set_reminder' as const, label: 'Set a reminder', reminder: null }],
    }
    expect(actionsOf(bare, ALL)).toEqual([])
  })

  it('says which one is under way', () => {
    const busy = busyKey(PRE_READ_ROW, 'draft_pre_read')
    expect(actionsOf(PRE_READ_ROW, ALL, busy)[0]?.busy).toBe(true)
    expect(actionsOf(CALL_ROW, ALL, busy).some((one) => one.busy)).toBe(false)
  })
})

describe('a row', () => {
  it('names its company with a link to it, says why it is here, and whose it is', () => {
    expect(itemOf(FOLLOW_UP_ROW, ALL, 'team')).toMatchObject({
      key: 'follow_up:302',
      name: 'Sample Logistics Pty Ltd',
      href: '/companies/302',
      why: 'Called 9 days ago. No meeting since.',
      facts: ['Jo Sample'],
    })
    // On Just me they are all mine; without the Companies tick, no link.
    expect(itemOf(FOLLOW_UP_ROW, { ...ALL, companies: false }, 'me')).toMatchObject({
      href: null,
      facts: [],
    })
  })
})

describe('Do next', () => {
  it('groups the rows by why they are there, in the order the server put them', () => {
    const groups = doNextGroups(BD.do_next, ALL, 'team')
    expect(groups.map((group) => [group.title, group.items.length])).toEqual([
      ['Pre-reads to draft', 1],
      ['Waiting for a follow-up', 1],
      ['Met, no deal yet', 1],
      ['Not called yet', 1],
    ])
  })
})

describe('who stopped at a step', () => {
  it('is one group with its full count, a line for the first few, and Draft all on the biggest drop', () => {
    const called = FUNNEL.steps[1]
    if (!called) throw new Error('no step')
    const group = stepGroup(FUNNEL, called, ALL, 'team')
    expect(group).toMatchObject({
      key: 'step:called',
      title: 'Called, no meeting yet',
      total: 28,
      note: 'The 3 most urgent of 28.',
      bulk: { key: DRAFT_ALL, label: 'Draft all 3', kind: 'draft', busy: false },
    })
    expect(group.items.map((item) => item.name)).toEqual([
      'Sample Logistics Pty Ltd',
      'Northwind',
      'Sample Systems',
    ])
    expect(draftRowsOf(called, 'draft_follow_up')).toHaveLength(3)
    expect(stepGroup(FUNNEL, called, ALL, 'team', DRAFT_ALL).bulk?.busy).toBe(true)
  })

  it('has no Draft all on a step that isn’t the biggest drop, and no line when all are listed', () => {
    const meeting = FUNNEL.steps[2]
    if (!meeting) throw new Error('no step')
    const group = stepGroup(FUNNEL, meeting, ALL, 'team')
    expect(group).toMatchObject({ title: 'Meeting booked, no pre-read yet', total: 1, note: null })
    expect(group.bulk).toBeNull()
  })

  it('has no Draft all when the server gives none (this person may not draft)', () => {
    const called = FUNNEL.steps[1]
    if (!called) throw new Error('no step')
    expect(stepGroup({ ...FUNNEL, draft_all: null }, called, ALL, 'team').bulk).toBeNull()
  })
})
