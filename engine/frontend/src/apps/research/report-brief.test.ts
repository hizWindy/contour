/**
 * The Research report read as a brief, without a page (PLAN-V32 T3-4): the short dates, the plain
 * verdicts, the likely project against the lead card's own size line, the six fit-out rows (each
 * found or "Not found"), what changed, who they are, what isn't known yet, the HubSpot marks and
 * the call prep key. Made-up names only: Northwind, Dana Reid, Priya Nair. Today is 5 Dec 2026.
 */
import { describe, expect, it } from 'vitest'
import type { CompanyReport, ReportSign, ReportSize } from '@/api/types'
import {
  answerOf,
  callPrepKey,
  factValueWords,
  fitoutMoney,
  fitoutRows,
  growthExtras,
  likelyProject,
  markOf,
  notKnownYet,
  staffOf,
  whatChanged,
  whenWords,
  whoTheyAre,
  type FitoutRow,
} from './report-brief'
import { companyReport, LEAD_ID, oldCompanyReport, person } from './test-reports'

const TODAY = '2026-12-05'

function rowOf(rows: readonly FitoutRow[], id: FitoutRow['id']): FitoutRow {
  const found = rows.find((one) => one.id === id)
  if (!found) throw new Error(`No ${id} row`)
  return found
}

function size(overrides: Partial<ReportSize> = {}): ReportSize {
  return {
    m2: 3400,
    estimated: true,
    fitout_aud: '5100000',
    basis: 'staff',
    staff: 340,
    m2_per_staff: 10,
    rate_per_m2_aud: '1500',
    needed_by: null,
    text: 'About 3,400 m², about $5.1M fitout (estimated: 340 staff x 10 m² x $1,500 per m²).',
    source_url: null,
    ...overrides,
  }
}

/** The page's words in the lead card's own way of writing them: "$5.1M", "x", "$750k". */
function asCardWrites(text: string): string {
  return text
    .replaceAll('A$', '$')
    .replaceAll('×', 'x')
    .replace(/(\d)K\b/g, '$1k')
}

describe('whenWords: dates are short words, never raw (choice 29)', () => {
  it.each([
    ['2026-11-14', '14 Nov'],
    ['2026-06', 'Jun'],
    ['2027-06', 'Jun 2027'],
    ['2025-08-01', '1 Aug 2025'],
    ['2017', '2017'],
    ['mid 2027', 'mid 2027'],
    ['', ''],
  ])('reads %j as %j', (value, words) => {
    expect(whenWords(value, TODAY)).toBe(words)
  })

  it('adds the year when asked, and never makes a month into a day', () => {
    expect(whenWords('2026-11-14', TODAY, true)).toBe('14 Nov 2026')
    expect(whenWords('2028-03', TODAY, true)).toBe('Mar 2028')
    expect(whenWords('2026-13', TODAY)).toBe('2026-13')
  })
})

describe('answerOf: the plain verdict and one sentence (choice 25)', () => {
  it.each([
    ['pass', 'Worth a call now'],
    ['director_review', 'Check with a director first'],
    ['watch', 'Not yet, check again later'],
    ['drop', 'Not a fit for now'],
  ] as const)('says %s as %j', (result, verdict) => {
    expect(answerOf(companyReport({ result })).verdict).toBe(verdict)
  })

  it('gives the Why now reason, with the pages it rests on', () => {
    const answer = answerOf(companyReport())
    expect(answer.sentence).toBe(
      'Hiring 40 people in Melbourne, its lease ends in March 2028, and no new office or advisor is picked yet.',
    )
    expect(answer.links).toEqual(['https://news.example.com/northwind-hiring'])
    expect(answer.fromSummary).toBe(false)
  })

  it('gives each page the reason rests on once', () => {
    const link = 'https://news.example.com/northwind-hiring'
    const base = companyReport().why_now
    const twice = companyReport({ why_now: base ? { ...base, links: [link, link] } : null })
    expect(answerOf(twice).links).toEqual([link])
  })

  it('gives a Drop its reason when the report has one', () => {
    const answer = answerOf(
      companyReport({ result: 'drop', left_out: 'Law firm. Its site says it is a law firm.' }),
    )
    expect(answer.sentence).toBe('Law firm. Its site says it is a law firm.')
    expect(answer.links).toEqual([])
    // A Pass never shows a reason to leave it out.
    expect(answerOf(companyReport({ left_out: 'Old words.' })).sentence).not.toBe('Old words.')
  })

  it('falls back to the summary with no Why now', () => {
    const answer = answerOf(companyReport({ why_now: null }))
    expect(answer.sentence).toBe(
      'Northwind is hiring 40 staff in Melbourne this year and has outgrown its office.',
    )
    expect(answer.fromSummary).toBe(true)
  })
})

