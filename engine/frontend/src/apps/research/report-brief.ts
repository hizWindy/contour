/**
 * The Research report read as a brief (PLAN-V32 T3-4, choices 24 to 31): pure code that turns a
 * saved report (core's `CompanyReport`) and its answer (`ReportOut`) into what the page shows, so
 * each part is tested without a page (`report-brief.test.ts`).
 *
 * - `answerOf`: the plain verdict and its one sentence, the Why now reason or else the summary
 *   (choice 25). A Drop says why it was left out, when the report says.
 * - `likelyProject`: the size and value in one line, and how it was worked out, from the score's
 *   own numbers (`size`), rounded as the lead card's size line rounds them, so the two agree.
 * - `fitoutRows`: the six rows of "How they'd buy a fit-out" (choice 26). Each has its finding, or
 *   none, which the page shows as "Not found": a row is never left out.
 * - `whatChanged`: the dated signs, newest first, without what the rows or Growth already say and
 *   without dates still to come, like a lease's end.
 * - `whoTheyAre`, `notKnownYet`, `markOf` (who to call's HubSpot mark), `growthExtras` (open roles
 *   and money raised), and the header's staff and call prep key (`staffOf`, `callPrepKey`).
 *
 * Dates are short words, never raw: "14 Nov", "Jun 2027", "8 years old" (choice 29). Every text
 * came from Claude or a web page, and the page draws it as plain text.
 */
import type {
  CompanyReport,
  HubSpotMark,
  LeadResult,
  ReportBooster,
  ReportDampener,
  ReportFact,
  ReportOut,
  ReportSign,
  ReportSize,
  ReportSource,
  WhoToCall,
} from '@/api/types'
import { formatNumber, formatShortDate, melbourneDate } from '@/lib/format'
import { formatMoney, parseMoney } from '@/lib/money'
import {
  A_GUIDE,
  ADVISOR_NOTE,
  ageWords,
  andList,
  factLineWords,
  growthBasisWords,
  HIRES_DIRECT,
  IN_HUBSPOT,
  lastCallWords,
  leaseWords,
  MISSING_WORDS,
  MONEY_RAISED,
  NO_NAME,
  NO_RED_FLAG,
  NOT_IN_HUBSPOT,
  NOT_TENDER_ONLY,
  OPEN_ROLES,
  OTHER_BASIS,
  projectWords,
  REFIT_NOTE,
  researchBasisWords,
  roomWords,
  ROW_LABELS,
  sameNameWords,
  sinceWords,
  staffBasisWords,
  staffWords,
  TENDER_ONLY,
  VERDICTS,
  type FitoutRowId,
} from './words'

