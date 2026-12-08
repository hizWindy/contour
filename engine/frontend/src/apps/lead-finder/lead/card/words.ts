/**
 * The words and small helpers the lead card's parts share: rule outcomes, labels, the name of each
 * source, and which source gave a fact. Plain values and functions, apart from the parts that draw.
 */
import { CircleCheck, CircleHelp, CircleX, Flag, UserCheck, type LucideIcon } from 'lucide-react'
import type { LeadDetail, PersonRow, Schemas } from '@/api/types'
import { pluralise } from '@/lib/format'

export type RuleCheck = Schemas['RuleCheck']
export type Fact = Schemas['Fact_str_'] | Schemas['Fact_int_'] | Schemas['Fact_bool_']
export type FactSource = Schemas['FactSource']
export type SourceName = FactSource['used']
export type DecisionMaker = Schemas['DecisionMaker']
export type TriggerScore = LeadDetail['triggers'][number]
export type WhyNow = Schemas['WhyNow']
export type WhySkipped = NonNullable<LeadDetail['why_now_skipped']>

/** How sure the Why now is (PLAN-V12 B3), in words. Code sets it from the facts' labels. */
export const CONFIDENCE_WORDS: Record<WhyNow['confidence'], string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
}

/** Why a card has no Why now, as the end of "Not written for this lead: ...". */
export const WHY_SKIPPED_WORDS: Record<WhySkipped, string> = {
  switched_off: 'Why now was switched off when it was researched.',
  drop: 'it is marked Not now.',
  no_facts: "its facts are missing, because Claude couldn't fill in the answer form.",
  budget: 'the money for this company ran out first.',
  failed: "Claude's answer couldn't be used. The Research tab lists the problem.",
}

/** Why this lead has no Why now. A card from before it has no reason saved: an older lead. */
export function whyNotWritten(lead: LeadDetail): string {
  const skipped = lead.why_now_skipped
  return skipped ? WHY_SKIPPED_WORDS[skipped] : 'it was researched before Why now existed.'
}

export const BAND_WORDS: Record<string, string> = {
  research_first: 'Research first',
  investigate: 'Investigate',
  nurture: 'Nurture',
}

export const OUTCOME: Record<
  RuleCheck['outcome'],
  { icon: LucideIcon; word: string; tone: string }
> = {
  ok: { icon: CircleCheck, word: 'Met', tone: 'text-pass' },
  fail: { icon: CircleX, word: 'Not met', tone: 'text-destructive' },
  director: { icon: UserCheck, word: 'Director review', tone: 'text-review' },
  unknown: { icon: CircleHelp, word: 'Not known', tone: 'text-muted-foreground' },
  flag: { icon: Flag, word: 'Check', tone: 'text-review' },
}

export const LABEL_WORDS: Record<string, string> = {
  confirmed: 'Confirmed',
  estimated: 'Estimated',
  guessed: 'Guessed',
}

/** Who gave a value. A fact with no entry in `fact_sources` came from Claude's web research. */
export const SOURCE_WORDS: Record<SourceName, string> = {
  claude: 'Claude',
  hubspot: 'HubSpot',
  signalhire: 'Signal Hire',
  property_daily: 'Property Daily',
  arealytics: 'Arealytics',
}

export const REASON_WORDS: Record<string, string> = {
  same_name: 'same name, another city',
  close_name: 'close name',
  name_in_deal: 'name in a deal',
  similar_profile: 'similar profile',
}

export function yesNo(value: unknown): string {
  return value === true ? 'Yes' : value === false ? 'No' : 'Not known'
}

export function websiteHref(domain: unknown): string | null {
  return typeof domain === 'string' && domain !== '' ? `https://${domain}` : null
}

/** What the backend says about where one fact came from, if it says anything. */
export function sourceOf(lead: LeadDetail, fact: FactSource['fact']): FactSource | undefined {
  return lead.fact_sources.find((entry) => entry.fact === fact)
}

/** The name of the source that gave a fact: Claude's research unless the backend says another. */
export function sourceWord(lead: LeadDetail, fact: FactSource['fact']): string {
  return SOURCE_WORDS[sourceOf(lead, fact)?.used ?? 'claude']
}

const STRENGTH_RANK: Record<string, number> = { very_high: 4, high: 3, medium: 2, low: 1 }

/**
 * The signs, strongest first (PLAN-V34 T4-4), the way the backend ranks them: the rules' strength
 * of each sign, then its points. Equal ones keep the order the research gave.
 */
export function strongestFirst(signs: readonly TriggerScore[]): TriggerScore[] {
  const rank = (sign: TriggerScore): number => STRENGTH_RANK[sign.strength ?? ''] ?? 0
  return [...signs].sort((a, b) => rank(b) - rank(a) || b.points - a.points)
}

