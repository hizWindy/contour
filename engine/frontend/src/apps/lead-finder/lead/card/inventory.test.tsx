/**
 * Where the lead card shows each field of `LeadDetail` (PLAN-V34 T4-1 and T4-4, choices 26 and
 * 27).
 *
 * The made-up lead (`../full-lead.ts`) fills every field, each with words found nowhere else on the
 * card. The test opens the card, reads each place (the header, the warnings, the strip, the
 * actions and each tab, with every fold opened) and checks that each field's words show in the
 * places listed here, and only there. A place that isn't on the page, like the warnings of a lead
 * with none, shows nothing. A field that another state shows, like a rejected lead's reason, is
 * read in that state.
 *
 * Each field is said once (choice 27): in one place, or in the strip and its home tab for the
 * five key numbers. The few said in more places give the reason (`also`).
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
  why: { tab: 'Why call now' },
  who: { tab: 'Who to call' },
  size: { tab: 'Size and office' },
  score: { tab: 'Score and checks' },
  facts: { tab: 'Facts' },
  hubspot: { tab: 'HubSpot and research' },
} as const satisfies Record<string, { find: () => HTMLElement | null } | { tab: string }>
type Place = keyof typeof PLACES
type TabPlace = { [P in Place]: (typeof PLACES)[P] extends { tab: string } ? P : never }[Place]

type Variant = keyof typeof FULL_VARIANTS

/** Words (case matters), or a part of the page. */
type Probe = RegExp | { selector: string }

