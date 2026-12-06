/**
 * The fullest made-up lead (PLAN-V34 T4-1): Northwind Advisory in Perth, Tier B with 67 (77 before
 * a dampener took off 10), with every field of the lead card filled. Each value uses words found
 * nowhere else on the card, so the inventory test (`card/inventory.test.tsx`) can tell where each
 * field shows. The browser check (`scripts/lead-card.js`) opens the card with it too.
 *
 * A few fields show only in another state, like a rejected lead's reason: `FULL_VARIANTS` holds
 * those states. Made-up names only (Northwind, Jo Sample and the other Samples).
 */
import type { LeadDetail, MonthCount, Office } from '@/api/types'
import { LEAD_ID } from './test-lead'

const NEWS = 'https://news.example.com/northwind-one-office'
const TEAM = 'https://team.example.org/northwind'
/** ASIC's published notices, searched for the company: a "no insolvency notice" needs its page. */
const ASIC = 'https://publishednotices.asic.gov.au/browsesearch-notices/?company=sample'

/** 36 months of Core Signal's headcount, Dec 2023 to Nov 2026: 80, then 94 a year ago, 128 now. */
function headcountLine(): MonthCount[] {
  return Array.from({ length: 36 }, (_, index) => {
    const year = 2023 + Math.floor((11 + index) / 12)
    const month = ((11 + index) % 12) + 1
    const count =
      index <= 23 ? Math.round(80 + (index * 14) / 23) : Math.round(94 + ((index - 23) * 34) / 12)
    return { month: `${String(year)}-${String(month).padStart(2, '0')}-01`, count }
  })
}

function fact<T>(value: T, label: 'confirmed' | 'estimated' = 'confirmed', url = NEWS) {
  return { value, label, source_url: url, source_date: '2026-11-20' }
}

export const FULL_LEAD_ID = LEAD_ID

/**
 * The keys of the people on Who to call (PLAN-V34 T5-2), as the server makes them from each name,
 * for Get email, Get phone and Save to HubSpot.
 */
export const FULL_PEOPLE = {
  jo: '0a1b2c3d4e5f6a7b',
  pat: '1a1b2c3d4e5f6a7b',
  lee: '2a1b2c3d4e5f6a7b',
  robin: '3a1b2c3d4e5f6a7b',
} as const

/**
 * The current office, from Property Daily. Its `since` is the research's `office_since`, as the
 * backend writes it, so the Office box and the property record agree.
 */
const OFFICE: Office = {
  address: '140 St Georges Terrace',
  building: 'Terrace Tower',
  floor: 'Level 9',
  area_m2: 520,
  area_basis: 'confirmed',
  since: '2015-03',
  since_words: 'At this address since at least 2015.',
  lease_end: '2028-06-30',
  lease_end_basis: 'confirmed',
  fitout_by: 'Quay Projects',
  source: 'property_daily',
}