describe('likelyProject: the lead card and the report agree (choice 25)', () => {
  it('says the size and value in one line, and how it was worked out', () => {
    expect(likelyProject(size(), TODAY)).toEqual({
      line: 'About 3,400 m² · about A$5.1M',
      how: '340 staff × 10 m² × A$1,500 per m². A guide, not a quote.',
    })
  })

  it.each([
    ['from the staff', size()],
    [
      'from the staff, a LinkedIn count doubled',
      size({
        text: 'About 3,400 m², about $5.1M fitout (estimated: 170 on LinkedIn x 2 = 340 staff x 10 m² x $1,500 per m²).',
      }),
    ],
    [
      "from the office's own size",
      size({
        m2: 2500,
        estimated: false,
        fitout_aud: '3750000',
        basis: 'research',
        staff: null,
        m2_per_staff: null,
        text: '2,500 m² (confirmed: property.example.com), about $3.8M fitout at $1,500 per m².',
      }),
    ],
    [
      'from the size it says it will need',
      size({
        m2: 4000,
        fitout_aud: '6000000',
        basis: 'growth',
        staff: null,
        m2_per_staff: null,
        needed_by: '2027-06',
        text: 'About 4,000 m² needed after its growth by June 2027, about $6M fitout (estimated: the size it says it will need x $1,500 per m²).',
      }),
    ],
    [
      'under a million',
      size({
        m2: 500,
        fitout_aud: '750000',
        staff: 50,
        text: 'About 500 m², about $750k fitout (estimated: 50 staff x 10 m² x $1,500 per m²).',
      }),
    ],
    [
      'half up on the exact amount',
      size({
        m2: 3433,
        fitout_aud: '5149500',
        basis: 'other',
        staff: null,
        m2_per_staff: null,
        text: 'About 3,433 m², about $5.1M fitout (estimated).',
      }),
    ],
  ])('matches the lead card’s size line %s', (_, part) => {
    const project = likelyProject(part, TODAY)
    expect(project).not.toBeNull()
    const card = part.text ?? ''
    const [m2, money] = asCardWrites(project?.line ?? '').split(' · ')
    // The m² and the fit-out value are the card's own, rounded the card's way.
    expect(card.toLowerCase()).toContain(m2?.toLowerCase())
    expect(card).toContain(money?.replace(/^about /, 'about ') ?? 'missing')
    if (part.basis === 'staff') {
      // "340 staff x 10 m² x $1,500 per m²": the card's working, word for word.
      expect(card).toContain(
        asCardWrites(project?.how ?? '').replace(/\. A guide, not a quote\.$/, ''),
      )
    }
    expect(project?.how).toMatch(/A guide, not a quote\.$/)
  })

  it('says when a growth size is needed by, in short words', () => {
    expect(
      likelyProject(size({ basis: 'growth', needed_by: '2027-06', staff: null }), TODAY)?.how,
    ).toBe('The size it says it will need by Jun 2027 × A$1,500 per m². A guide, not a quote.')
  })

  it('rounds the value as the backend’s money() does', () => {
    expect(fitoutMoney('5100000')).toBe('A$5.1M')
    expect(fitoutMoney('5150000')).toBe('A$5.2M')
    expect(fitoutMoney('6000000')).toBe('A$6M')
    expect(fitoutMoney('1000000')).toBe('A$1M')
    expect(fitoutMoney('999499')).toBe('A$999K')
    expect(fitoutMoney('750000')).toBe('A$750K')
    expect(fitoutMoney('not money')).toBeNull()
  })

  it('has none without a size: the page says "Size not known yet"', () => {
    expect(likelyProject(null, TODAY)).toBeNull()
    expect(likelyProject(undefined, TODAY)).toBeNull()
  })
})