type Entry =
  /**
   * Shown: its words, the places that show them, and the state that shows them. `also` says why
   * it is in more places than one, or than the strip and its home tab.
   */
  | { probe: Probe; places: readonly Place[]; variant?: Variant; also?: string }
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
  // PLAN-V34 Part 1: a lead a Reset made a test lead says when, instead of Test set.
  reset_at: { probe: /Reset 3 Dec/, places: ['header'], variant: 'reset' },
  deleted_at: { probe: /\bDeleted\b/, places: ['header'], variant: 'deleted' },
  created_at: { probe: /Found 6 Dec 2026/, places: ['header'] },
  updated_at: { notShown: 'When the card last changed, for the lists. Not on the card.' },

  // The score
  tier: { probe: /\bB · 67\b/, places: ['strip'] },
  score: { probe: /\b67\b/, places: ['strip', 'score'] },
  score_before_dampeners: { probe: /\b77\b/, places: ['strip', 'score'] },
  score_checked: { probe: /could check 88 of the 100 points/, places: ['score'] },
  score_parts: { probe: /Change and timing/, places: ['score'] },
  band: { probe: /band from before the tiers: Investigate/, places: ['score'] },
  tiers: { probe: { selector: '[data-slot="tier-line"]' }, places: ['strip'] },
  confidence: { probe: /\bMedium\b/, places: ['strip'] },
  confidence_why: { probe: /most key facts are checked/, places: ['strip'] },
  what_changed: { probe: /New: the first research of this company/, places: ['strip'] },
  why_it_fits: { probe: /a city we work in, an industry we serve/, places: ['score'] },
  checks: { probe: /A contact in HubSpot/, places: ['score'] },
  filters: { probe: /Office relevance/, places: ['score'] },
  dampeners: { probe: /A refresh of two floors finished in 2021/, places: ['score'] },
  excluded: { probe: /Exclusion overridden by Sam Sample/, places: ['warnings'] },
  rules_version: { probe: /rules-2026-12-01/, places: ['score'] },
  prompt_version: { probe: /prompts-7f3a/, places: ['score'] },

  // Why now and the signs
  'why_now.reason': { probe: /may choose a fit-out partner this year/, places: ['why'] },
  'why_now.likely_next': { probe: /two or three fit-out firms/, places: ['why'] },
  'why_now.ask': { probe: /Who is leading the search for one office/, places: ['who'] },
  'why_now.links': { probe: /why\.example\.org/, places: ['why'] },
  'why_now.when': { probe: /Lease ends June 2028/, places: ['why'] },
  'why_now.size': { probe: /estimated in the research/, places: ['size'] },
  'why_now.confidence': { probe: /High confidence/, places: ['why'] },
  'why_now.missing': { probe: /No floor plan found/, places: ['why'] },
  'why_now.dropped': { probe: /It moved in 2014/, places: ['why'] },
  'why_now.model': { probe: /claude-opus-5-5/, places: ['score'] },
  'why_now.prompt_version': { probe: /why-v9/, places: ['score'] },
  'why_now.cost_usd': { probe: /US\$0\.04/, places: ['why'] },
  'why_now.written_at': { probe: /Written by AI on 4 Dec 2026/, places: ['why'] },
  why_now_skipped: {
    probe: /the money for this company ran out first/,
    places: ['why'],
    variant: 'noWhyNow',
  },
  triggers: { probe: /hiring 12 advisers/, places: ['why'] },
  // When to call (T6-3): with the return-to-office and merger signs, which are `triggers`.
  'facts.sublease': { probe: /Level 12, about 1,200 m²/, places: ['why'] },
  'facts.triggers': {
    partOf: 'triggers',
    why: "The research's signs. The card shows them with their points, as `triggers`.",
  },
  'facts.boosters': { probe: /Raised A\$4M from its partners/, places: ['why'] },

  // People and what to say
  // Who to call's one list (T5-5, choice 36): a row a person from the four sources below.
  people: { probe: /Jo Sample/, places: ['strip', 'who'] },
  'facts.decision_makers': {
    partOf: 'people',
    why: "The people public pages name, in Who to call's one list.",
  },
  signalhire_people: { partOf: 'people', why: "Signal Hire's senior people, in the one list." },
  signalhire_movers: {
    partOf: 'people',
    why: "Signal Hire's people who run a move, in the one list.",
  },
  contact_role: { probe: /Head of Property/, places: ['strip', 'who'] },
  contact_roles: { probe: /Managing Partner, Workplace Lead/, places: ['who'] },
  'facts.fitout_contractors': { probe: /Harbour Fitouts/, places: ['who'] },
  'facts.tender_firm': { probe: /Sample Advisory \(tenant advisor\)/, places: ['who'] },
  contour_angle: { probe: /One office for every team/, places: ['who'] },
  opening_line: { probe: /Is one office for everyone on the cards/, places: ['who'] },
  'facts.talking_points': { probe: /Room to grow the tax practice/, places: ['who'] },
  summary: { probe: /joining three floors into one/, places: ['who'] },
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
  'facts.staff_in_city': { probe: /\b45\b/, places: ['strip', 'size'] },
  'facts.staff_from_linkedin': {
    probe: /on LinkedIn/,
    places: ['strip', 'size'],
    variant: 'linkedin',
  },
  'facts.staff_projected': { probe: /\b74\b/, places: ['strip', 'size'] },
  headcount: {
    partOf: 'facts.staff_in_city',
    why: 'The staff now and in 24 months, from the facts: "45 staff", "about 74 staff".',
  },
  fact_sources: { probe: /The staff numbers differ/, places: ['size'] },
  growth: { probe: /\b128\b/, places: ['strip', 'size'] },
  growth_problem: {
    probe: /Core Signal took too long/,
    places: ['size'],
    variant: 'growthFailed',
  },
  growth_state: {
    probe: /No growth numbers from Core Signal for this company/,
    places: ['size'],
    variant: 'growthNone',
  },
  'facts.open_roles': { probe: /As of 28 Nov 2026/, places: ['size'] },
  'facts.growth_plan': { probe: /\bGrowing\b/, places: ['facts'] },
  // The space it will need, and by when, are What to pitch's (T6-3, choice 43).
  'facts.size_needed_m2': { probe: /About 800 m²/, places: ['size'] },
  'facts.growth_by': { probe: /by mid-2028/, places: ['size'] },

  // The office
  'office.address': { probe: /140 St Georges Terrace/, places: ['size'] },
  'office.building': { probe: /Terrace Tower/, places: ['size'] },
  'office.floor': { probe: /Level 9/, places: ['size'] },
  'office.area_m2': { probe: /\b520 m²/, places: ['strip', 'size'] },
  'office.area_basis': { probe: /Confirmed, from Property Daily/, places: ['strip', 'size'] },
  'office.since_words': { probe: /At this address since at least 2015/, places: ['size'] },
  'office.since': { partOf: 'office.since_words', why: 'The year in its words.' },
  'office.lease_end': { probe: /30 June 2028/, places: ['size'] },
  'office.lease_end_basis': { probe: /30 June 2028 confirmed/, places: ['size'] },
  'office.fitout_by': { probe: /Quay Projects/, places: ['size'] },
  'office.source': { probe: /from Property Daily/i, places: ['strip', 'size'] },
  office_m2: { probe: /\b550 m²/, places: ['strip', 'size'], variant: 'noOfficeArea' },
  office_m2_estimated: { partOf: 'office_m2', why: 'The "about" before the size.' },
  'facts.office_m2': { probe: /\b550 m²/, places: ['size'] },
  space: { probe: /\b740 m²/, places: ['strip', 'size'] },
  fitout_aud: { probe: /A\$825,000/, places: ['size'], variant: 'noWhyNow' },
  property: { probe: /Signed a ten-year lease on level 9/, places: ['size'] },
  'facts.office_since': { probe: /March 2015/, places: ['size'] },
  'facts.last_fitout': { probe: /August 2019/, places: ['size'] },
  // What to pitch (T6-3), with the last fitout, the space it will need and the worth.
  'facts.building': { probe: /Levels 9 and 10, Terrace Tower/, places: ['size'] },
  'facts.green': { probe: /5\.5 star NABERS Energy/, places: ['size'] },

  // The facts
  'facts.name': { probe: /Northwind Holdings Pty Ltd/, places: ['facts'] },
  'facts.website': { probe: /northwind-advisory\.example/, places: ['facts'] },
  'facts.city': {
    probe: /\bPerth\b/,
    places: ['header', 'strip', 'facts'],
    also: 'The header says where the company is, the strip names its staff "Staff in Perth", and the Facts table gives the source.',
  },
  'facts.industry': {
    probe: /Professional services/,
    places: ['header', 'facts'],
    also: 'The header says what the company is, and the Facts table gives the source.',
  },
  'facts.industry_group': { notShown: "The industry's group. Results filters by it." },
  'facts.owner': { probe: /Privately owned, Australian/, places: ['facts'] },
  'facts.local_team_runs_project': { probe: /Local team runs the project/, places: ['facts'] },
  'facts.healthy': { probe: /Healthy business/, places: ['facts'] },
  // Can they pay (T6-3).
  'facts.insolvency_notice': { probe: /No insolvency notice in 3 years · ASIC/, places: ['facts'] },
  // ABN Lookup's record (T6-2 and T6-3, choice 41): one row of the facts table.
  abn: { probe: /Trading since 2009 · 17 years · ABN Lookup/, places: ['facts'] },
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
  who_they_are: { probe: /Advises mid-sized companies on tax and audit/, places: ['facts'] },
  from_hubspot: { probe: /HubSpot lists 41 contacts/, places: ['facts'] },
  from_signalhire: { probe: /Signal Hire lists 46 people/, places: ['facts'] },
  signalhire_company: { probe: /NORTHWIND ADVISORY/, places: ['facts'] },
  // Core Signal's record (T5-5, choice 33). Its senior people are in Who to call's list.
  coresignal_company: { probe: /51-200 employees/, places: ['facts'] },
  form_failed: { probe: /Facts missing\./, places: ['warnings'], variant: 'formFailed' },

  // HubSpot
  'hubspot.status': {
    probe: /In HubSpot, quiet since March 2025/,
    places: ['header', 'hubspot'],
    also: "The header's badge; the HubSpot section says it beside the owner and the deals.",
  },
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
  'research.cost_usd': { probe: /US\$0\.62/, places: ['hubspot'] },
  'research.cap_usd': { probe: /US\$2\.50/, places: ['hubspot'] },
  'research.web_searches': { probe: /7 web searches/, places: ['hubspot'] },
  'research.claude_requests': {
    notShown: 'How many requests went to Claude. The cost says enough.',
  },
  'research.angles_from_memory': {
    notShown: 'Which angles came from memory. Each note says "From memory".',
  },
  notes: { probe: /plans one office for its three teams/, places: ['hubspot'] },
  dropped: { probe: /a 2019 page about another Northwind/, places: ['hubspot'] },
  problems: { probe: /One page timed out/, places: ['hubspot'] },
  run_id: { probe: /Open the run that found it/, places: ['hubspot'] },
  previous: { probe: /4 Mar 2026/, places: ['hubspot'] },
  rivals: { probe: /Southern Cross Advisory/, places: ['hubspot'] },

  // What the team did with it
  reject_reason: { probe: /Rejected: Bad timing/, places: ['warnings'], variant: 'rejected' },
  reject_note: { probe: /They signed last month/, places: ['warnings'], variant: 'rejected' },
  note: { probe: /Call after the March board meeting/, places: ['hubspot'] },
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

  it('says each field once: in one place, or in the strip and its home tab (choice 27)', () => {
    const tabs = (Object.keys(PLACES) as Place[]).filter((place) => 'tab' in PLACES[place])
    const isTab = (place: Place | undefined): place is TabPlace =>
      place !== undefined && tabs.includes(place)
    for (const [field, entry] of Object.entries(INVENTORY) as [Field, Entry][]) {
      if (!('probe' in entry)) continue
      const [first, second, ...more] = entry.places
      const once = second === undefined
      const keyNumber = first === 'strip' && isTab(second) && more.length === 0
      expect(once || keyNumber || entry.also !== undefined, field).toBe(true)
    }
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
