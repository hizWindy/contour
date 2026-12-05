/**
 * Where an AI line came from, in plain words (PLAN-V32 T1-2, choice 6). Every word the shared
 * source line says lives here: "Call, 2 Nov", "HubSpot deal", "From 10 calls, 8 Sep to 2 Nov",
 * "From the HubSpot deal and 3 calls". All of it is TBC at Al-khair's look.
 *
 * The rules, so every mix reads well:
 *
 * - **What counts as one source.** Each call, web page and saved note is one. The HubSpot deal,
 *   the deal checks, HubSpot, the research report and the Lead Finder card are one each, however
 *   many of their facts a line cites.
 * - **One source** is its name, with its date where the date names it: "Call, 2 Nov", "Research
 *   report, 2 Dec", "Web page, 14 Nov", "Saved note, 3 Oct". "HubSpot deal", "Deal checks",
 *   "HubSpot" and "Lead Finder card" have no date: theirs is the date of a fact, not of the source.
 * - **Many of one kind:** "From 10 calls, 8 Sep to 2 Nov", the span of their dates said once.
 * - **Many kinds:** "From the HubSpot deal and 3 calls", in one set order (the deal, its checks and
 *   HubSpot, then calls, the research report, web pages, saved notes and the Lead Finder card),
 *   with no dates: the list has them. At most 3 kinds are named, then "and more".
 * - **A date shows once.** It is built from the source's kind and date, never from its label
 *   (labels hold dates too: "HubSpot call, 12 Nov 2026"), in the one short form
 *   (`formatShortDate`: "9 Sep", with the year only when it isn't this year). Where the text
 *   around the line already says the date, like a news item's, the line leaves it out (`dates`
 *   false): "Web page", "From 2 web pages". The list still dates each source.
 * - **No fact id** (C1, F3, R1, W2) is ever said. The ids stay in the data.
 */
import { formatNumber, formatShortDate, formatShortRange, melbourneDate } from '@/lib/format'

/** What a source is: the deal review's kinds, and call prep's own (hubspot, memory, lead). */
export type SourceKind =
  'call' | 'deal' | 'checks' | 'report' | 'web' | 'hubspot' | 'memory' | 'lead'

/**
 * One source of an AI line, in the plain shape each page maps its own sources to: the deal
 * review's `ReviewSource`, call prep's and the pre-read's `PrepSource`.
 */
export interface PlainSource {
  /** The fact's id (C1, F3, R1, W2): kept in the data, never shown. */
  id: string
  kind: SourceKind
  /** The source's day (`YYYY-MM-DD`) or moment, or null. */
  date: string | null
  /** Its page: a call's record in HubSpot, or the web page itself. */
  url: string | null
  /** For a call: who talked, like "Priya Nair with Dana Reid". */
  who?: string | null
}

interface KindWords {
  /** One source, as its own name: "Call", "HubSpot deal". */
  one: string
  /** One source, in a "From ..." line: "a call", "the HubSpot deal". */
  a: string
  /** Many, in a "From ..." line after their count: "calls". */
  many: string
  /** Each source of this kind is one (a call, a page, a note), not one for the whole kind. */
  each: boolean
  /** Its date names the source (a call's day, a page's), so the line says it. */
  dated: boolean
}

const KIND_WORDS: Record<SourceKind, KindWords> = {
  deal: {
    one: 'HubSpot deal',
    a: 'the HubSpot deal',
    many: 'HubSpot deals',
    each: false,
    dated: false,
  },
  checks: {
    one: 'Deal checks',
    a: 'the deal checks',
    many: 'deal checks',
    each: false,
    dated: false,
  },
  hubspot: { one: 'HubSpot', a: 'HubSpot', many: 'HubSpot records', each: false, dated: false },
  call: { one: 'Call', a: 'a call', many: 'calls', each: true, dated: true },
  report: {
    one: 'Research report',
    a: 'the research report',
    many: 'research reports',
    each: false,
    dated: true,
  },
  web: { one: 'Web page', a: 'a web page', many: 'web pages', each: true, dated: true },
  memory: { one: 'Saved note', a: 'a saved note', many: 'saved notes', each: true, dated: true },
  lead: {
    one: 'Lead Finder card',
    a: 'the Lead Finder card',
    many: 'Lead Finder cards',
    each: false,
    dated: false,
  },
}

/** A kind the server may add later, said plainly until it has words of its own. */
const ANY_SOURCE: KindWords = {
  one: 'Source',
  a: 'a source',
  many: 'sources',
  each: true,
  dated: true,
}

/** The kinds, in the order a line names them. */
const KIND_ORDER: readonly SourceKind[] = [
  'deal',
  'checks',
  'hubspot',
  'call',
  'report',
  'web',
  'memory',
  'lead',
]

/** A line names at most this many kinds, then says "and more". */
export const MAX_KINDS = 3

/**
 * A page's own source (the deal review's `ReviewSource`, call prep's and the pre-read's
 * `PrepSource`) in the plain shape: its kind, its date and, for a call, who talked, as the server
 * sends them, never its label. The deal review sends `who` since PLAN-V32 T2-3 (null on an older
 * review); call prep and the pre-read send none.
 */
export function plainSource(source: {
  id: string
  kind: SourceKind
  date: string | null
  url: string | null
  who?: string | null
}): PlainSource {
  const plain: PlainSource = {
    id: source.id,
    kind: source.kind,
    date: source.date,
    url: source.url,
  }
  const who = source.who?.trim()
  if (who) plain.who = who
  return plain
}