describe('fitoutRows: six rows, each found or "Not found" (choice 26)', () => {
  it('gives the six rows in their order, with each finding and its source', () => {
    const rows = fitoutRows(companyReport(), TODAY)
    expect(rows.map((row) => [row.label, row.lines])).toEqual([
      [
        'Office and lease',
        [
          'Level 4, 12 Sample Street, Melbourne',
          '2,500 m² · about 7 m² a person · lease ends Mar 2028',
        ],
      ],
      ['Last fit-out', ['Mar 2018, 8 years old · in its office since 2015']],
      ['Advisors', []],
      ['How they buy', ['Hires firms directly.']],
      ['Workplace plans', ['Asked staff back to the office four days a week.']],
      ['They care about', ['Its careers page talks about culture and a 5 star NABERS rating.']],
    ])
    expect(rowOf(rows, 'office').sources).toEqual([
      { source: 'property_daily', url: 'https://property.example.com/northwind-lease' },
    ])
    expect(rowOf(rows, 'fitout').note).toBe('More than 5 years at one address')
    expect(rowOf(rows, 'plans').note).toBe('A refit where they are is a job too.')
    // A row with nothing found has no source and no note: the page says "Not found".
    expect(rowOf(rows, 'advisors')).toEqual({
      id: 'advisors',
      label: 'Advisors',
      lines: [],
      note: null,
      sources: [],
    })
  })

  it('keeps every row for a report saved before PLAN-V32, mostly "Not found"', () => {
    const rows = fitoutRows(oldCompanyReport(), TODAY)
    expect(rows).toHaveLength(6)
    expect(rows.map((row) => row.lines.length > 0)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
    ])
    // Its own words are kept: "About 3,000 m²", with no address or room.
    expect(rowOf(rows, 'office').lines).toEqual(['About 3,000 m²'])
  })

  it('says a lease that has ended, and an advisor already picked', () => {
    const body = companyReport({
      facts: [
        { key: 'lease_end', label: 'Lease end', value: '2026-06', source: 'web' },
        { key: 'office_m2', label: 'Office size', value: '2,500', source: 'web' },
      ],
      room: null,
      signs: [
        {
          kind: 'tenant_advisor',
          label: 'A tenant advisor is picked',
          what_happened: 'Picked a tenant rep to look at options.',
          date: '2026-10-01',
          points: 10,
          source: 'web',
          source_url: 'https://news.example.com/northwind-advisor',
          checked: true,
        },
      ],
    })
    const rows = fitoutRows(body, TODAY)
    expect(rowOf(rows, 'office').lines).toEqual(['2,500 m² · lease ended Jun 2026'])
    expect(rowOf(rows, 'advisors').lines).toEqual(['Picked a tenant rep to look at options.'])
    expect(rowOf(rows, 'advisors').note).toBe(
      'One is already picked, so the clock is running. The way in may be through them.',
    )
    // A lease that ends this month hasn't ended yet.
    const thisMonth = fitoutRows(
      companyReport({
        facts: [{ key: 'lease_end', label: 'Lease end', value: '2026-12', source: 'web' }],
        room: null,
      }),
      TODAY,
    )
    expect(rowOf(thisMonth, 'office').lines).toEqual(['Lease ends Dec 2026'])
  })

  it('says how they buy from a red flag, a tender portal, or no red flag', () => {
    const flagged = companyReport({
      dampeners: [
        {
          id: 'procurement',
          label: 'Procurement red flags',
          evidence: 'Buys fit-outs at the lowest price',
          state: 'found',
          strength: 'moderate',
          source: 'web',
          source_url: 'https://news.example.com/northwind-tender',
        },
      ],
      facts: [{ key: 'tender_only', label: 'Tender only', value: 'Yes', source: 'web' }],
    })
    expect(rowOf(fitoutRows(flagged, TODAY), 'buying').lines).toEqual([
      'Buys fit-outs at the lowest price. Buys fit-outs only through tender portals.',
    ])
    const clear = companyReport({ boosters: [] })
    expect(rowOf(fitoutRows(clear, TODAY), 'buying').lines).toEqual([
      'No red flag found in how they buy.',
    ])
    const tenderNo = companyReport({ boosters: [], dampeners: [] })
    expect(rowOf(fitoutRows(tenderNo, TODAY), 'buying').lines).toEqual([
      'Not only through tender portals.',
    ])
  })

  it('names a fit-out the rules count against, and a year still to come has no age', () => {
    const recent = companyReport({
      facts: [{ key: 'last_fitout', label: 'Last fit-out', value: '2024', source: 'web' }],
      signs: [],
      dampeners: [
        {
          id: 'recent_fitout',
          label: 'A fitout or move in that city in the last 5 years',
          evidence: 'Fitted out its office in 2024.',
          state: 'found',
          strength: 'strong',
          source: 'web',
        },
      ],
    })
    const row = rowOf(fitoutRows(recent, TODAY), 'fitout')
    expect(row.lines).toEqual(['2024, 2 years old'])
    expect(row.note).toBe('A fitout or move in that city in the last 5 years')
    const planned = companyReport({
      facts: [{ key: 'last_fitout', label: 'Last fit-out', value: '2027', source: 'web' }],
      signs: [],
    })
    expect(rowOf(fitoutRows(planned, TODAY), 'fitout').lines).toEqual(['2027'])
  })
})

