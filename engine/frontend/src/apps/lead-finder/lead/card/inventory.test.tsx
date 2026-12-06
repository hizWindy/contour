/**
 * Where the lead card shows each field of `LeadDetail` (PLAN-V34 T4-1, choices 26 and 27).
 *
 * The made-up lead (`../full-lead.ts`) fills every field, each with words found nowhere else on the
 * card. The test opens the card, reads each place (the header, the warnings, the strip, the
 * actions and each tab, with every fold opened) and checks that each field's words show in the
 * places listed here, and only there. A place that isn't on the page, like the warnings of a lead
 * with none, shows nothing. A field that another state shows, like a rejected lead's reason, is
 * read in that state.
 *
 * The list is typed against `LeadDetail`, so a new field fails the typecheck until it has a line
 * here: shown (where), part of another field, or not shown (and why).
 */
import { screen } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { LeadDetail } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import LeadPage from '../index'
import { FULL_LEAD_ID, FULL_VARIANTS, fullLead } from '../full-lead'

/** The parts of a lead that the card splits up, so each of their fields gets a line. */
const SPLIT = ['facts', 'hubspot', 'why_now', 'office', 'research'] as const
type Split = (typeof SPLIT)[number]

type Field =
  | Exclude<keyof LeadDetail, Split>
  | `facts.${keyof LeadDetail['facts']}`
  | `hubspot.${keyof LeadDetail['hubspot']}`
  | `why_now.${keyof NonNullable<LeadDetail['why_now']>}`
  | `office.${keyof NonNullable<LeadDetail['office']>}`
  | `research.${keyof LeadDetail['research']}`

/**
 * The places of the card: the page's header, the warnings, the strip of key numbers, the actions,
 * and the tabs.
 */
const PLACES = {
  header: { find: () => document.querySelector<HTMLElement>('[data-slot="page-header"]') },
  warnings: { find: () => document.querySelector<HTMLElement>('[data-slot="warnings"]') },
  strip: { find: () => screen.queryByRole('region', { name: 'Key numbers' }) },
  actions: { find: () => document.querySelector<HTMLElement>('[data-slot="lead-actions"]') },
  overview: { tab: 'Overview' },
  facts: { tab: 'Facts' },
  signs: { tab: 'Signs' },
  score: { tab: 'Score and rules' },
  hubspot: { tab: 'HubSpot and look-alikes' },
  findings: { tab: 'Findings' },
} as const satisfies Record<string, { find: () => HTMLElement | null } | { tab: string }>
type Place = keyof typeof PLACES

type Variant = keyof typeof FULL_VARIANTS

/** Words (case matters), or a part of the page. */
type Probe = RegExp | { selector: string }

type Entry =
  /** Shown: its words, the places that show them, and the state that shows them. */
  | { probe: Probe; places: readonly Place[]; variant?: Variant }
  /** Shown as part of another field, like the month in "quiet since March 2025". */
  | { partOf: Field; why: string }
  /** Not on the card, and why. */
  | { notShown: string }

