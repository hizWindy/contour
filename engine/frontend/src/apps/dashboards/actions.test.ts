/**
 * A dashboard row's buttons, each mapped to a flow the website already has (`actions.ts`, PLAN-V30
 * T4-1 to T4-3, choices 24 and 25): Call now opens call prep, Open a deal opens the deal or the
 * company in HubSpot, Move the date opens the deal on the Deals tab, Draft the pre-read opens a
 * draft that exists, and the drafts are the page's to open. A button this person can't use is left
 * out. A deal's row is named by its deal. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import {
  actionsOf,
  busyKey,
  doNextGroups,
  DRAFT_ALL,
  draftRowsOf,
  itemOf,
  listGroup,
  moduleGroups,
  moveReasonOf,
  stepGroup,
  type RowAccess,
} from './actions'
import {
  BD,
  BIG_MOVE_ROW,
  CALL_ROW,
  FOLLOW_UP_ROW,
  FUNNEL,
  LATE_ROW,
  LEAD_LINK,
  LEAD_MOVE_ROW,
  OPEN_DEAL_ROW,
  OVERVIEW,
  PRE_READ_ROW,
  PROPOSAL_ROW,
  QUIET_ROW,
  WON_ROW,
} from './fixtures'
import { DRAFT_IT_NOTE } from '@/apps/companies/meetings/words'
import { newestOf, PRE_READS_NOTE, preReadsOnMeetings } from './words'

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

  it('Draft the pre-read says AI drafts it when it starts one, in Meetings’ own words', () => {
    expect(actionsOf(PRE_READ_ROW, ALL)[0]?.note).toBe(DRAFT_IT_NOTE)
    // Opening a draft there already starts nothing: no note.
    expect(actionsOf({ ...PRE_READ_ROW, form_id: 'f-9' }, ALL)[0]?.note).toBeUndefined()
    // No other button says it: a follow-up's card is drafted with no AI.
    expect(actionsOf(FOLLOW_UP_ROW, ALL).map((one) => one.note)).toEqual([undefined, undefined])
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

  it('opens a company not in HubSpot yet at its own page here, never the Companies list', () => {
    // A lead the Lead Finder found: no HubSpot id, and its card is its page (choice 15).
    expect(itemOf(LEAD_MOVE_ROW, ALL, 'team')).toMatchObject({
      name: 'Sample Raising',
      href: LEAD_LINK,
      facts: [],
      actions: [],
    })
    // Its own page isn't a Companies page, so the Companies tick doesn't decide it.
    expect(itemOf(LEAD_MOVE_ROW, { ...ALL, companies: false }, 'team').href).toBe(LEAD_LINK)
    // A link that isn't a page of this app is never drawn, and there is no Companies page.
    for (const link of ['https://example.com/leads/1', '//example.com/leads/1', null]) {
      const odd = { ...LEAD_MOVE_ROW, company: { ...LEAD_MOVE_ROW.company, link } }
      expect(itemOf(odd, ALL, 'team').href, String(link)).toBeNull()
    }
    // A HubSpot company's big move opens its page, with Call now.
    expect(itemOf(BIG_MOVE_ROW, ALL, 'team')).toMatchObject({
      href: '/companies/305',
      facts: ['Jo Sample'],
      actions: [{ key: 'call_now', href: '/companies/305?prep=1' }],
    })
  })

  it('has no Call now without a HubSpot company: call prep needs one', () => {
    const asked = { ...LEAD_MOVE_ROW, actions: BIG_MOVE_ROW.actions }
    expect(actionsOf(asked, ALL)).toEqual([])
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

  it('says that AI drafts each pre-read before Draft all, and keeps the plan’s "Draft all 4"', () => {
    const meeting = FUNNEL.steps[2]
    if (!meeting) throw new Error('no step')
    const funnel = {
      ...FUNNEL,
      draft_all: { action: 'draft_pre_read' as const, label: 'Draft all 4', count: 4 },
    }
    expect(stepGroup(funnel, { ...meeting, biggest_drop: true }, ALL, 'team').bulk).toMatchObject({
      label: 'Draft all 4',
      note: PRE_READS_NOTE,
    })
    // Follow-ups are drafted with no AI: no note.
    const called = FUNNEL.steps[1]
    if (!called) throw new Error('no step')
    expect(stepGroup(FUNNEL, called, ALL, 'team').bulk?.note).toBeUndefined()
  })

  it('says after Draft all that AI is drafting the new ones, and where to check them', () => {
    expect(preReadsOnMeetings(4)).toBe(
      'AI is drafting 4 pre-reads. Check each one on Meetings, then send it.',
    )
    expect(preReadsOnMeetings(1)).toBe(
      'AI is drafting 1 pre-read. Check it on Meetings, then send it.',
    )
    expect(preReadsOnMeetings(3, 2)).toBe(
      'AI is drafting 3 pre-reads, and 2 drafts are ready already. Check each one on Meetings, then send it.',
    )
    // Nothing new to draft: those already drafted wait on Meetings.
    expect(preReadsOnMeetings(0, 1)).toBe(
      '1 pre-read is ready on Meetings. Check it, then send it.',
    )
    expect(preReadsOnMeetings(0, 2)).toBe(
      '2 pre-reads are ready on Meetings. Check each one, then send it.',
    )
  })
})

describe('a deal’s buttons (Sales)', () => {
  it('Move the date opens the deal on the Deals tab, and is left out without the Deals tick', () => {
    const [move, nudge] = actionsOf(LATE_ROW, ALL)
    expect(move).toMatchObject({
      key: 'move_date',
      label: 'Move the date',
      kind: 'open',
      href: '/deals/d-901',
      external: false,
    })
    expect(nudge).toMatchObject({ key: 'draft_nudge', kind: 'draft', href: null })
    expect(actionsOf(LATE_ROW, { ...ALL, deals: false }).map((one) => one.key)).toEqual([
      'draft_nudge',
    ])
  })

  it('Send the proposal and Hand over to Ops are the page’s to open, in the Assistant', () => {
    expect(actionsOf(PROPOSAL_ROW, ALL)[0]).toMatchObject({
      key: 'send_proposal',
      kind: 'draft',
      href: null,
    })
    expect(actionsOf(WON_ROW, ALL)).toEqual([
      {
        key: 'hand_over',
        label: 'Hand over to Ops',
        kind: 'remind',
        busy: false,
        href: null,
        external: false,
      },
    ])
    // A hand-over the server didn't word can't be drafted.
    const unworded = {
      ...WON_ROW,
      actions: WON_ROW.actions.map((one) => ({ ...one, reminder: null })),
    }
    expect(actionsOf(unworded, ALL)).toEqual([])
  })

  it('names a deal’s row by its deal, says the company when the deal’s name doesn’t, and opens the deal', () => {
    const late = itemOf(LATE_ROW, ALL, 'team')
    expect(late).toMatchObject({ name: 'Northwind - Fitout', href: '/deals/d-901' })
    expect(late.facts).toEqual(['Jo Sample'])
    expect(itemOf(PROPOSAL_ROW, ALL, 'team').facts).toEqual(['Sample Systems', 'Jo Sample'])
    expect(itemOf(PROPOSAL_ROW, ALL, 'me').facts).toEqual(['Sample Systems'])
    // Without the Deals tick, the company's page; a deal won is closed, so its company too.
    expect(itemOf(QUIET_ROW, { ...ALL, deals: false }, 'team').href).toBe('/companies/303')
    expect(itemOf(WON_ROW, ALL, 'team').href).toBe('/companies/305')
    expect(itemOf(QUIET_ROW, { ...ALL, deals: false, companies: false }, 'team').href).toBeNull()
  })
})

describe('a chart’s click list', () => {
  it('is one group with its full count, and says when it is cut, in its own words', () => {
    const group = listGroup(
      { key: 'won', title: 'Won this quarter', rows: [WON_ROW], total: 12, cut: newestOf },
      ALL,
      'team',
    )
    expect(group).toMatchObject({
      key: 'won',
      title: 'Won this quarter',
      total: 12,
      note: 'The 1 newest of 12.',
    })
    const stage = listGroup(
      {
        key: 'stage:proposal',
        title: 'Proposal',
        rows: [QUIET_ROW],
        total: 1,
        note: 'Counts 50%.',
      },
      ALL,
      'team',
    )
    expect(stage.note).toBe('Counts 50%.')
    expect(stage.items[0]?.facts).toEqual(['Jo Sample'])
    // One rep's list leaves out whose each row is.
    const rep = listGroup(
      {
        key: 'bar:7001',
        title: "Jo Sample's first meetings",
        rows: [QUIET_ROW],
        total: 1,
        owners: false,
      },
      ALL,
      'team',
    )
    expect(rep.items[0]?.facts).toEqual([])
    expect(listGroup({ key: 'x', title: 'X', rows: [], total: 0 }, ALL, 'team').note).toBeNull()
  })
})

describe('the Overview’s Needs you today', () => {
  it('is one group for each dashboard, titled by it, in the server’s order, with no count', () => {
    const titles: Record<string, string> = { bd: 'BD pipeline', sales: 'Sales pipeline' }
    const groups = moduleGroups(OVERVIEW.do_next, (key) => titles[key] ?? key, ALL, 'team')
    expect(groups.map((group) => [group.key, group.title, group.count])).toEqual([
      ['module:bd', 'BD pipeline', false],
      ['module:sales', 'Sales pipeline', false],
      // Core Signal's big move ends it, in Today's and My accounts' words (choice 15).
      ['module:big_move', 'Jump on this now', false],
    ])
    expect(groups[1]?.items[0]).toMatchObject({
      key: 'sales:late_deal:d-901',
      name: 'Northwind - Fitout',
    })
    expect(groups[2]?.items[0]).toMatchObject({ key: 'big_move:41', name: 'Sample Freight' })
  })
})

describe('a big move, as Today and My accounts say a move', () => {
  const said = (line: string) => moveReasonOf({ ...BIG_MOVE_ROW, line })

  it('says the move once, with its icon, then Core Signal and the day it was found', () => {
    expect(moveReasonOf(BIG_MOVE_ROW)).toEqual({
      kind: 'leader',
      text: 'A new COO',
      // 12 pm on 27 Nov in Melbourne.
      day: '2026-11-27',
      source: 'Core Signal',
      url: null,
      jump: true,
    })
    expect(moveReasonOf(LEAD_MOVE_ROW)).toMatchObject({
      kind: 'growth',
      text: 'A capital raise (Series B, A$12M)',
      day: '2026-11-26',
    })
  })

  it('gives each kind of move the icon My accounts gives it', () => {
    expect(
      said('Jump on this now: a new office in Perth. Found by Core Signal on 27 Nov.'),
    ).toMatchObject({
      kind: 'office',
      text: 'A new office in Perth',
    })
    expect(
      said(
        'Jump on this now: staff in Australia up 18% since 3 Nov (220 to 260). Found by Core Signal on 27 Nov.',
      ),
    ).toMatchObject({ kind: 'growth', text: 'Staff in Australia up 18% since 3 Nov (220 to 260)' })
    expect(
      said('Jump on this now: a new managing director. Found by Core Signal on 1 Dec.'),
    ).toMatchObject({
      kind: 'leader',
    })
  })

  it('leaves the line as it is when it is in other words, or not a big move', () => {
    expect(said('A new COO at Sample Freight.')).toBeNull()
    expect(said('Jump on this now. Found by Core Signal on 27 Nov.')).toBeNull()
    expect(moveReasonOf(FOLLOW_UP_ROW)).toBeNull()
    // No day known: Core Signal alone.
    expect(moveReasonOf({ ...BIG_MOVE_ROW, at: null })?.day).toBeNull()
  })
})
