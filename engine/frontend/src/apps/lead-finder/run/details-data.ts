/**
 * The pure part of the run details: what a run was asked to do (from its saved parameters), how
 * long it took, and where its money went (from its search log). The run page's cards show these.
 *
 * A run's parameters are stored as the person chose them, so a field may be missing (a default) or
 * from an older version of the form. Everything here reads them defensively and skips what it
 * can't read, rather than breaking the page.
 */
import type { Run, RunCounts, StepTotal } from '@/api/types'
import { formatDateTime, formatDuration, formatNumber, pluralise } from '@/lib/format'
import { RUN_MODE_LABELS, RUN_SOURCE_LABELS, RUN_SOURCE_ORDER, sinceDaysLabel } from '@/lib/labels'
import { addMoney, formatMoney, moneyToString, parseMoney } from '@/lib/money'

export interface DetailLine {
  label: string
  value: string
}

/** Names for the ids a run's parameters hold: sign (trigger) labels and industry labels. */
export interface DetailNames {
  triggers: ReadonlyMap<string, string>
  /** Levi's top industries, by id (PLAN-V29 T2-2). An id with no name shows as it is. */
  industries?: ReadonlyMap<string, string>
}

const AREA_WORDS: Record<string, string> = { cbd: 'CBD', inner: 'inner suburbs', all: 'whole city' }

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function money(value: unknown): string | null {
  return typeof value === 'string' || typeof value === 'number' ? formatMoney(String(value)) : null
}