const INVENTORY = {
  // Who and what
  id: { notShown: 'An id. The card uses it in its links, like the one to the print profile.' },
  company: { probe: /Northwind Advisory/, places: ['header'] },
  result: { probe: /\bPass\b/, places: ['header'] },
  stage: { probe: /Active prospect/, places: ['header'] },
  status: { probe: /\bWatching\b/, places: ['header'] },
  origin: { probe: /\bTyped\b/, places: ['header'] },
  is_test: { probe: /Test set/, places: ['header'] },
  created_at: { probe: /Found 6 Dec 2026/, places: ['header'] },
  updated_at: { notShown: 'When the card last changed, for the lists. Not on the card.' },

  // The score
  tier: { probe: /\bB · 67\b/, places: ['strip'] },
  score: { probe: /\b67\b/, places: ['strip', 'score'] },
  score_before_dampeners: { probe: /\b77\b/, places: ['strip', 'score'] },
  score_checked: { probe: /could check 88 of the 100 points/, places: ['score'] },
  score_parts: { probe: /Change and timing/, places: ['score'] },
  band: { notShown: 'The band from before tiers (Investigate). Not on the card yet.' },
  tiers: { probe: { selector: '[data-slot="tier-line"]' }, places: ['strip'] },
  confidence: { probe: /\bMedium\b/, places: ['strip'] },
  confidence_why: { probe: /most key facts are checked/, places: ['strip'] },
  what_changed: { probe: /New: the first research of this company/, places: ['strip'] },
  why_it_fits: { probe: /a city we work in, an industry we serve/, places: ['score'] },
  checks: { probe: /A contact in HubSpot/, places: ['score'] },
  filters: { probe: /Office relevance/, places: ['score'] },
  dampeners: { probe: /A refresh of two floors finished in 2021/, places: ['overview'] },
  excluded: { probe: /Exclusion overridden by Sam Sample/, places: ['warnings'] },
  rules_version: { notShown: 'The rules that judged it. Not on the card yet.' },
  prompt_version: { notShown: "The research's prompts. Not on the card yet." },

  // Why now and the signs
  'why_now.reason': {
    probe: /may choose a fit-out partner this year/,
    places: ['overview'],
  },
  'why_now.likely_next': { probe: /two or three fit-out firms/, places: ['overview'] },
  'why_now.ask': { probe: /Who is leading the search for one office/, places: ['overview'] },
  'why_now.links': { probe: /why\.example\.org/, places: ['overview'] },
  'why_now.when': { probe: /Lease ends June 2028/, places: ['overview'] },
  'why_now.size': { probe: /One floor, sized from the staff/, places: ['overview'] },
  'why_now.confidence': { probe: /High confidence/, places: ['overview'] },
  'why_now.missing': { probe: /No floor plan found/, places: ['overview'] },
  'why_now.dropped': { probe: /It moved in 2014/, places: ['overview'] },
  'why_now.model': { probe: /claude-opus-5-5/, places: ['overview'] },
  'why_now.prompt_version': { notShown: "Why now's prompt. Not on the card yet." },
  'why_now.cost_usd': { probe: /US\$0\.04/, places: ['overview'] },
  'why_now.written_at': { probe: /Written 4 Dec 2026/, places: ['overview'] },
  why_now_skipped: {
    probe: /the money for this company ran out first/,
    places: ['overview'],
    variant: 'noWhyNow',
  },
  triggers: { probe: /hiring 12 advisers/, places: ['signs'] },
  'facts.triggers': {
    partOf: 'triggers',
    why: "The research's signs. The card shows them with their points, as `triggers`.",
  },
  'facts.boosters': { probe: /Raised A\$4M from its partners/, places: ['signs'] },

  // People and what to say
  'facts.decision_makers': {
    probe: /Jo Sample/,
    places: ['strip', 'overview'],
  },
  signalhire_people: { probe: /Pat Example/, places: ['overview'] },
  contact_role: { probe: /Head of Property/, places: ['strip'] },
  contact_roles: { probe: /Managing Partner, Workplace Lead/, places: ['overview'] },
  'facts.fitout_contractors': { probe: /Harbour Fitouts/, places: ['overview'] },
  contour_angle: { probe: /One office for every team/, places: ['overview'] },
  opening_line: { probe: /Is one office for everyone on the cards/, places: ['overview'] },
  'facts.talking_points': { probe: /Room to grow the tax practice/, places: ['overview'] },
  summary: { probe: /joining three floors into one/, places: ['overview'] },
  'facts.contact_role': { partOf: 'contact_role', why: "The research's copy of `contact_role`." },
  'facts.contact_roles': {
    partOf: 'contact_roles',
    why: "The research's copy of `contact_roles`.",
  },
  'facts.contour_angle': {
    partOf: 'contour_angle',
    why: "The research's copy of `contour_angle`.",
  },
  'facts.opening_line': { partOf: 'opening_line', why: "The research's copy of `opening_line`." },
  'facts.summary': { partOf: 'summary', why: "The research's copy of `summary`." },

  // Staff and growth
  'facts.staff_in_city': { probe: /\b45\b/, places: ['strip', 'overview', 'facts'] },
  'facts.staff_from_linkedin': {
    probe: /on LinkedIn/,
    places: ['strip', 'facts'],
    variant: 'linkedin',
  },
  'facts.staff_projected': { probe: /\b74\b/, places: ['strip', 'overview'] },
  headcount: {
    partOf: 'facts.staff_in_city',
    why: 'The staff now and in 24 months, from the facts: "45 staff confirmed", "74 staff estimated".',
  },
  fact_sources: { probe: /The staff numbers differ/, places: ['facts'] },
  growth: { probe: /\b128\b/, places: ['strip', 'overview'] },
  growth_problem: {
    probe: /Core Signal took too long/,
    places: ['overview'],
    variant: 'growthFailed',
  },
  growth_state: {
    probe: /No growth numbers from Core Signal for this company/,
    places: ['overview'],
    variant: 'growthNone',
  },
  'facts.open_roles': { probe: /As of 28 Nov 2026/, places: ['facts'] },
  'facts.growth_plan': { probe: /Will need about 800 m²/, places: ['facts'] },
  'facts.size_needed_m2': {
    partOf: 'facts.growth_plan',
    why: 'The size in "Will need about 800 m²".',
  },
  'facts.growth_by': { probe: /by mid-2028/, places: ['facts'] },

  // The office
  'office.address': { probe: /140 St Georges Terrace/, places: ['overview'] },
  'office.building': { probe: /Terrace Tower/, places: ['overview'] },
  'office.floor': { probe: /Level 9/, places: ['overview'] },
  'office.area_m2': { probe: /\b520 m²/, places: ['strip', 'overview'] },
  'office.area_basis': { probe: /520 m² confirmed/, places: ['overview'] },
  'office.since_words': { probe: /At this address since at least 2016/, places: ['overview'] },
  'office.since': { partOf: 'office.since_words', why: 'The year in its words.' },
  'office.lease_end': { probe: /30 June 2028/, places: ['overview'] },
  'office.lease_end_basis': { probe: /30 June 2028 confirmed/, places: ['overview'] },
  'office.fitout_by': { probe: /Quay Projects/, places: ['overview'] },
  'office.source': { probe: /from Property Daily/i, places: ['strip', 'overview'] },
  office_m2: { probe: /\b550 m²/, places: ['strip', 'facts'], variant: 'noOfficeArea' },
  office_m2_estimated: { partOf: 'office_m2', why: 'The "about" before the size.' },
  'facts.office_m2': { probe: /\b550 m²/, places: ['facts'] },
  space: { probe: /\b740 m²/, places: ['strip', 'overview'] },
  fitout_aud: { probe: /A\$825,000/, places: ['facts'] },
  property: { probe: /Signed a ten-year lease on level 9/, places: ['overview'] },
  'facts.office_since': { probe: /2015-03/, places: ['facts'] },
  'facts.last_fitout': { probe: /2019-08/, places: ['facts'] },

  // The facts
  'facts.name': { probe: /Northwind Holdings Pty Ltd/, places: ['facts'] },
  'facts.website': { probe: /northwind-advisory\.example/, places: ['facts'] },
  'facts.city': { probe: /\bPerth\b/, places: ['header', 'strip', 'facts'] },
  'facts.industry': { probe: /Professional services/, places: ['header', 'facts'] },
  'facts.industry_group': { notShown: "The industry's group. Results filters by it." },
  'facts.owner': { probe: /Privately owned, Australian/, places: ['facts'] },
  'facts.local_team_runs_project': { probe: /Local team runs the project/, places: ['facts'] },
  'facts.healthy': { probe: /Healthy business/, places: ['facts'] },
  'facts.office_matters': { probe: /The office matters/, places: ['facts'] },
  'facts.expected_move': { probe: /Early 2028/, places: ['facts'] },
  'facts.tier_group': {
    notShown: 'Which set of tiers scored it. The score parts say what counted.',
  },
  'facts.tender_only': {
    notShown: 'Whether it buys only by tender. The Research report shows it.',
  },
  'facts.dampeners': {
    partOf: 'dampeners',
    why: "The research's dampeners. The card shows them with their strength, as `dampeners`.",
  },
  'facts.who_they_are': { partOf: 'who_they_are', why: "The research's copy of `who_they_are`." },
  who_they_are: { notShown: 'What the company does. Not on the card yet.' },
  from_hubspot: { probe: /HubSpot lists 41 contacts/, places: ['facts'] },
  from_signalhire: { probe: /Signal Hire lists 46 people/, places: ['facts'] },
  signalhire_company: { probe: /NORTHWIND ADVISORY/, places: ['facts'] },
  form_failed: { probe: /Facts missing\./, places: ['warnings'], variant: 'formFailed' },

  // HubSpot
  'hubspot.status': { probe: /In HubSpot, quiet since March 2025/, places: ['header', 'hubspot'] },
  'hubspot.last_activity': {
    partOf: 'hubspot.status',
    why: 'The month in "quiet since March 2025".',
  },
  'hubspot.name': { probe: /NW Advisory Group/, places: ['hubspot'] },
  'hubspot.owner': { probe: /Owner: Riley Sample/, places: ['hubspot'] },
  'hubspot.open_deals': { probe: /Level 3 refresh, 2021/, places: ['hubspot'] },
  'hubspot.last_dissolved': { probe: /Last deal dissolved 2 May 2023/, places: ['hubspot'] },
  'hubspot.candidates': { probe: /Northwind Partners/, places: ['hubspot'] },
  'hubspot.confirmed_by': { probe: /Settled by Alex Sample/, places: ['hubspot'] },
  'hubspot.hubspot_id': { notShown: "HubSpot's id. The card uses it to settle a match." },
  'hubspot.matched_by': {
    notShown: 'How the match was found, like by the website. Not on the card.',
  },

  // The research
  'research.cost_usd': { probe: /US\$0\.62/, places: ['findings'] },
  'research.cap_usd': { probe: /US\$2\.50/, places: ['findings'] },
  'research.web_searches': { probe: /7 web searches/, places: ['findings'] },
  'research.claude_requests': {
    notShown: 'How many requests went to Claude. The cost says enough.',
  },
  'research.angles_from_memory': {
    notShown: 'Which angles came from memory. Each note says "From memory".',
  },
  notes: { probe: /plans one office for its three teams/, places: ['findings'] },
  dropped: { probe: /a 2019 page about another Northwind/, places: ['findings'] },
  problems: { probe: /One page timed out/, places: ['findings'] },
  run_id: { probe: /Open the run that found it/, places: ['findings'] },
  previous: { probe: /4 Mar 2026/, places: ['findings'] },
  rivals: { probe: /Southern Cross Advisory/, places: ['findings'] },

  // What the team did with it
  reject_reason: { probe: /Rejected: Bad timing/, places: ['warnings'], variant: 'rejected' },
  reject_note: { probe: /They signed last month/, places: ['warnings'], variant: 'rejected' },
  note: { notShown: "The team's note on the lead. Not on the card yet." },
  useful: { probe: { selector: 'button[aria-pressed="true"]' }, places: ['actions'] },
  useful_reason: { probe: /Wouldn't call: A competitor/, places: ['actions'], variant: 'wouldNot' },
} as const satisfies Record<Field, Entry>

/**
 * The words a person sees in `element`: hidden screen-reader words left out, and a space between
 * the words of two parts ("B · 67"), but none inside one part ("US$0.04").
 */
function shownText(element: HTMLElement): string {
  const copy = element.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.sr-only').forEach((node) => {
    node.remove()
  })
  let text = ''
  let parent: Node | null = null
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    text += (node.parentNode === parent ? '' : ' ') + (node.textContent ?? '')
    parent = node.parentNode
  }
  return text.replace(/\s+/g, ' ')
}