/** The lead, with `changes` on top. */
export function fullLead(changes: Partial<LeadDetail> = {}): Required<LeadDetail> {
  const lead: Required<LeadDetail> = {
    id: LEAD_ID,
    company: 'Northwind Advisory',
    result: 'pass',
    stage: 'Active prospect',
    tier: 'B',
    score: 67,
    score_before_dampeners: 77,
    score_checked: 88,
    band: 'investigate',
    confidence: 'medium',
    confidence_why:
      'The staff count is from Signal Hire and the lease end from Property Daily, so most key facts are checked.',
    score_parts: [
      {
        id: 'fit',
        label: 'Fit',
        max: 30,
        earned: 18,
        checked: 24,
        checks: [
          {
            id: 'local_staff',
            label: 'Local staff',
            earned: 8,
            max: 10,
            known: true,
            detail: 'Over 40 in the city',
          },
        ],
      },
      {
        id: 'change',
        label: 'Change and timing',
        max: 50,
        earned: 46,
        checked: 50,
        checks: [
          {
            id: 'strongest_sign',
            label: 'The strongest sign',
            earned: 20,
            max: 20,
            known: true,
            detail: 'Hiring fast',
          },
        ],
      },
      {
        id: 'access',
        label: 'Access',
        max: 20,
        earned: 13,
        checked: 14,
        checks: [
          {
            id: 'warm_path',
            label: 'A warm path in',
            earned: 2,
            max: 4,
            known: false,
            detail: '',
          },
        ],
      },
    ],
    summary: 'Northwind is joining three floors into one and wants a workplace that helps it hire.',
    why_it_fits: 'It fits the profile: a city we work in, an industry we serve and a growth sign.',
    contact_role: 'Head of Property',
    contact_roles: ['Managing Partner', 'Workplace Lead'],
    contour_angle: 'One office for every team: a workplace that helps them hire.',
    opening_line: 'Congratulations on the hiring. Is one office for everyone on the cards?',
    checks: [
      { rule: 'Where it is', outcome: 'ok', detail: 'A city we work in' },
      { rule: 'How big', outcome: 'ok', detail: 'Over 400 m² of office' },
      { rule: 'A contact in HubSpot', outcome: 'unknown', detail: 'Not checked yet' },
    ],
    triggers: [
      {
        trigger: {
          id: 'fast_growth',
          what_happened: 'Northwind is hiring 12 advisers for its new tax practice.',
          date: '2026-11',
          source_url: NEWS,
          label: 'confirmed',
        },
        group: 'main',
        source_kind: 'other_news',
        strength: 'high',
        points: 24,
        group_points: 15,
        source_points: 5,
        timing_points: 4,
        from_search: false,
      },
      {
        trigger: {
          id: 'lease_ending',
          what_happened: 'Its Terrace lease runs out in two years.',
          date: '2028-06',
          source_url: 'https://leases.example.org/terrace',
          label: 'estimated',
        },
        group: 'main',
        source_kind: 'property_daily',
        strength: 'medium',
        points: 18,
        group_points: 15,
        source_points: 0,
        timing_points: 3,
        from_search: true,
      },
    ],
    office_m2: 550,
    office_m2_estimated: true,
    fitout_aud: '825000',
    facts: {
      name: 'Northwind Holdings Pty Ltd',
      website: fact('northwind-advisory.example'),
      city: fact('Perth'),
      industry: fact('Professional services'),
      industry_group: 'Professional and business services',
      owner: fact('Privately owned, Australian'),
      staff_in_city: fact(45),
      staff_from_linkedin: false,
      staff_projected: fact(74, 'estimated'),
      office_m2: fact(550, 'estimated'),
      local_team_runs_project: fact(true),
      healthy: fact(true),
      office_matters: fact(true),
      triggers: [
        {
          id: 'fast_growth',
          what_happened: 'Northwind is hiring 12 advisers for its new tax practice.',
          date: '2026-11',
          source_url: NEWS,
          label: 'confirmed',
        },
      ],
      boosters: [
        {
          id: 'can_pay',
          evidence: 'Raised A$4M from its partners in October.',
          source_url: NEWS,
        },
      ],
      expected_move: {
        ...fact('Early 2028', 'estimated'),
        stage: 'thinking',
        evidence: 'A partner said they will look at one office when the lease ends.',
      },
      growth_plan: fact(true, 'estimated'),
      size_needed_m2: fact(800, 'estimated'),
      growth_by: fact('mid-2028', 'estimated'),
      tier_group: 'growth',
      office_since: fact('2015-03'),
      last_fitout: fact('2019-08'),
      tender_only: fact(false),
      dampeners: [
        {
          id: 'recent_fitout',
          state: 'found',
          kind: 'refresh',
          evidence: 'A refresh of two floors finished in 2021.',
          date: '2021-09',
          source_url: NEWS,
          can_reverse: 'Hiring would outgrow the space by 2027.',
        },
      ],
      fitout_contractors: ['Harbour Fitouts', 'Ledger Interiors'],
      talking_points: ['A workplace that helps hiring', 'Room to grow the tax practice'],
      contact_role: 'Head of Property',
      contact_roles: ['Managing Partner', 'Workplace Lead'],
      contour_angle: 'One office for every team: a workplace that helps them hire.',
      decision_makers: [
        {
          name: 'Jo Sample',
          role: 'Head of Operations',
          source_url: TEAM,
          source_date: '2026-11-20',
        },
      ],
      summary: 'The research summary, kept on the facts.',
      opening_line: 'Congratulations on the hiring. Is one office for everyone on the cards?',
      who_they_are: ['Advises mid-sized companies on tax and audit.'],
      open_roles: {
        value: 23,
        label: 'confirmed',
        source_url: 'https://careers.example.org/northwind',
        source_date: '2026-11-28',
      },
      // PLAN-V34 T6-1's five card-only facts (T6-3 shows them).
      tender_firm: fact('Sample Advisory (tenant advisor)'),
      sublease: fact(
        'Level 12, about 1,200 m²',
        'estimated',
        'https://leases.example.org/level-12',
      ),
      building: fact('Levels 9 and 10, Terrace Tower'),
      green: fact('5.5 star NABERS Energy', 'estimated', 'https://green.example.org/sample-house'),
      insolvency_notice: fact(false, 'confirmed', ASIC),
    },
    hubspot: {
      status: 'quiet',
      hubspot_id: '9001',
      name: 'NW Advisory Group',
      owner: 'Riley Sample',
      matched_by: 'domain',
      open_deals: ['Level 3 refresh, 2021'],
      last_dissolved: '2023-05-02',
      candidates: [
        {
          hubspot_id: '9002',
          name: 'Northwind Partners',
          owner: null,
          reason: 'close_name',
          score: 0.88,
          open_deals: [],
          last_dissolved: null,
        },
      ],
      last_activity: '2025-03-14',
      confirmed_by: 'Alex Sample',
    },
    notes: [
      {
        claim: 'Northwind plans one office for its three teams.',
        url: NEWS,
        published: '2026-11-02',
        angle: 'property',
        from_memory: true,
      },
    ],
    from_hubspot: ['HubSpot lists 41 contacts at the company.'],
    from_signalhire: ['Signal Hire lists 46 people at the office.'],
    form_failed: false,
    signalhire_people: [
      { name: 'Pat Example', title: 'Chief Financial Officer', signalhire_id: 'sh-1' },
    ],
    // The people who run a move, from Signal Hire's search (PLAN-V34 T5-2, choice 35).
    signalhire_movers: [
      {
        name: 'Robin Sample',
        title: 'Facilities Manager',
        signalhire_id: 'sh-3',
        since: '2024-03-01',
      },
    ],
    // Core Signal's record, from the same read as `growth` (PLAN-V34 T5-1, choice 33).
    coresignal_company: {
      industry: 'Accounting',
      description: 'Tax, audit and advisory work for mid-market firms in Western Australia.',
      founded_year: 1998,
      size_range: '51-200 employees',
      ownership: 'private',
      phone: '+61 8 9000 0000',
      email: 'hello@northwind.example',
      offices: [
        { city: 'Perth', state: 'Western Australia', country: 'Australia', hq: true },
        { city: 'Sydney', state: 'New South Wales', country: 'Australia', hq: false },
      ],
      leaders: [
        {
          name: 'Lee Sample',
          title: 'Chief Operating Officer',
          since: '2019-07-01',
          coresignal_id: 501,
        },
      ],
    },
    // Who to call's one list, as the server makes it from the four above (PLAN-V34 T5-2): the
    // pages first, as `fact_sources` says for decision makers, then Signal Hire's senior people,
    // Core Signal's leaders and the people who run a move.
    people: [
      {
        key: FULL_PEOPLE.jo,
        name: 'Jo Sample',
        title: 'Head of Operations',
        sources: ['page'],
        since: null,
        url: TEAM,
        runs_moves: false,
        email_lookup: true,
        phone_lookup: false,
      },
      {
        key: FULL_PEOPLE.pat,
        name: 'Pat Example',
        title: 'Chief Financial Officer',
        sources: ['signalhire'],
        since: null,
        url: null,
        runs_moves: false,
        email_lookup: true,
        phone_lookup: true,
      },
      {
        key: FULL_PEOPLE.lee,
        name: 'Lee Sample',
        title: 'Chief Operating Officer',
        sources: ['coresignal'],
        since: '2019-07-01',
        url: null,
        runs_moves: false,
        email_lookup: true,
        phone_lookup: false,
      },
      {
        key: FULL_PEOPLE.robin,
        name: 'Robin Sample',
        title: 'Facilities Manager',
        sources: ['signalhire'],
        since: '2024-03-01',
        url: null,
        runs_moves: true,
        email_lookup: true,
        phone_lookup: true,
      },
    ],
    signalhire_company: {
      signalhire_id: 7,
      slug: 'northwind-advisory',
      name: 'NORTHWIND ADVISORY',
      website: 'northwindadvisory.example',
      industry: 'Management Consulting',
      linkedin_url: 'https://www.linkedin.com/company/northwind-sample',
      staff_count: 170,
      staffing_company: false,
      offices: [
        { city: 'Subiaco', area: 'Western Australia', country: 'Australia', head_office: true },
      ],
      fetched_at: '2026-11-30T01:00:00Z',
    },
    // ABN Lookup's record, read from the ABN on its own site (PLAN-V34 T6-2 and T6-3, choice 41).
    // Its official name isn't the card's, so the row asks for a check. The number fails the ABN's
    // check digits, so it is nobody's.
    abn: {
      number: '12345678901',
      official_name: 'NORTHWIND SAMPLE PTY LTD',
      status: 'active',
      status_since: '2009-05-14',
      years_trading: 17,
      entity_type: 'Australian Private Company',
      state: 'WA',
      how_found: 'own_site',
      source_url: 'https://northwind-advisory.example/contact',
      name_differs: true,
      read_at: '2026-11-30T02:00:00Z',
    },
    fact_sources: [
      {
        fact: 'staff_in_city',
        used: 'signalhire',
        others: [{ source: 'claude', value: 'about 60', url: NEWS }],
        conflict:
          'The staff numbers differ: Signal Hire about 45, Claude about 60. Check which is right.',
      },
      {
        fact: 'name',
        used: 'claude',
        others: [{ source: 'hubspot', value: 'Northwind WA', url: null }],
        conflict: null,
      },
      { fact: 'decision_makers', used: 'claude', others: [], conflict: null },
      {
        fact: 'website',
        used: 'claude',
        others: [{ source: 'signalhire', value: 'northwindadvisory.example', url: null }],
        conflict: null,
      },
    ],
    dropped: ['a 2019 page about another Northwind'],
    problems: ['One page timed out.'],
    research: {
      cost_usd: '0.620000',
      cap_usd: '2.50',
      web_searches: 7,
      claude_requests: 5,
      angles_from_memory: ['property'],
    },
    rules_version: 'rules-2026-12-01',
    prompt_version: 'prompts-7f3a',
    created_at: '2026-12-06T01:00:00Z',
    why_now: {
      reason:
        'Northwind is hiring fast and has said it wants one office, so it may choose a fit-out partner this year.',
      likely_next: 'It will likely ask two or three fit-out firms for ideas in the new year.',
      ask: ['Who is leading the search for one office?'],
      links: ['https://why.example.org/northwind'],
      when: {
        text: 'Lease ends June 2028 (confirmed). 1 to 3 years away: the best window.',
        estimated: false,
        source_url: 'https://leases.example.org/terrace',
        basis: 'lease',
        window: 'best',
      },
      size: {
        text: 'About 550 m² (estimated in the research), about $825,000 fitout at $1,500 per m².',
        estimated: true,
        source_url: NEWS,
        basis: 'research',
      },
      confidence: 'high',
      missing: ['No floor plan found'],
      dropped: ['Reason: removed "It moved in 2014."'],
      model: 'claude-opus-5-5',
      prompt_version: 'why-v9',
      cost_usd: '0.038000',
      written_at: '2026-12-04T01:00:00Z',
    },
    why_now_skipped: null,
    status: 'watching',
    reject_reason: null,
    reject_note: null,
    note: 'Call after the March board meeting.',
    useful: true,
    useful_reason: null,
    run_id: '0f3c9a2e-5555-6666-7777-888888888888',
    origin: 'typed',
    is_test: true,
    // PLAN-V34 Part 1: neither reset nor deleted here; `FULL_VARIANTS` has both.
    reset_at: null,
    deleted_at: null,
    updated_at: '2026-12-06T02:00:00Z',
    previous: [
      {
        id: '0f3c9a2e-9999-aaaa-bbbb-cccccccccccc',
        created_at: '2026-03-04T01:00:00Z',
        result: 'drop',
        score: 22,
        status: 'rejected',
      },
    ],
    rivals: [
      {
        name: 'Southern Cross Advisory',
        website: 'southerncross.example',
        city: 'Fremantle',
        url: 'https://rivals.example.org/list',
        why: 'Another adviser growing in the same suburb.',
        status: 'pending',
        found_at: '2026-12-06T01:00:00Z',
      },
    ],
    filters: [
      { id: 'location', label: 'Location', state: 'pass', basis: 'A city we work in.' },
      {
        id: 'office_size',
        label: 'Office size',
        state: 'estimated',
        basis: 'Big enough, from the staff.',
      },
      { id: 'headcount', label: 'Headcount', state: 'pass', basis: 'Over 40 local staff.' },
      {
        id: 'office_relevance',
        label: 'Office relevance',
        state: 'pass',
        basis: 'The teams work in the office.',
      },
      { id: 'sector', label: 'Sector', state: 'pass', basis: 'A sector we serve.' },
    ],
    excluded: {
      reason_id: 'law_firm',
      label: 'A law firm',
      evidence: 'Its name sounds like a law practice.',
      url: 'https://exclusions.example.org/northwind',
      overridden_by: 'Sam Sample',
      overridden_at: '2026-12-01T01:00:00Z',
    },
    dampeners: [
      {
        id: 'recent_fitout',
        label: 'A fitout or move 3 to 5 years ago',
        state: 'found',
        strength: 'moderate',
        waived: null,
        evidence: 'A refresh of two floors finished in 2021.',
        date: '2021-09',
        url: NEWS,
        can_reverse: 'Hiring would outgrow the space by 2027.',
      },
      {
        id: 'outsourcing',
        label: 'A real estate outsourcing deal',
        state: 'not_found',
        strength: null,
        waived: null,
        evidence: null,
        date: null,
        url: null,
        can_reverse: null,
      },
      {
        id: 'procurement',
        label: 'Procurement red flags',
        state: 'not_checked',
        strength: null,
        waived: null,
        evidence: null,
        date: null,
        url: null,
        can_reverse: null,
      },
    ],
    property: {
      records: [
        {
          source: 'property_daily',
          kind: 'lease',
          company: 'Northwind Advisory',
          city: 'Perth',
          address: '140 St Georges Terrace',
          building: 'Terrace Tower',
          floor: 'Level 9',
          area_m2: 520,
          lease_start: '2018-07-01',
          lease_end: '2028-06-30',
          happened_on: '2018-07-01',
          published_on: '2018-06-20',
          summary: 'Signed a ten-year lease on level 9.',
          url: 'https://leases.example.org/terrace',
          read_at: '2026-11-30T01:00:00Z',
        },
      ],
      checked: { property_daily: 'found', arealytics: 'off' },
      looked_up_at: '2026-11-30T01:00:00Z',
    },
    office: OFFICE,
    headcount: {
      now: 45,
      projected: 74,
      now_basis: 'confirmed',
      projected_basis: 'estimated',
      source_url: NEWS,
    },
    space: { now_m2: 450, projected_m2: 740 },
    what_changed: { kind: 'new', text: 'New: the first research of this company.' },
    growth: {
      source: 'core_signal',
      source_name: 'Core Signal',
      read_at: '2026-11-27T01:00:00Z',
      read_on: '2026-11-27',
      headcount_now: 128,
      headcount_12m_ago: 94,
      headcount_change_12m: 36.2,
      headcount_au: 121,
      headcount_au_12m_ago: 89,
      au_scope: 'australia',
      headcount_line: headcountLine(),
      open_jobs: 6,
      open_jobs_trend: 'up',
      open_jobs_line: [],
      words: '128 staff, up 36% in 12 months (Core Signal, 27 Nov)',
      added_sign: 'fast_growth',
      company: 'Northwind Holdings Pty Ltd',
      url: 'https://coresignal.com/',
      website: 'northwind-advisory.example',
    },
    growth_problem: null,
    growth_state: 'numbers',
    who_they_are: ['Advises mid-sized companies on tax and audit.'],
    tiers: { a: 75, b: 55, c: 40 },
  }
  return { ...lead, ...changes }
}

/**
 * The states that show the fields the full lead hides: a rejected lead's reason and note, a lead
 * with no Why now or no growth numbers, a failed answer form, the office's other sizes, a
 * Wouldn't call with its reason, and a lead a Reset made a test lead, or one in the recycle bin.
 */
export const FULL_VARIANTS = {
  rejected: {
    status: 'rejected',
    reject_reason: 'bad_timing',
    reject_note: 'They signed last month.',
  },
  noWhyNow: { why_now: null, why_now_skipped: 'budget' },
  growthFailed: {
    growth: null,
    growth_problem: "Core Signal took too long. It didn't answer in time.",
    growth_state: 'failed',
  },
  growthNone: { growth: null, growth_problem: null, growth_state: 'none' },
  formFailed: { form_failed: true },
  noOfficeArea: { office: { ...OFFICE, area_m2: null, area_basis: null } },
  linkedin: {
    facts: { ...fullLead().facts, staff_from_linkedin: true },
  },
  wouldNot: { useful: false, useful_reason: 'competitor' },
  reset: { reset_at: '2026-12-02T23:30:00Z' },
  deleted: { deleted_at: '2026-12-06T03:00:00Z' },
} satisfies Record<string, Partial<LeadDetail>>