/** "Melbourne, Adelaide and Perth". */
function andList(words: readonly string[]): string {
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`
}

/**
 * What a run works on, to read after the "AI is working" piece's verb (PLAN-V31 T2-3), as the top
 * bar names it (the backend's `run_subject`): "new leads in Perth", "Northwind and 2 more", "the
 * HubSpot watchlist", "the test set". Australia with cities is "the rest of Australia"; Australia
 * alone is "all of Australia", as the run's setup says "All of Australia" (**TBC**: the backend
 * says "the rest of Australia" for both).
 */
export function runSubject(run: Pick<Run, 'mode' | 'params'>): string {
  const params = record(run.params)
  if (run.mode === 'discovery') {
    const cities = strings(params.cities)
    if (cities.length === 0) return 'new leads'
    if (cities.length === 1 && cities[0] === 'Australia') return 'new leads in all of Australia'
    const places = cities.map((city) => (city === 'Australia' ? 'the rest of Australia' : city))
    return `new leads in ${andList(places)}`
  }
  if (run.mode === 'company') {
    const companies = Array.isArray(params.companies) ? params.companies : []
    const names = companies
      .map((item) => record(item).name)
      .filter((name): name is string => typeof name === 'string' && name.trim() !== '')
      .map((name) => name.trim())
    const [first] = names
    if (first === undefined) return 'companies by name'
    const more = names.length - 1
    return more > 0 ? `${first} and ${String(more)} more` : first
  }
  if (run.mode === 'watchlist') return 'the HubSpot watchlist'
  if (run.mode === 'testset') return 'the test set'
  return 'a Lead Finder run'
}

/** What the run was asked to do, as plain lines: kind, where, which signs, limits. */
export function setupLines(run: Run, names: DetailNames): DetailLine[] {
  const params = record(run.params)
  const lines: DetailLine[] = [{ label: 'Kind', value: RUN_MODE_LABELS[run.mode] ?? run.mode }]

  const cities = strings(params.cities)
  if (cities.length === 1 && cities[0] === 'Australia') {
    // A national search (PLAN-V16): one search for each sign across Australia.
    lines.push({ label: 'Where', value: 'All of Australia' })
  } else if (cities.length > 0) {
    const area = record(params.area)
    lines.push({
      label: 'Cities',
      value: cities
        .map((city) => {
          const chosen = typeof area[city] === 'string' ? AREA_WORDS[area[city]] : undefined
          return chosen && chosen !== 'whole city' ? `${city} (${chosen})` : city
        })
        .join(', '),
    })
  }

  const triggers = strings(params.triggers)
  if (triggers.length > 0) {
    lines.push({
      label: 'Signs',
      value: triggers.map((id) => names.triggers.get(id) ?? id).join('; '),
    })
  }

  // PLAN-V29 T2-2: Levi's top industries it was asked to search too (an automatic run asks for
  // all of them). Any the search cap left out are named in the run's feed.
  const industries = strings(params.industries)
  if (industries.length > 0) {
    lines.push({
      label: 'Industries',
      value: industries.map((id) => names.industries?.get(id) ?? id).join('; '),
    })
  }

  if (typeof params.since_days === 'number') {
    lines.push({ label: 'How far back', value: `Last ${sinceDaysLabel(params.since_days)}` })
  }

  // PLAN-V16: where it looked, when a person chose. (A run no longer has a goal of good leads that
  // stops it, so the number an old run was asked for is not shown: PLAN-V20.)
  const sources = strings(params.sources)
  if (sources.length > 0) {
    lines.push({
      label: 'Where to look',
      value: RUN_SOURCE_ORDER.filter((id) => sources.includes(id))
        .map((id) => RUN_SOURCE_LABELS[id])
        .join(', '),
    })
  }

  // PLAN-V21: how many companies a discovery run a person started aims for. An automatic run has
  // no target, so the line doesn't show. Only a run from before PLAN-V27 could top up from the
  // HubSpot watchlist, so only one that asked for it says so.
  const target =
    typeof params.target_companies === 'number' ? params.target_companies : run.counts.target
  if (run.mode === 'discovery' && target !== null) {
    lines.push({ label: 'How many companies', value: pluralise(target, 'company', 'companies') })
    if (params.top_up === true) {
      lines.push({ label: 'Top up from HubSpot', value: 'Yes, if the searches come up short' })
    }
  }

  const companies = Array.isArray(params.companies)
    ? params.companies.map((item) => record(item).name).filter((name) => typeof name === 'string')
    : []
  if (companies.length > 0) {
    lines.push({ label: 'Companies asked for', value: companies.join(', ') })
  }
  if (params.recheck === true) {
    lines.push({ label: 'Re-check', value: 'Yes: searched again even if memory was fresh' })
  }

  if (run.mode === 'watchlist') {
    const watchlist = record(params.watchlist)
    const parts = [
      watchlist.include_unlikely === true
        ? 'includes companies unlikely to work in an office'
        : 'likely office companies only',
    ]
    if (watchlist.include_director === true) {
      parts.push('includes Director review')
    }
    if (typeof watchlist.limit === 'number') {
      parts.push(`at most ${pluralise(watchlist.limit, 'company', 'companies')}`)
    }
    lines.push({ label: 'Watchlist', value: parts.join(', ') })
  }

  lines.push({
    label: 'Limits',
    value: [
      `run ${money(run.caps.run_cap_usd) ?? 'not set'}`,
      `each company ${money(run.caps.company_cap_usd) ?? 'not set'}`,
      run.mode === 'discovery'
        ? `finding companies ${money(run.caps.discovery_cap_usd) ?? 'not set'}`
        : null,
      `up to ${pluralise(run.caps.max_companies, 'company', 'companies')}`,
    ]
      .filter(Boolean)
      .join(', '),
  })
  return lines
}

/** When the run started and ended, and how long it took (or has taken so far). */
export function timingLines(run: Run, now: Date = new Date()): DetailLine[] {
  const lines: DetailLine[] = []
  const started = run.started_at ?? run.created_at
  lines.push({ label: 'Started', value: formatDateTime(started) })
  if (run.schedule_id) {
    lines.push({ label: 'Started by', value: 'A schedule' })
  }
  if (run.finished_at) {
    lines.push({ label: 'Finished', value: formatDateTime(run.finished_at) })
  }
  const end = run.finished_at ? new Date(run.finished_at) : now
  const seconds = (end.getTime() - new Date(started).getTime()) / 1000
  if (Number.isFinite(seconds) && seconds >= 0) {
    lines.push({ label: run.finished_at ? 'Took' : 'Running for', value: formatDuration(seconds) })
  }
  const resumes = run.counts.resumes
  if (resumes > 0) {
    lines.push({ label: 'Resumed', value: pluralise(resumes, 'time') })
  }
  return lines
}

export interface CostSplit {
  /** Looking for companies in the news (discovery). */
  finding: string
  findingRequests: number
  /** Researching each company (the searches and the answer form). */
  researching: string
  researchingRequests: number
  /** Researching cost divided by the companies researched, or null with none. */
  perCompany: string | null
}

/**
 * Where the run's money went, from its requests summed by step on the server: every request, not
 * the first page of the log (PLAN-V36 choice 14). A request's step starts with its stage.
 */
export function costSplit(
  steps: readonly Pick<StepTotal, 'step' | 'requests' | 'cost_usd'>[],
  researched: number,
): CostSplit {
  const finding = steps.filter((item) => item.step.startsWith('discover'))
  const researching = steps.filter((item) => !item.step.startsWith('discover'))
  const researchingCost = addMoney(...researching.map((item) => item.cost_usd))
  const perCompany =
    researched > 0 ? moneyToString((parseMoney(researchingCost) ?? 0n) / BigInt(researched)) : null
  const requests = (items: typeof steps) => items.reduce((sum, item) => sum + item.requests, 0)
  return {
    finding: addMoney(...finding.map((item) => item.cost_usd)),
    findingRequests: requests(finding),
    researching: researchingCost,
    researchingRequests: requests(researching),
    perCompany,
  }
}

/** One number on the run's line, like "Left out 18". */
export interface TallyPart {
  label: string
  value: number
}

export interface RunTally {
  /**
   * Found, Left out, Researched and Good leads, with any Failed and any still Waiting (or, once
   * the run has ended, Not researched) named between them. Every part but Good leads adds up to
   * Found; Good leads are some of the researched.
   */
  parts: TallyPart[]
  /** The run is still searching: nothing is decided, so only its finds so far are known. */
  deciding: boolean
  /** Finds that searching set aside before merging (no usable name, old news), or null when the
   * run is from before PLAN-V36 and they can't be told apart from the rest of `skipped`. */
  setAside: number | null
}

/**
 * The run's one line that adds up (PLAN-V36 T3-3): "Found 60 · Left out 18 · Researched 42 · Good
 * leads 7". `skipped` doesn't add up with the others: it also counts the finds that searching set
 * aside before merging, which aren't companies yet. So Found is the companies the run decided on,
 * and Left out is those of them it didn't research.
 *
 * A run before PLAN-V36 has no `found` or `left_out`: Found is the companies after merging (or the
 * ones chosen), and Left out the rest of them. A company its research left out (a cost limit) is
 * then in Not researched. A failed company saved as a lead all the same is both researched and
 * failed (`failed_saved`), so it counts once, as failed.
 */
export function runTally(counts: RunCounts, ended: boolean, good: number): RunTally {
  if (!ended && counts.found == null && counts.chosen === 0) {
    const sofar = counts.unique || counts.candidates
    return {
      parts: sofar > 0 ? [{ label: 'Found so far', value: sofar }] : [],
      deciding: true,
      setAside: null,
    }
  }
  const decided =
    counts.found ?? (counts.unique > 0 ? counts.unique + counts.topped_up : counts.chosen)
  const leftOut = counts.left_out ?? Math.max(0, decided - counts.chosen)
  const researched = Math.max(0, counts.researched - (counts.failed_saved ?? 0))
  const failed = counts.failed
  // An old run's counts can overlap: Found never shows less than its parts.
  const found = Math.max(decided, leftOut + researched + failed)
  const rest = found - leftOut - researched - failed
  const parts: TallyPart[] = [
    { label: 'Found', value: found },
    { label: 'Left out', value: leftOut },
    { label: 'Researched', value: researched },
  ]
  if (failed > 0) {
    parts.push({ label: 'Failed', value: failed })
  }
  if (rest > 0) {
    parts.push({ label: ended ? 'Not researched' : 'Waiting', value: rest })
  }
  parts.push({ label: 'Good leads', value: good })
  return {
    parts,
    deciding: false,
    setAside: counts.left_out == null ? null : Math.max(0, counts.skipped - counts.left_out),
  }
}

/** The line as one string: "Found 60 · Left out 18 · Researched 42 · Good leads 7". */
export function tallyLine(tally: RunTally): string {
  return tally.parts.map((part) => `${part.label} ${formatNumber(part.value)}`).join(' · ')
}
