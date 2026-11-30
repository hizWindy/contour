/**
 * The Research tab keeps what it shows in the address (PLAN-V29 T3-3), so a link, Back or a reload
 * shows the same page.
 *
 * - **The box:** the company asked about, `?company=Northwind`, with `city`, `website` and
 *   `hubspot_id` when known. A link from elsewhere opens the box filled in, like Home's box, and
 *   "Research again" on a report, which adds `again=1`: the person asked for a new research, so
 *   the question is the main action even while the report is fresh. The box's own writes drop it.
 *   A HubSpot id is kept only with the name it came with: a person who types another name means
 *   another company.
 * - **Reports:** whose (`?who=mine` or `?who=team`; All, the default, has none), the search
 *   (`?q=northwind`) and the page (`?page=2`). A change of whose or of the search goes back to
 *   page 1.
 * - **The view** (T4-2, choice 18): Reports, the default, or My accounts (`?view=accounts`), with
 *   its own page and, from a link, another month (`?month=2026-11`). A change of view goes back to
 *   page 1.
 *
 * The page and its prefetch build the list's request the same way, from here.
 */
import type { AccountPicksQuery } from '@/api/hooks/accounts'
import type { CurrentAsk, ReportsQuery } from '@/api/hooks/research'
import type { ReportRow, ReportWho, ResearchStartIn } from '@/api/types'

export const RESEARCH_PATH = '/research'
export const REPORTS_PAGE_SIZE = 25
/** Typed words wait this long after the last key before a request goes (DESIGN.md "Speed"). */
export const SETTLE_MS = 250

/** The server's limits on the box (T3-2): a name the run can research, a city, a website. */
export const NAME_MAX = 80
export const CITY_MAX = 120
export const WEBSITE_MAX = 300
const SEARCH_MAX = 120
/** Fewer letters than this ask nothing: no company name is one letter. */
export const NAME_MIN = 2
const HUBSPOT_ID = /^[0-9]{1,32}$/

/** A report's own page. */
export function reportPath(reportId: string): string {
  return `${RESEARCH_PATH}/${encodeURIComponent(reportId)}`
}

// --- The box -------------------------------------------------------------------------------------

export interface CompanyAsk {
  company: string
  city: string
  website: string
  /** The HubSpot company it is, when it came picked from our copy (a link from elsewhere). */
  hubspotId: string | null
}

export const NO_ASK: CompanyAsk = { company: '', city: '', website: '', hubspotId: null }

function clip(value: string | null, max: number): string {
  return (value ?? '').slice(0, max)
}

export function readAsk(search: URLSearchParams): CompanyAsk {
  const hubspot = search.get('hubspot_id')
  return {
    company: clip(search.get('company'), NAME_MAX),
    city: clip(search.get('city'), CITY_MAX),
    website: clip(search.get('website'), WEBSITE_MAX),
    hubspotId: hubspot !== null && HUBSPOT_ID.test(hubspot) ? hubspot : null,
  }
}

/** "Research again" opened the box (see the module text). */
export function isAgain(search: URLSearchParams): boolean {
  return search.get('again') === '1'
}

/** The address's search with the box's company in it. An empty part is left out. */
export function writeAsk(search: URLSearchParams, ask: CompanyAsk): URLSearchParams {
  const params = new URLSearchParams(search)
  for (const key of ['company', 'city', 'website', 'hubspot_id', 'again']) params.delete(key)
  const company = ask.company.trim()
  if (company !== '') params.set('company', company)
  if (ask.city.trim() !== '') params.set('city', ask.city.trim())
  if (ask.website.trim() !== '') params.set('website', ask.website.trim())
  if (company !== '' && ask.hubspotId !== null && HUBSPOT_ID.test(ask.hubspotId)) {
    params.set('hubspot_id', ask.hubspotId)
  }
  return params
}

/** A link to the box, filled in: Home's box, "Research again", and the links T3-4 adds. */
export function researchHref(ask: Partial<CompanyAsk> = {}): string {
  const query = writeAsk(new URLSearchParams(), { ...NO_ASK, ...ask }).toString()
  return query ? `${RESEARCH_PATH}?${query}` : RESEARCH_PATH
}

/** The box filled in again from one research: its name, city, website and HubSpot company. */
export function againHref(row: Pick<ReportRow, 'company' | 'city' | 'domain' | 'hubspot_id'>) {
  const params = writeAsk(new URLSearchParams(), {
    company: row.company,
    city: row.city ?? '',
    website: row.domain ?? '',
    hubspotId: row.hubspot_id,
  })
  params.set('again', '1')
  return `${RESEARCH_PATH}?${params.toString()}`
}

/** What the box asks the server, or null while there is too little to ask about. */
export function currentAsk(ask: CompanyAsk): CurrentAsk | null {
  const name = ask.company.trim()
  if (name.length < NAME_MIN && ask.hubspotId === null) return null
  const city = ask.city.trim()
  const website = ask.website.trim()
  return {
    name,
    ...(city ? { city } : {}),
    ...(website ? { website } : {}),
    ...(ask.hubspotId ? { hubspot_id: ask.hubspotId } : {}),
  }
}

/** What a start sends, from what the box asked: the same company the answer was about. */
export function startBody(asked: CurrentAsk): ResearchStartIn {
  return {
    company: asked.name ?? '',
    ...(asked.city ? { city: asked.city } : {}),
    ...(asked.website ? { website: asked.website } : {}),
    ...(asked.hubspot_id ? { hubspot_id: asked.hubspot_id } : {}),
  }
}

// --- Links from other pages (T3-4, choice 20) -------------------------------------------------

/** A company as the Companies page knows it: its key (a HubSpot id, or "lead:<id>"), and more. */
export interface ResearchCompany {
  key: string
  name: string
  city?: string | null
  domain?: string | null
}