/** The people to talk to, from the source the rules list first for decision makers. */
export function peopleFirst(lead: LeadDetail): 'claude' | 'signalhire' {
  return sourceOf(lead, 'decision_makers')?.used === 'claude' ? 'claude' : 'signalhire'
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const DAYS_PER_YEAR = 365.25

interface OfficeDate {
  year: number
  month: number | null
  words: string
  day: number // the time it stands for, in ms
}

/** "2017-03" or "2017-03-14" as "March 2017", "2017" as "2017", and the day it stands for. A year
 * alone is read as 1 July, like the backend's `parse_date`. Null for anything else. */
function officeDate(text: string | null | undefined): OfficeDate | null {
  const match = /^(\d{4})(?:-(\d{1,2}))?/.exec(text?.trim() ?? '')
  if (!match) return null
  const year = Number(match[1])
  const month = match[2] === undefined ? null : Number(match[2])
  if (month !== null && (month < 1 || month > 12)) return null
  return {
    year,
    month,
    words: month === null ? String(year) : `${MONTHS[month - 1]} ${String(year)}`,
    day: Date.UTC(year, (month ?? 7) - 1, 1),
  }
}

/**
 * A date the card's way: "March 2015" for "2015-03" (or a day in it), and "2015" for "2015", like
 * the office line. Null for any other text, which shows as it is.
 */
export function whenWords(text: string | null | undefined): string | null {
  const trimmed = text?.trim() ?? ''
  return /^\d{4}(?:-\d{1,2}(?:-\d{1,2})?)?$/.test(trimmed)
    ? (officeDate(trimmed)?.words ?? null)
    : null
}

/**
 * The office line the Overview's Summary starts with (PLAN-V11 B5), like "At this address since
 * 2017 (9 years). Last fitout May 2024.", because the years at the address now weigh more in the
 * score. The years count like the backend's, so the card and the rules agree. `today` is a
 * YYYY-MM-DD day in Melbourne. "Not known yet" when the move-in isn't known.
 */
export function officeLine(lead: LeadDetail, today: string): string {
  const since = officeDate(lead.facts.office_since.value)
  const fitout = officeDate(lead.facts.last_fitout.value)
  const [year, month] = today.split('-').map(Number)
  const sentences: string[] = []
  if (since) {
    const ahead =
      since.year > year || (since.year === year && since.month !== null && since.month > month)
    if (ahead) {
      sentences.push(`Moving to this address in ${since.words}`)
    } else {
      const years = Math.floor((Date.parse(today) - since.day) / 86_400_000 / DAYS_PER_YEAR)
      const howLong =
        years < 1 ? 'under a year' : `${String(years)} ${years === 1 ? 'year' : 'years'}`
      sentences.push(`At this address since ${since.words} (${howLong})`)
    }
  }
  // A fitout before the move-in is part of the move, so it adds nothing.
  if (fitout && (!since || fitout.day > since.day)) {
    sentences.push(`Last fitout ${fitout.words}`)
  }
  return sentences.length > 0 ? `${sentences.join('. ')}.` : 'Not known yet.'
}

/**
 * When the office last had a move or fitout, and how long ago: the fitout's age (PLAN-V34 T6-3,
 * choice 40), like "August 2019, 7 years ago". The years count like the office line's. `today` is
 * a YYYY-MM-DD day in Melbourne. Null when `text` isn't a year or a month.
 */
export function fitoutAge(text: string | null | undefined, today: string): string | null {
  const when = officeDate(text)
  if (!when) return null
  const [year, month] = today.split('-').map(Number)
  if (when.year > year || (when.year === year && when.month !== null && when.month > month)) {
    return `${when.words}, still to come`
  }
  const years = Math.floor((Date.parse(today) - when.day) / 86_400_000 / DAYS_PER_YEAR)
  const ago =
    years < 1 ? 'under a year ago' : `${String(years)} ${years === 1 ? 'year' : 'years'} ago`
  return `${when.words}, ${ago}`
}

/** Where a person on Who to call was found (PLAN-V34 T5-2): a page, Signal Hire or Core Signal. */
export type PersonSource = PersonRow['sources'][number]

/** A source's name on the people list. A public page shows as its link instead. */
export const PERSON_SOURCE_WORDS: Record<Exclude<PersonSource, 'page'>, string> = {
  signalhire: 'Signal Hire',
  coresignal: 'Core Signal',
}

/** One person to call: a name, a job title when a source gave one, and where they were found. */
export interface PersonToCall {
  /**
   * The person on the server's list (`people`), which Get email, Get phone and Save to HubSpot
   * name. Null on a card without the list, which has no buttons.
   */
  key: string | null
  name: string
  title: string | null
  /** The public page that names them, and its date. */
  page: { url: string; date: string | null } | null
  /** Where they come from, the row's own first. */
  sources: PersonSource[]
  /** When they started in the job, when a source says (a day, like 2024-03-01). */
  since: string | null
  /** An office, facilities, workplace or HR manager: the people who run a move (choice 35). */
  runsMove: boolean
  /** Whether Get email and Get phone can look them up. */
  emailLookup: boolean
  phoneLookup: boolean
}

/** The day of the public page that names a person, from the research's people. */
function pageDate(lead: LeadDetail, url: string): string | null {
  return lead.facts.decision_makers.find((person) => person.source_url === url)?.source_date ?? null
}

/**
 * The people to call (PLAN-V34 T5-2 and T5-5, choice 36): the server's one list (`people`), a row
 * a person from the public pages, Signal Hire and Core Signal, Talk to first at the top. A card
 * without it (the website's own older test cards) gets the people public pages name and the
 * senior people Signal Hire has, from the source the rules list first for decision makers, a name
 * both give counted once.
 */
export function peopleToCall(lead: LeadDetail): PersonToCall[] {
  if (lead.people) {
    return lead.people.map((row) => ({
      key: row.key,
      name: row.name,
      title: row.title,
      page: row.url ? { url: row.url, date: pageDate(lead, row.url) } : null,
      sources: row.sources,
      since: row.since,
      runsMove: row.runs_moves,
      emailLookup: row.email_lookup,
      phoneLookup: row.phone_lookup,
    }))
  }
  const person = (
    name: string,
    title: string | null,
    page: PersonToCall['page'],
    source: PersonSource,
  ): PersonToCall => ({
    key: null,
    name,
    title,
    page,
    sources: [source],
    since: null,
    runsMove: false,
    emailLookup: false,
    phoneLookup: false,
  })
  const pages = lead.facts.decision_makers.map((found) =>
    person(
      found.name,
      found.role || null,
      { url: found.source_url, date: found.source_date },
      'page',
    ),
  )
  const signalhire = lead.signalhire_people.map((found) =>
    person(found.name, found.title || null, null, 'signalhire'),
  )
  const ordered =
    peopleFirst(lead) === 'claude' ? [...pages, ...signalhire] : [...signalhire, ...pages]
  const people = new Map<string, PersonToCall>()
  for (const found of ordered) {
    const key = found.name.trim().toLowerCase()
    if (key === '') continue
    const known = people.get(key)
    if (known) {
      people.set(key, {
        ...known,
        title: known.title ?? found.title,
        page: known.page ?? found.page,
        sources: [...new Set([...known.sources, ...found.sources])],
      })
    } else {
      people.set(key, found)
    }
  }
  return [...people.values()]
}

/** What ABN Lookup says about the company's ABN (PLAN-V34 T6-2 and T6-3, choice 41). */
export type AbnFacts = Schemas['AbnFacts']

/** Eleven digits, the only ABN this card writes in groups or links to. */
const ABN_DIGITS = /^\d{11}$/

/** "ABN 12 345 678 901": the number the way the ABR writes it, in groups of 2, 3, 3 and 3. */
export function abnNumber(number: string): string {
  return ABN_DIGITS.test(number)
    ? `ABN ${number.slice(0, 2)} ${number.slice(2, 5)} ${number.slice(5, 8)} ${number.slice(8)}`
    : `ABN ${number}`
}

/** ABN Lookup's own page for the ABN, or nothing when the number isn't 11 digits. */
export function abnPage(number: string): string | null {
  return ABN_DIGITS.test(number) ? `https://abr.business.gov.au/ABN/View?abn=${number}` : null
}

/**
 * The ABN's status, before its source's name: "Trading since 2009 · 17 years" for an active ABN
 * with its start day, "ABN active" without one, and "ABN cancelled since 2021" or "ABN cancelled"
 * for a cancelled one, which is never "trading".
 */
export function abnStatus(abn: AbnFacts): string {
  const year = /^(\d{4})-/.exec(abn.status_since ?? '')?.[1]
  if (abn.status === 'cancelled') {
    return year ? `ABN cancelled since ${year}` : 'ABN cancelled'
  }
  if (!year) {
    return 'ABN active'
  }
  const years = abn.years_trading
  if (years === null) {
    return `Trading since ${year}`
  }
  return `Trading since ${year} · ${years < 1 ? 'under a year' : pluralise(years, 'year')}`
}

/** "ABN 12 345 678 901 · Australian Private Company · WA": the number, then what else is known. */
export function abnDetails(abn: AbnFacts): string {
  return [abnNumber(abn.number), abn.entity_type ?? '', abn.state ?? '']
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' · ')
}

/**
 * "ABN Lookup's name is NORTHWIND SAMPLE PTY LTD.": the official name as the ABR writes it, often
 * in capitals (title case would spoil a name like "ABC"). Nothing when the names agree.
 */
export function abnNameCheck(abn: AbnFacts): string | null {
  const name = abn.official_name.trim()
  if (!abn.name_differs || name === '') {
    return null
  }
  return `ABN Lookup's name is ${name}${name.endsWith('.') ? '' : '.'}`
}