/** Opens every fold in `element`, like the score's parts and the months of growth. */
async function openFolds(user: UserEvent, element: HTMLElement): Promise<void> {
  for (;;) {
    const closed = element.querySelector<HTMLElement>(
      '[data-slot="collapsible-trigger"][aria-expanded="false"]',
    )
    if (!closed) return
    await user.click(closed)
  }
}

function shows(probe: Probe, element: HTMLElement): boolean {
  return probe instanceof RegExp
    ? probe.test(shownText(element))
    : element.querySelector(probe.selector) !== null
}

type Shown = Extract<Entry, { probe: Probe }>

/** The fields the `variant` lead shows, each with where. */
function shownIn(variant: Variant | 'full'): [Field, Shown][] {
  return (Object.entries(INVENTORY) as [Field, Entry][]).flatMap(([field, entry]) =>
    'probe' in entry && (entry.variant ?? 'full') === variant ? [[field, entry]] : [],
  )
}

/** Opens the card for `lead`, reads each place, and says where each field's words show. */
async function placesOf(
  lead: LeadDetail,
  fields: [Field, Shown][],
): Promise<Record<string, Place[]>> {
  mockApi({
    [`/api/v1/lead-finder/leads/${FULL_LEAD_ID}`]: lead,
    [`/api/v1/lead-finder/leads/${FULL_LEAD_ID}/similar`]: {
      basis: 'none',
      note: 'No profile yet.',
      deals: [],
      leads: [],
    },
    '/api/v1/lead-finder/rules': {
      version: 'r1',
      criteria: { triggers: { consultant_window_months: 18 }, boosters: [] },
      watchlist: { tbc: [] },
    },
  })
  const { user } = renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadPage />} />
    </Routes>,
    { route: `/leads/${FULL_LEAD_ID}` },
  )
  await screen.findByRole('heading', { level: 1, name: lead.company })
  const found: Record<string, Place[]> = Object.fromEntries(fields.map(([field]) => [field, []]))
  for (const [place, how] of Object.entries(PLACES) as [Place, (typeof PLACES)[Place]][]) {
    let element: HTMLElement | null
    if ('tab' in how) {
      await user.click(screen.getByRole('tab', { name: how.tab }))
      element = screen.getByRole('tabpanel', { name: how.tab })
      await openFolds(user, element)
      // The look-alikes load on their own: wait for them, so the tab is whole.
      if (place === 'hubspot') await screen.findByText('No profile yet.')
    } else {
      element = how.find()
    }
    if (!element) continue
    for (const [field, entry] of fields) {
      if (shows(entry.probe, element)) found[field]?.push(place)
    }
  }
  return found
}