/** The HubSpot company it is, when its key is one. */
function hubspotIdOf(company: ResearchCompany): string | null {
  return HUBSPOT_ID.test(company.key) ? company.key : null
}

/** What `GET /research/current` is asked: by HubSpot id when there is one, else by the name. */
export function currentAskOf(company: ResearchCompany): CurrentAsk {
  const hubspotId = hubspotIdOf(company)
  if (hubspotId) return { hubspot_id: hubspotId }
  const city = company.city?.trim()
  const website = company.domain?.trim()
  return {
    name: company.name.trim(),
    ...(city ? { city } : {}),
    ...(website ? { website } : {}),
  }
}

/** "Research this company": the box, filled in with the company. */
export function researchThisHref(company: ResearchCompany): string {
  return researchHref({
    company: company.name,
    city: company.city ?? '',
    website: company.domain ?? '',
    hubspotId: hubspotIdOf(company),
  })
}

// --- Reports -------------------------------------------------------------------------------------

export interface ReportsView {
  who: ReportWho
  /** The search, as typed. */
  q: string
  /** The page, from 0. The address shows it from 1. */
  page: number
}

export const FIRST_REPORTS: ReportsView = { who: 'all', q: '', page: 0 }

function readWho(value: string | null): ReportWho {
  return value === 'mine' || value === 'team' ? value : 'all'
}

export function readReports(search: URLSearchParams): ReportsView {
  const page = Number.parseInt(search.get('page') ?? '1', 10)
  return {
    who: readWho(search.get('who')),
    q: clip(search.get('q'), SEARCH_MAX),
    page: Number.isFinite(page) && page > 1 ? page - 1 : 0,
  }
}

/** The address's search with `changes` made (see the module text). */
export function writeReports(
  search: URLSearchParams,
  changes: Partial<ReportsView>,
): URLSearchParams {
  const before = readReports(search)
  const next: ReportsView = { ...before, ...changes }
  if (
    changes.page === undefined &&
    (next.who !== before.who || next.q.trim() !== before.q.trim())
  ) {
    next.page = 0
  }
  const params = new URLSearchParams(search)
  for (const key of ['who', 'q', 'page']) params.delete(key)
  if (next.who !== 'all') params.set('who', next.who)
  if (next.q.trim() !== '') params.set('q', next.q)
  if (next.page > 0) params.set('page', String(next.page + 1))
  return params
}

/** Reports filtered to one company's name: its history (PLAN-V29 choice 19). */
export function historyHref(company: string): string {
  const query = writeReports(new URLSearchParams(), { q: company.trim() }).toString()
  return query ? `${RESEARCH_PATH}?${query}` : RESEARCH_PATH
}

/** What the list asks the server for, the same from the page and from its prefetch. */
export function reportsQuery(view: ReportsView): ReportsQuery {
  const q = view.q.trim()
  return {
    who: view.who,
    ...(q ? { q } : {}),
    limit: REPORTS_PAGE_SIZE,
    offset: view.page * REPORTS_PAGE_SIZE,
  }
}

/**
 * What the Home card asks for: the Research page's own first request, so opening Research from
 * Home finds its list there.
 */
export const HOME_REPORTS: ReportsQuery = reportsQuery(FIRST_REPORTS)

// --- The two views (choice 18) ---------------------------------------------------------------

export type ResearchView = 'reports' | 'accounts'

export function readView(search: URLSearchParams): ResearchView {
  return search.get('view') === 'accounts' ? 'accounts' : 'reports'
}

/** The address with another view: its page and month start again. */
export function writeView(search: URLSearchParams, view: ResearchView): URLSearchParams {
  const params = new URLSearchParams(search)
  for (const key of ['view', 'page', 'month']) params.delete(key)
  if (view === 'accounts') params.set('view', 'accounts')
  return params
}

/** My accounts in Research: Today's "See all" and Companies' empty "Worth a call" link here. */
export const ACCOUNTS_HREF = `${RESEARCH_PATH}?view=accounts`

// --- My accounts (T4-2, choices 26 and 27) ---------------------------------------------------

export const PICKS_PAGE_SIZE = 50
/** Today's part: the top 5. */
export const TODAY_PICKS: AccountPicksQuery = { limit: 5 }
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/

export interface AccountsView {
  /** Another month's list, like 2026-11. Null: the newest one that covered me. */
  month: string | null
  /** The page, from 0. The address shows it from 1. */
  page: number
}

export function readAccounts(search: URLSearchParams): AccountsView {
  const month = search.get('month')
  const page = Number.parseInt(search.get('page') ?? '1', 10)
  return {
    month: month !== null && MONTH.test(month) ? month : null,
    page: Number.isFinite(page) && page > 1 ? page - 1 : 0,
  }
}

export function writeAccounts(
  search: URLSearchParams,
  changes: Partial<AccountsView>,
): URLSearchParams {
  const next: AccountsView = { ...readAccounts(search), ...changes }
  const params = new URLSearchParams(search)
  for (const key of ['month', 'page']) params.delete(key)
  if (next.month !== null && MONTH.test(next.month)) params.set('month', next.month)
  if (next.page > 0) params.set('page', String(next.page + 1))
  return params
}

/** What the list asks the server for, the same from the page and from its prefetch. */
export function picksQuery(view: AccountsView): AccountPicksQuery {
  return {
    limit: PICKS_PAGE_SIZE,
    offset: view.page * PICKS_PAGE_SIZE,
    ...(view.month ? { month: view.month } : {}),
  }
}

/** A pick's company page, by its HubSpot id. */
export function companyPath(hubspotId: string): string {
  return `/companies/${encodeURIComponent(hubspotId)}`
}