describe('whatChanged: the dated signs, newest first (choice 26)', () => {
  it('leaves out what the rows or Growth say, and dates still to come', () => {
    const signs = whatChanged(companyReport().signs ?? [], TODAY)
    expect(signs.map((sign) => [sign.date, sign.what_happened])).toEqual([
      ['2026-11-14', 'New CEO, from a larger rival.'],
      ['2026-10-12', 'Hiring 40 staff in Melbourne this year.'],
      ['2026-09-20', 'Won a national contract with a large retailer.'],
    ])
  })

  it('leaves out Core Signal’s growth, which Growth shows, and an undated sign', () => {
    const base: ReportSign = {
      kind: 'fast_growth',
      label: 'Fast growth',
      what_happened: 'Up 13% in 12 months.',
      date: '2026-11-27',
      points: 25,
      source: 'core_signal',
      source_url: 'https://coresignal.com/',
      checked: true,
    }
    expect(whatChanged([base, { ...base, source: 'web', date: null }], TODAY)).toEqual([])
  })
})

describe('the rest of the brief', () => {
  it('gives up to 3 points on who they are, or the summary of an older report', () => {
    expect(whoTheyAre(companyReport(), false)).toHaveLength(3)
    expect(whoTheyAre(oldCompanyReport(), false)).toEqual([
      'Northwind is hiring 40 staff in Melbourne this year and has outgrown its office.',
    ])
    // The answer already says the summary: not twice.
    expect(whoTheyAre(oldCompanyReport(), true)).toEqual([])
  })

  it('says what is not known yet in plain words', () => {
    expect(notKnownYet(['No decision maker named'])).toBe('who decides')
    expect(notKnownYet(['No office size found', 'No lease end or move-in year found'])).toBe(
      'the office size and the lease end or move-in year',
    )
    expect(notKnownYet([])).toBeNull()
    expect(notKnownYet(null)).toBeNull()
  })

  it('gives a fact its unit and its date in words, in All sources', () => {
    const [staff, , size, lease] = companyReport().facts ?? []
    expect(staff && factValueWords(staff, TODAY)).toBe('340')
    expect(size && factValueWords(size, TODAY)).toBe('2,500 m²')
    expect(lease && factValueWords(lease, TODAY)).toBe('Mar 2028')
    const [, older] = oldCompanyReport().facts ?? []
    expect(older && factValueWords(older, TODAY)).toBe('About 3,000 m²')
  })

  it('gives the header its staff', () => {
    expect(staffOf(companyReport())).toBe('about 340 staff')
    const confirmed = companyReport({
      facts: [
        {
          key: 'staff_in_city',
          label: 'Staff',
          value: '1,200',
          source: 'web',
          certainty: 'confirmed',
        },
      ],
    })
    expect(staffOf(confirmed)).toBe('1,200 staff')
    expect(staffOf(companyReport({ facts: [] }))).toBeNull()
  })

  it('gives each person their HubSpot mark in words', () => {
    expect(
      markOf(
        person({
          hubspot_mark: 'in_hubspot',
          hubspot_matches: 1,
          last_call_at: '2026-11-03T00:30:00Z',
          last_call_outcome: 'No answer',
        }),
        TODAY,
      ),
    ).toEqual({ mark: 'in_hubspot', head: 'In HubSpot', tail: 'last call 3 Nov, no answer' })
    expect(markOf(person({ hubspot_mark: 'in_hubspot', hubspot_matches: 1 }), TODAY)?.tail).toBe(
      'no call yet',
    )
    expect(markOf(person(), TODAY)?.head).toBe('Not in HubSpot yet')
    expect(markOf(person({ hubspot_mark: 'two_or_more', hubspot_matches: 3 }), TODAY)?.head).toBe(
      '3 people with this name in HubSpot',
    )
    expect(markOf(person({ name: null, hubspot_mark: 'no_name' }), TODAY)?.head).toBe(
      'No name found yet',
    )
    // No Companies tick: the server sends no mark, and none is shown.
    expect(markOf(person({ hubspot_mark: null }), TODAY)).toBeNull()
  })

  it('gives Growth the open roles and money raised, or none', () => {
    expect(growthExtras(companyReport()).map((extra) => [extra.label, extra.value])).toEqual([
      ['Open roles', '12 office roles in Melbourne'],
      ['Money raised', 'Raised A$20M from investors in August.'],
    ])
    expect(growthExtras(oldCompanyReport()).map((extra) => extra.value)).toEqual([null, null])
  })

  it('opens call prep by the HubSpot id, or as a found company for a good lead', () => {
    const body: Pick<CompanyReport, 'lead_id' | 'result'> = { lead_id: LEAD_ID, result: 'pass' }
    expect(callPrepKey({ hubspot_id: '5550123' }, body, true)).toBe('5550123')
    expect(callPrepKey({ hubspot_id: null }, body, true)).toBe(`lead:${LEAD_ID}`)
    expect(callPrepKey({ hubspot_id: null }, { ...body, result: 'director_review' }, true)).toBe(
      `lead:${LEAD_ID}`,
    )
    expect(callPrepKey({ hubspot_id: null }, { ...body, result: 'watch' }, true)).toBeNull()
    expect(callPrepKey({ hubspot_id: null }, { ...body, result: 'drop' }, true)).toBeNull()
    expect(callPrepKey({ hubspot_id: '5550123' }, { ...body, result: 'drop' }, true)).toBe(
      '5550123',
    )
  })

  it('opens a found company only for a person who may see the Lead Finder', () => {
    const body: Pick<CompanyReport, 'lead_id' | 'result'> = { lead_id: LEAD_ID, result: 'pass' }
    expect(callPrepKey({ hubspot_id: null }, body, false)).toBeNull()
    expect(callPrepKey({ hubspot_id: '5550123' }, body, false)).toBe('5550123')
  })

  it('shows no fact ids in any line it makes', () => {
    const body = companyReport()
    const lines = [
      ...fitoutRows(body, TODAY).flatMap((row) => [...row.lines, row.note ?? '']),
      answerOf(body).sentence ?? '',
      likelyProject(body.size, TODAY)?.line ?? '',
      likelyProject(body.size, TODAY)?.how ?? '',
      ...whoTheyAre(body, false),
    ]
    // No code like C1 or W2 (choice 29): where a line came from is said in words.
    expect(lines.join('\n')).not.toMatch(/\b[CFRW]\d{1,3}\b/)
  })
})