/** The screen reader's start of the line: "Source: from 10 calls, 8 Sep to 2 Nov". */
export const SOURCE = 'Source'
/** The list's name, for a screen reader. */
export const SOURCES = 'Sources'
/** A call's, the deal's or HubSpot's own link. */
export const OPEN_IN_HUBSPOT = 'Open in HubSpot'

function wordsOf(kind: SourceKind): KindWords {
  return (KIND_WORDS as Partial<Record<string, KindWords>>)[kind] ?? ANY_SOURCE
}

function orderOf(kind: SourceKind): number {
  const index = KIND_ORDER.indexOf(kind)
  return index === -1 ? KIND_ORDER.length : index
}

/** A day to sort by (`YYYY-MM-DD`), or '' when there is none. */
function dayOf(date: string | null | undefined): string {
  return date ? melbourneDate(date) : ''
}

/** One source on the list: the facts of a line that came from the same place. */
export interface SourceEntry {
  /** Stable and unique on the list. */
  key: string
  kind: SourceKind
  /** Its date, when its facts agree on one day. */
  date: string | null
  /** For a call: who talked. */
  who: string | null
  /** Its pages, each once. */
  urls: string[]
}

/** Which facts are the same source: each call or page by its link, the deal or report as one. */
function keyOf(source: PlainSource): string {
  const words = wordsOf(source.kind)
  if (!words.each) return source.kind
  if (source.kind === 'call' || source.kind === 'web')
    return `${source.kind}:${source.url ?? source.id}`
  return `${source.kind}:${source.id}`
}

/**
 * Each source once, in the set order of kinds, newest first inside a kind. The facts' ids go no
 * further: an entry holds only what the list shows.
 */
export function sourceEntries(sources: readonly PlainSource[]): SourceEntry[] {
  const entries = new Map<string, SourceEntry & { days: Set<string>; first: number }>()
  sources.forEach((source, index) => {
    const key = keyOf(source)
    const entry = entries.get(key) ?? {
      key,
      kind: source.kind,
      date: source.date,
      who: null,
      urls: [],
      days: new Set<string>(),
      first: index,
    }
    entry.days.add(dayOf(source.date))
    if (!entry.who && source.who?.trim()) entry.who = source.who.trim()
    if (source.url && !entry.urls.includes(source.url)) entry.urls.push(source.url)
    entries.set(key, entry)
  })
  return [...entries.values()]
    .map(({ days, first, ...entry }) => ({
      entry: { ...entry, date: days.size === 1 ? entry.date : null },
      first,
    }))
    .sort(
      (a, b) =>
        orderOf(a.entry.kind) - orderOf(b.entry.kind) ||
        dayOf(b.entry.date).localeCompare(dayOf(a.entry.date)) ||
        a.first - b.first,
    )
    .map(({ entry }) => entry)
}

/** One source as its own name, with its date where the date names it: "Call, 2 Nov". */
export function entryWords(entry: SourceEntry, today: string = melbourneDate()): string {
  const words = wordsOf(entry.kind)
  const day = dayOf(entry.date)
  return words.dated && day ? `${words.one}, ${formatShortDate(day, today)}` : words.one
}

/** "A and B", "A, B and C", or "A, B, C and more". */
function joined(parts: readonly string[], more: boolean): string {
  if (more) return `${parts.join(', ')} and more`
  if (parts.length < 2) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`
}

/**
 * The plain source line of one AI line: "Call, 2 Nov", "From 10 calls, 8 Sep to 2 Nov", "From the
 * HubSpot deal and 3 calls". Null when it cites nothing this page knows. With `dates` false (the
 * text around it says the date already): "Web page", "From 2 web pages".
 */
export function sourceLineWords(
  sources: readonly PlainSource[],
  today: string = melbourneDate(),
  dates = true,
): string | null {
  const entries = sourceEntries(sources)
  const [first] = entries
  if (!first) return null
  if (entries.length === 1) return dates ? entryWords(first, today) : wordsOf(first.kind).one
  const kinds: { kind: SourceKind; entries: SourceEntry[] }[] = []
  for (const entry of entries) {
    const last = kinds.at(-1)
    if (last?.kind === entry.kind) last.entries.push(entry)
    else kinds.push({ kind: entry.kind, entries: [entry] })
  }
  const [only] = kinds
  if (kinds.length === 1 && only) {
    const words = wordsOf(only.kind)
    const days = only.entries
      .map((entry) => dayOf(entry.date))
      .filter((day) => day !== '')
      .sort()
    const span =
      dates && words.dated && days.length > 0
        ? `, ${formatShortRange(days[0], days.at(-1), today)}`
        : ''
    return `From ${formatNumber(only.entries.length)} ${words.many}${span}`
  }
  const named = kinds.slice(0, MAX_KINDS).map(({ kind, entries: some }) => {
    const words = wordsOf(kind)
    return some.length === 1 ? words.a : `${formatNumber(some.length)} ${words.many}`
  })
  return `From ${joined(named, kinds.length > MAX_KINDS)}`
}

/** What a screen reader hears: "Source: from 10 calls, 8 Sep to 2 Nov", "Source: Call, 2 Nov". */
export function heardWords(line: string): string {
  return `${SOURCE}: ${line.replace(/^From /, 'from ')}`
}

/**
 * A link that opens HubSpot: a call's record, the deal's, or any page on HubSpot's own site. It
 * hides for someone with no HubSpot user, who has no HubSpot login (PLAN-V23 T3-4).
 */
export function opensHubSpot(kind: SourceKind, url: string): boolean {
  if (kind === 'call' || kind === 'deal' || kind === 'hubspot') return true
  try {
    const host = new URL(url).hostname
    return host === 'hubspot.com' || host.endsWith('.hubspot.com')
  } catch {
    return false
  }
}