/** Where a line came from: its source, and the page it rests on when it has one. */
export interface SourceRef {
  source: ReportSource
  url: string | null
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

const DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/

/**
 * A report's date in short words: "14 Nov", "Jun" or "2027", with the year when it isn't this
 * year's (in Melbourne), or always with `withYear`. The report keeps a day, a month or a year
 * ("2026-11-14", "2027-06", "2017"): a month or a year is never made into a day. Other text, like
 * "mid 2027", stays as it is.
 */
export function whenWords(
  value: string,
  today: string = melbourneDate(),
  withYear = false,
): string {
  const text = value.trim()
  const match = DATE.exec(text)
  if (!match) return text
  const [, year = '', month, day] = match
  if (!month) return year
  const name = MONTHS[Number(month) - 1]
  if (!name) return text
  const words = day ? `${String(Number(day))} ${name}` : name
  return withYear || year !== today.slice(0, 4) ? `${words} ${year}` : words
}

/** Where a date starts, to sort and to tell one still to come: a month from its first day. */
function startKey(value: string | null | undefined): string | null {
  const match = DATE.exec(value?.trim() ?? '')
  if (!match) return null
  const [, year = '', month = '00', day = '00'] = match
  return `${year}-${month}-${day}`
}

/** Where a date ends: a lease that ends in December hasn't ended on 5 December. */
function endKey(value: string): string | null {
  const match = DATE.exec(value.trim())
  if (!match) return null
  const [, year = '', month = '99', day = '99'] = match
  return `${year}-${month}-${day}`
}

function yearOf(value: string): number | null {
  const match = /^(\d{4})/.exec(value.trim())
  return match ? Number(match[1]) : null
}

/** A line Claude wrote, ending in a full stop, so lines can follow each other. */
function sentence(text: string): string {
  const line = text.trim()
  return line === '' || /[.!?]$/.test(line) ? line : `${line}.`
}

/** The first letter as a capital: a line can start with any of its parts. */
export function capitalise(text: string): string {
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text
}

function factOf(body: CompanyReport, key: string): ReportFact | undefined {
  return (body.facts ?? []).find((fact) => fact.key === key)
}

/** The sign of that kind that counted most, when the report has one. */
function signOf(body: CompanyReport, kind: string): ReportSign | undefined {
  return (body.signs ?? [])
    .filter((sign) => sign.kind === kind)
    .sort((a, b) => b.points - a.points)[0]
}

function boosterOf(body: CompanyReport, id: string): ReportBooster | undefined {
  return (body.boosters ?? []).find((booster) => booster.id === id)
}

function dampenerOf(body: CompanyReport, id: string): ReportDampener | undefined {
  return (body.dampeners ?? []).find((dampener) => dampener.id === id)
}

function refOf(item: { source: ReportSource; source_url?: string | null }): SourceRef {
  return { source: item.source, url: item.source_url ?? null }
}

/** The sources of a row, each once, at most two. */
function distinct(refs: readonly SourceRef[], most = 2): SourceRef[] {
  const kept: SourceRef[] = []
  for (const ref of refs) {
    if (!kept.some((one) => one.source === ref.source && one.url === ref.url)) kept.push(ref)
  }
  return kept.slice(0, most)
}

/** A fact no source confirmed is an estimate (DESIGN.md "Words on screen"). */
function estimated(fact: ReportFact): boolean {
  return fact.certainty === 'estimated' || fact.certainty === 'guessed'
}

/** "2,500 m²", "about 2,500 m²", or an older report's own words ("About 3,000 m²"). */
function m2OfFact(fact: ReportFact): string {
  const value = fact.value.trim()
  if (/m²|\bm2\b|sqm/i.test(value)) return value.replace(/^About\b/, 'about')
  return `${estimated(fact) ? 'about ' : ''}${value} m²`
}

/** A fact's value in All sources: an office size with its m², a date in short words. */
export function factValueWords(fact: ReportFact, today: string = melbourneDate()): string {
  if (fact.key === 'office_m2' && /\d/.test(fact.value)) return capitalise(m2OfFact(fact))
  return whenWords(fact.value, today, true)
}

// --- The header and the answer ---------------------------------------------------------------

/** The header's "about 320 staff": the staff in the city the research found. */
export function staffOf(body: CompanyReport): string | null {
  const fact = factOf(body, 'staff_in_city')
  const value = fact?.value.trim() ?? ''
  if (!fact || !/\d/.test(value)) return null
  if (/^[\d,]+$/.test(value)) return staffWords(value, estimated(fact))
  const words = value.replace(/^About\b/, 'about')
  return /\bstaff\b/i.test(words) ? words : `${words} staff`
}

/** Results whose found company the Companies page lists: a good lead. */
const LISTED: ReadonlySet<LeadResult> = new Set<LeadResult>(['pass', 'director_review'])

/**
 * The company's key for Open call prep (choice 24): its HubSpot id, or `lead:<id>` for a good lead
 * not in HubSpot yet, which the company page opens as a found company. The server opens a found
 * company only through the Lead Finder, for a person who may see it (else "not found": the code
 * review of 5 Dec), so `leadFinder` says whether this person may. A Watch or a Drop not in HubSpot
 * has none (TBC at the look).
 */
export function callPrepKey(
  row: Pick<ReportOut, 'hubspot_id'>,
  body: Pick<CompanyReport, 'lead_id' | 'result'>,
  leadFinder: boolean,
): string | null {
  if (row.hubspot_id) return row.hubspot_id
  return leadFinder && LISTED.has(body.result) ? `lead:${body.lead_id}` : null
}

export interface Answer {
  result: LeadResult
  /** "Worth a call now". */
  verdict: string
  /** One sentence: why it was left out (a Drop), the Why now reason, or the summary. */
  sentence: string | null
  /** The sentence is the summary, so "Who they are" doesn't say it again. */
  fromSummary: boolean
  /** The pages the Why now reason rests on. */
  links: string[]
}

export function answerOf(body: CompanyReport): Answer {
  const base = { result: body.result, verdict: VERDICTS[body.result], fromSummary: false }
  const leftOut = body.left_out?.trim()
  if (body.result === 'drop' && leftOut) return { ...base, sentence: leftOut, links: [] }
  const reason = body.why_now?.reason.trim()
  // Each page once: a key, and a line, for each.
  if (reason) return { ...base, sentence: reason, links: [...new Set(body.why_now?.links ?? [])] }
  const summary = body.summary.trim()
  return { ...base, sentence: summary || null, fromSummary: summary !== '', links: [] }
}

/**
 * The fit-out value as the lead card's size line rounds it (the backend's `money` in `why.py`):
 * from a million, to one decimal ("A$5.1M", "A$6M"), else in thousands ("A$750K"). Half up, on
 * the exact decimal.
 */
export function fitoutMoney(aud: string): string | null {
  const micros = parseMoney(aud)
  if (micros === null || micros < 0n) return null
  const million = 10n ** 12n // a million dollars, in millionths
  if (micros >= million) {
    const tenths = (micros * 10n + million / 2n) / million
    const part = tenths % 10n
    return `A$${(tenths / 10n).toString()}${part === 0n ? '' : `.${part.toString()}`}M`
  }
  const thousand = 10n ** 9n
  return `A$${formatNumber(Number((micros + thousand / 2n) / thousand))}K`
}

export interface Project {
  /** "About 3,400 m² · about A$5.1M". */
  line: string
  /** "340 staff × 10 m² × A$1,500 per m². A guide, not a quote." */
  how: string
}

/** The likely project (choice 25), or null when the size isn't known ("Size not known yet"). */
export function likelyProject(
  size: ReportSize | null | undefined,
  today: string = melbourneDate(),
): Project | null {
  const fitout = size ? fitoutMoney(size.fitout_aud) : null
  if (!size || fitout === null) return null
  const rate = formatMoney(size.rate_per_m2_aud, { currency: 'AUD', decimals: 0 })
  let how = OTHER_BASIS
  if (size.basis === 'staff' && size.staff && size.m2_per_staff) {
    how = staffBasisWords(formatNumber(size.staff), formatNumber(size.m2_per_staff), rate)
  } else if (size.basis === 'research') {
    how = researchBasisWords(rate)
  } else if (size.basis === 'growth') {
    how = growthBasisWords(rate, size.needed_by ? whenWords(size.needed_by, today, true) : null)
  }
  return {
    line: projectWords(formatNumber(size.m2), size.estimated, fitout),
    how: `${how} ${A_GUIDE}`,
  }
}

// --- How they'd buy a fit-out --------------------------------------------------------------------

export interface FitoutRow {
  id: FitoutRowId
  label: string
  /** The finding, a line or two. Empty: nothing was found, and the page says "Not found". */
  lines: string[]
  /** What it means, in quiet words under the finding. */
  note: string | null
  sources: SourceRef[]
}

function row(
  id: FitoutRowId,
  lines: readonly (string | null | undefined)[],
  note: string | null,
  sources: readonly SourceRef[],
): FitoutRow {
  const found = lines.map((line) => line?.trim() ?? '').filter(Boolean)
  return {
    id,
    label: ROW_LABELS[id],
    lines: found,
    note: found.length > 0 ? note : null,
    sources: found.length > 0 ? distinct(sources) : [],
  }
}

/** The address, the size, the room per person and when the lease ends. */
function officeRow(body: CompanyReport, today: string): FitoutRow {
  const address = factOf(body, 'office_address')
  const size = factOf(body, 'office_m2')
  const lease = factOf(body, 'lease_end')
  const room = body.room ?? null
  const parts: string[] = []
  if (size) parts.push(m2OfFact(size))
  else if (room) parts.push(`${room.estimated ? 'about ' : ''}${formatNumber(room.office_m2)} m²`)
  if (room) parts.push(roomWords(formatNumber(room.m2_per_person), room.estimated))
  if (lease) {
    const ends = endKey(lease.value)
    parts.push(leaseWords(whenWords(lease.value, today, true), ends !== null && ends < today))
  }
  const facts = [address, lease, size].filter((fact): fact is ReportFact => fact !== undefined)
  return row('office', [address?.value, capitalise(parts.join(' · '))], null, facts.map(refOf))
}

/** "Mar 2017, 8 years old": a year to come has no age yet. */
function aged(value: string, today: string): string {
  const year = yearOf(value)
  const when = whenWords(value, today, true)
  const now = yearOf(today)
  if (year === null || now === null || year > now) return when
  return `${when}, ${ageWords(now - year)}`
}

/** The year of the last fit-out and how old it is, then what the rules make of it. */
function fitoutRow(body: CompanyReport, today: string): FitoutRow {
  const last = factOf(body, 'last_fitout')
  const since = factOf(body, 'office_since')
  const tenure = signOf(body, 'long_tenure')
  const recent = dampenerOf(body, 'recent_fitout')
  const done = recent?.state === 'found' ? recent : undefined
  const parts = [
    last ? aged(last.value, today) : null,
    since ? sinceWords(whenWords(since.value, today, true)) : null,
  ].filter((part): part is string => part !== null)
  // The sign's or the dampener's own words say what it means: the rules' years aren't in the report.
  const meaning = tenure?.label ?? done?.label ?? null
  const line =
    parts.length > 0 ? capitalise(parts.join(' · ')) : (tenure?.what_happened ?? done?.evidence)
  const refs = [last, since, tenure, done]
    .filter((item) => item !== undefined)
    .map((item) => refOf(item))
  return row('fitout', [line], meaning, refs)
}

/** A tenant rep or project manager already picked: the clock is running. */
function advisorsRow(body: CompanyReport): FitoutRow {
  const advisor = signOf(body, 'tenant_advisor')
  return row('advisors', [advisor?.what_happened], ADVISOR_NOTE, advisor ? [refOf(advisor)] : [])
}

/** Direct, through tender portals, at the lowest price, or with design bought apart. */
function buyingRow(body: CompanyReport): FitoutRow {
  const procurement = dampenerOf(body, 'procurement')
  const tender = factOf(body, 'tender_only')
  const strategy = boosterOf(body, 'buys_strategy')
  const flagged = procurement?.state === 'found'
  const tenderOnly = tender !== undefined && /^yes$/i.test(tender.value.trim())
  const said: string[] = []
  const refs: SourceRef[] = []
  if (flagged) {
    said.push(sentence(procurement.evidence ?? procurement.label))
    refs.push(refOf(procurement))
  }
  if (tenderOnly) {
    said.push(TENDER_ONLY)
    refs.push(refOf(tender))
  }
  if (strategy && !flagged && !tenderOnly) {
    said.push(HIRES_DIRECT)
    refs.push(refOf(strategy))
  }
  if (said.length === 0 && procurement?.state === 'not_found') {
    said.push(NO_RED_FLAG)
    if (procurement.source_url) refs.push(refOf(procurement))
  }
  if (said.length === 0 && tender) {
    said.push(NOT_TENDER_ONLY)
    refs.push(refOf(tender))
  }
  return row('buying', [said.join(' ')], null, refs)
}

/** A return to the office, a search for space, and when an office change might happen. */
function plansRow(body: CompanyReport, today: string): FitoutRow {
  const back = signOf(body, 'return_to_office')
  const market = signOf(body, 'in_market')
  const move = factOf(body, 'expected_move')
  const said = [
    back ? sentence(back.what_happened) : null,
    market ? sentence(market.what_happened) : null,
    move ? factLineWords(move.label, whenWords(move.value, today, true)) : null,
  ].filter((line): line is string => line !== null && line !== '')
  const refs = [back, market, move].filter((item) => item !== undefined).map((item) => refOf(item))
  return row('plans', [said.join(' ')], back || market ? REFIT_NOTE : null, refs)
}

/** Culture and green ratings (NABERS, Green Star), from the rules' booster for them. */
function caresRow(body: CompanyReport): FitoutRow {
  const strategy = boosterOf(body, 'buys_strategy')
  return row('cares', [strategy?.evidence], null, strategy ? [refOf(strategy)] : [])
}

/** The six rows, in their order, each found or not (Levi's "found or not found, never none"). */
export function fitoutRows(body: CompanyReport, today: string = melbourneDate()): FitoutRow[] {
  return [
    officeRow(body, today),
    fitoutRow(body, today),
    advisorsRow(body),
    buyingRow(body),
    plansRow(body, today),
    caresRow(body),
  ]
}

// --- What changed, who they are, and what isn't known --------------------------------------------

/** Signs the fit-out rows or Growth already say. */
const SAID_ELSEWHERE: ReadonlySet<string> = new Set([
  'long_tenure',
  'tenant_advisor',
  'return_to_office',
  'in_market',
  'lease_ending',
  'capital_raise',
])

/**
 * The dated signs, newest first (choice 26): not what the rows or Growth already say (Growth shows
 * Core Signal's headcount, so its fast growth sign too), and not a date still to come.
 */
export function whatChanged(
  signs: readonly ReportSign[],
  today: string = melbourneDate(),
): ReportSign[] {
  return signs
    .filter((sign) => {
      if (SAID_ELSEWHERE.has(sign.kind)) return false
      if (sign.kind === 'fast_growth' && sign.source === 'core_signal') return false
      const start = startKey(sign.date)
      return start !== null && start <= today
    })
    .sort((a, b) => (startKey(b.date) ?? '').localeCompare(startKey(a.date) ?? ''))
}

/**
 * Up to 3 points on who the company is (choice 23). An older report has none: its summary is the
 * one point, unless the answer already says it.
 */
export function whoTheyAre(body: CompanyReport, answerIsSummary: boolean): string[] {
  const points = (body.who_they_are ?? []).map((point) => point.trim()).filter(Boolean)
  if (points.length > 0) return points.slice(0, 3)
  const summary = body.summary.trim()
  return summary && !answerIsSummary ? [summary] : []
}

/** "the office size and who decides": Why now's "missing", as what isn't known yet (choice 28). */
export function notKnownYet(missing: readonly string[] | null | undefined): string | null {
  const items = (missing ?? [])
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => MISSING_WORDS[line] ?? line)
  return items.length > 0 ? andList(items) : null
}