const VARIANTS = ['full', ...(Object.keys(FULL_VARIANTS) as Variant[])] as const

describe('the lead card shows each field', () => {
  it('lists every field of LeadDetail', () => {
    const lead = fullLead()
    const fields = Object.entries(lead).flatMap(([key, value]) =>
      (SPLIT as readonly string[]).includes(key) && value !== null && typeof value === 'object'
        ? Object.keys(value).map((inner) => `${key}.${inner}`)
        : [key],
    )
    expect(Object.keys(INVENTORY).sort()).toEqual(fields.sort())
  })

  it('names a field with its own line for each part of another', () => {
    for (const entry of Object.values(INVENTORY) as Entry[]) {
      if ('partOf' in entry) expect(INVENTORY[entry.partOf]).not.toHaveProperty('partOf')
    }
  })

  it.each(VARIANTS)(
    'in its places, with the %s lead',
    async (variant) => {
      const fields = shownIn(variant)
      expect(fields.length).toBeGreaterThan(0)
      const lead = variant === 'full' ? fullLead() : fullLead(FULL_VARIANTS[variant])
      const found = await placesOf(lead, fields)
      expect(found).toEqual(
        Object.fromEntries(fields.map(([field, entry]) => [field, [...entry.places]])),
      )
    },
    30_000,
  )
})