// --- The side panel ------------------------------------------------------------------------------

export interface PersonMark {
  mark: HubSpotMark
  /** "In HubSpot", "Not in HubSpot yet", "2 people with this name in HubSpot", "No name found yet". */
  head: string
  /** After "In HubSpot": "last call 3 Nov, no answer", or "no call yet". */
  tail: string | null
}

/** Who to call's HubSpot mark, or null when the server sends none (no Companies tick). */
export function markOf(person: WhoToCall, today: string = melbourneDate()): PersonMark | null {
  switch (person.hubspot_mark) {
    case 'in_hubspot': {
      const day = person.last_call_at ? formatShortDate(person.last_call_at, today) : null
      return {
        mark: 'in_hubspot',
        head: IN_HUBSPOT,
        tail: lastCallWords(day, person.last_call_outcome),
      }
    }
    case 'not_in_hubspot':
      return { mark: 'not_in_hubspot', head: NOT_IN_HUBSPOT, tail: null }
    case 'two_or_more':
      return {
        mark: 'two_or_more',
        head: sameNameWords(Math.max(2, person.hubspot_matches)),
        tail: null,
      }
    case 'no_name':
      return { mark: 'no_name', head: NO_NAME, tail: null }
    default:
      return null
  }
}

export interface GrowthExtra {
  label: string
  /** What the research found, or null: "Not found". */
  value: string | null
  sources: SourceRef[]
}

/** Under Growth: the research's open roles and money raised (choice 27). */
export function growthExtras(body: CompanyReport): GrowthExtra[] {
  const roles = factOf(body, 'open_roles')
  const raise = signOf(body, 'capital_raise')
  const pay = boosterOf(body, 'can_pay')
  const money = raise ?? pay
  return [
    {
      label: OPEN_ROLES,
      value: roles?.value.trim() || null,
      sources: roles ? [refOf(roles)] : [],
    },
    {
      label: MONEY_RAISED,
      value: (raise?.what_happened ?? pay?.evidence)?.trim() || null,
      sources: money ? [refOf(money)] : [],
    },
  ]
}
