/**
 * TanStack Query setup, and the shared query keys.
 *
 * Every server call goes through a query or a mutation, so each page shows loading, empty and
 * error states the same way. The hooks for each group of routes are in `src/api/hooks/`. A page
 * adds its own queries inside its own folder, and uses the keys below when it reads or
 * invalidates what another page may also show (a run, a lead, the settings).
 */
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { isAbort, isApiProblem } from './client'
import { connectionOf, problemKind } from './connection'
import type { QueryOf } from './types'
import type { CallNoteQuery, MeetingQuery } from '@/api/types'

const MAX_RETRIES = 2

/**
 * How long an answer counts as fresh, so that going back to a page asks the backend nothing. A read
 * of something that AI is writing says 0 for it: opened again, it asks at once.
 */
export const FRESH_MS = 15_000

/** The longest wait a `Retry-After` may ask for before a retry. */
const MAX_RETRY_AFTER_MS = 30_000

/** A deploy gives no `Retry-After`, and takes about a minute. */
const UPDATING_RETRY_MS = 5_000

/**
 * Retry a read only when trying again could help: the server was out of reach, didn't answer in
 * time, is updating or busy, or broke (a 5xx). Never a 4xx, or a 501 ("not built"), which a retry
 * can't fix.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES || isAbort(error)) {
    return false
  }
  const kind = problemKind(error)
  // The demo's reset is told at once, in one calm line, and the connection's own check asks again
  // every 10 seconds (`connection.ts`): a read that kept retrying would only hide it for a while.
  return kind !== null && kind !== 'answer' && kind !== 'resetting'
}

/**
 * The wait before retry number `failureCount`: what the server's `Retry-After` asks (at most 30 s),
 * 5 s while it updates, else 1 s, then 2 s.
 */
export function retryDelay(failureCount: number, error?: unknown): number {
  if (isApiProblem(error) && error.retry_after_seconds !== null) {
    return Math.min(error.retry_after_seconds * 1000, MAX_RETRY_AFTER_MS)
  }
  if (problemKind(error) === 'updating') {
    return UPDATING_RETRY_MS
  }
  return Math.min(1000 * 2 ** failureCount, 5000)
}

/**
 * The app's query client. A read counts as fresh for 15 seconds. A change (a mutation) is never
 * repeated by itself, because a repeated "start run" or "reject" is not safe.
 *
 * One place for errors (PLAN-V15 T2-2): every failed read and change, and every good answer, goes
 * to the connection state (`connection.ts`). The connection bar and the error pages read it, so a
 * page never has to.
 */
/** When each client last asked "who is signed in" again on the demo site. */
const askedWhoAt = new WeakMap<QueryClient, number>()
/** A question that waits for the gap to pass, so the last reason to ask is never lost. */
const askWhoLater = new WeakMap<QueryClient, ReturnType<typeof setTimeout>>()
/** At most one such question in this long, however many pages or reads ask for it. */
export const ASK_WHO_GAP_MS = 5000

/**
 * On the demo site, asks "who is signed in" again (PLAN-V39 T4-3). A switch in Settings → Demo
 * hides a project for everyone at once, and its list comes with that answer. So a person already
 * on the site learns of it soon and by itself: when their tab gets the focus back, and when the
 * server answers "not found". Only where the server said this is the demo: live asks nothing.
 */
export function askWhoAgainOnDemo(client: QueryClient): void {
  const me = client.getQueryData<{ demo?: boolean }>(queryKeys.auth.me())
  if (me?.demo !== true) return
  const now = Date.now()
  const wait = (askedWhoAt.get(client) ?? 0) + ASK_WHO_GAP_MS - now
  if (wait > 0) {
    // Asked a moment ago: once more when the gap has passed, and only once.
    if (!askWhoLater.has(client)) {
      askWhoLater.set(
        client,
        setTimeout(() => {
          askWhoLater.delete(client)
          askWhoAgainOnDemo(client)
        }, wait),
      )
    }
    return
  }
  askedWhoAt.set(client, now)
  void client.invalidateQueries({ queryKey: queryKeys.auth.me() })
}

/** A "not found" on the demo site may be a project hidden a moment ago. */
function noteNotFound(client: QueryClient, error: unknown): void {
  if (isApiProblem(error) && error.status === 404) askWhoAgainOnDemo(client)
}

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        connectionOf(client).noteError(error)
        noteNotFound(client, error)
      },
      onSuccess: () => {
        connectionOf(client).noteSuccess()
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        connectionOf(client).noteError(error)
        noteNotFound(client, error)
      },
      onSuccess: () => {
        connectionOf(client).noteSuccess()
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: FRESH_MS,
        gcTime: 5 * 60_000,
        retry: shouldRetry,
        retryDelay,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  })
  return client
}

/**
 * Cache times for reads that change more slowly (or cost more) than the 15 seconds above
 * (PLAN-V7 C3). `staleTime` is how long an answer counts as fresh, so going back to a page inside
 * that time asks the backend nothing. `gcTime` is how long an unused answer is kept, and it must be
 * longer than `staleTime`, or the longer time means nothing.
 *
 * A change you make (a Reject, a new run, a saved setting) clears what it affects with
 * `invalidateQueries`, whatever time is set here, so a longer time never hides your own change.
 * The run options stay at the 15 seconds: they hold "left today", which each run changes.
 */
export const CACHE_TIMES = {
  /** The rules change only when the team publishes new ones. */
  rules: { staleTime: 10 * 60_000, gcTime: 30 * 60_000 },
  /** The filter counts are the costliest read, and a few seconds old is fine. */
  counts: { staleTime: 30_000 },
} as const

/*
  The shared keys. Keep this list small and stable: pages build on it.
  A key starts with its group, so `invalidateQueries({ queryKey: queryKeys.runs.all })` refreshes
  every run query (lists, details, logs, summaries) and nothing else.
*/
export const queryKeys = {
  auth: {
    all: ['auth'] as const,
    me: () => ['auth', 'me'] as const,
  },
  runs: {
    all: ['runs'] as const,
    lists: () => ['runs', 'list'] as const,
    list: (query: QueryOf<'list_runs'>) => ['runs', 'list', query ?? {}] as const,
    detail: (runId: string) => ['runs', 'detail', runId] as const,
    log: (runId: string, after: number) => ['runs', 'log', runId, after] as const,
    summary: (since: string | undefined) => ['runs', 'summary', since ?? null] as const,
    estimate: (body: unknown) => ['runs', 'estimate', body] as const,
  },
  settings: {
    all: ['settings'] as const,
    /** This month's live voice, under its limit (PLAN-V28 T1-5): a saved setting reads it again. */
    liveVoiceMonth: () => ['settings', 'live-voice-month'] as const,
    /**
     * Admin's AI tasks (PLAN-V31 T1-5): a saved setting reads them again, since a row may follow
     * a shared setting, like the main model.
     */
    aiTasks: () => ['settings', 'ai-tasks'] as const,
  },
  today: {
    /**
     * What the projects add to Today for me (PLAN-V35 T1-4): Home's read for someone who can't
     * open Today. Today's own answer holds the same items, under Companies' key.
     */
    items: () => ['today', 'items'] as const,
  },
  schedules: {
    all: ['schedules'] as const,
    /** The Lead Finder's city schedules as one plan, and the round so far (PLAN-V13 T1-3). */
    round: () => ['schedules', 'lead-finder'] as const,
  },
  health: {
    all: ['health'] as const,
  },
  /** Core Signal's credits this month and before, for the Platform admin (PLAN-V30 T1-2). */
  coresignal: {
    all: ['coresignal'] as const,
    usage: () => ['coresignal', 'usage'] as const,
  },
  /** Property Daily and Arealytics, for Admin's Sources tab (PLAN-V16 T3-6). */
  sources: {
    all: ['sources'] as const,
  },
  leads: {
    all: ['leads'] as const,
    lists: () => ['leads', 'list'] as const,
    list: (query: QueryOf<'list_leads'>) => ['leads', 'list', query ?? {}] as const,
    facets: (query: QueryOf<'lead_facets'>) => ['leads', 'facets', query ?? {}] as const,
    allFacets: () => ['leads', 'facets'] as const,
    map: (query: QueryOf<'lead_map'>) => ['leads', 'map', query ?? {}] as const,
    allMaps: () => ['leads', 'map'] as const,
    /** Would call, Wouldn't call and not marked, for one list's filters (PLAN-V29 T1-4). */
    marks: (query: QueryOf<'lead_marks'>) => ['leads', 'marks', query ?? {}] as const,
    allMarks: () => ['leads', 'marks'] as const,
    detail: (leadId: string) => ['leads', 'detail', leadId] as const,
    similar: (leadId: string) => ['leads', 'similar', leadId] as const,
  },
  /**
   * Get email, Get phone and Save to HubSpot on the lead card (PLAN-V34 T5-3 to T5-5), apart from
   * `leads`, so a change to the leads never reads them again. `found` holds what a click found,
   * in this page's memory only: it is never fetched.
   */
  leadContacts: {
    all: ['lead-contacts'] as const,
    /** Every lead's offer: a click changes this month's credits for all of them. */
    offers: () => ['lead-contacts', 'offer'] as const,
    offer: (leadId: string) => ['lead-contacts', 'offer', leadId] as const,
    found: (leadId: string, person: string) => ['lead-contacts', 'found', leadId, person] as const,
    phone: (requestId: string) => ['lead-contacts', 'phone', requestId] as const,
  },
  runOptions: {
    all: ['run-options'] as const,
  },
  rules: {
    all: ['rules'] as const,
  },
  watchlist: {
    all: ['watchlist'] as const,
    list: (query: QueryOf<'get_watchlist'>) => ['watchlist', query ?? {}] as const,
  },
  tests: {
    all: ['tests'] as const,
    report: (runId: string) => ['tests', 'report', runId] as const,
  },
  searches: {
    all: ['searches'] as const,
    list: (query: QueryOf<'get_searches'>) => ['searches', query ?? {}] as const,
    totals: (runId: string) => ['searches', 'totals', runId] as const,
  },
  memory: {
    all: ['memory'] as const,
    search: (query: QueryOf<'search_memory'>) => ['memory', 'search', query] as const,
  },
  companies: {
    all: ['companies'] as const,
    lists: () => ['companies', 'list'] as const,
    list: (query: QueryOf<'list_companies'>) => ['companies', 'list', query ?? {}] as const,
    facets: () => ['companies', 'facets'] as const,
    detail: (key: string) => ['companies', 'detail', key] as const,
    search: (q: string) => ['companies', 'search', q] as const,
    facts: (key: string, contactId: string | null) =>
      ['companies', 'facts', key, contactId ?? null] as const,
    prep: (id: string) => ['companies', 'prep', id] as const,
    today: () => ['companies', 'today'] as const,
    edits: (key: string, contactId: string | null) =>
      ['companies', 'edits', key, contactId ?? null] as const,
    style: () => ['companies', 'style'] as const,
    /** Call notes (PLAN-V17): every query about them, the switches and limits, the counts. */
    callNotes: () => ['companies', 'call-notes'] as const,
    callNoteOptions: () => ['companies', 'call-notes', 'options'] as const,
    callNoteSummary: () => ['companies', 'call-notes', 'summary'] as const,
    /** Every page of notes (Activity's tabs, T3-6), and one page by its filters. */
    callNoteLists: () => ['companies', 'call-notes', 'list'] as const,
    callNoteList: (query: CallNoteQuery) => ['companies', 'call-notes', 'list', query] as const,
    callNote: (id: string) => ['companies', 'call-notes', 'note', id] as const,
    /**
     * HubSpot's values now, for a list of notes. Outside `callNotes()` on purpose: an edit asks
     * for the lists again, and must not read every company in HubSpot again with them.
     */
    callNotePreview: (ids: readonly string[]) => ['companies', 'call-note-preview', ids] as const,
    /** Meetings and the pre-meeting form (PLAN-V17 Stage B): every query about them. */
    meetings: () => ['companies', 'meetings'] as const,
    /** Contour team HubSpot owners for pre-read sending (PLAN-V19 T2-3). */
    team: () => ['companies', 'team'] as const,
    /** Every page of meetings (Upcoming and Past, mine and the team's), and one by its filters. */
    meetingLists: () => ['companies', 'meetings', 'list'] as const,
    meetingList: (query: MeetingQuery) => ['companies', 'meetings', 'list', query] as const,
    /** One HubSpot meeting, by HubSpot's id (its link, on the pre-read page). */
    meeting: (meetingId: string) => ['companies', 'meetings', 'meeting', meetingId] as const,
    /** One pre-meeting form, by its id (the pre-read page, T3-10). */
    meetingForm: (id: string) => ['companies', 'meetings', 'form', id] as const,
    // The counts for Home (T3-11) have their key in `hooks/meeting-summary.ts`, under `meetings()`.
  },
  hubspot: {
    all: ['hubspot'] as const,
    summary: () => ['hubspot', 'summary'] as const,
    status: () => ['hubspot', 'status'] as const,
    syncs: () => ['hubspot', 'syncs'] as const,
    writes: () => ['hubspot', 'writes'] as const,
    lead: (leadId: string) => ['hubspot', 'lead', leadId] as const,
    /** HubSpot's owners, for the People tab's pick list (PLAN-V17 T3-7). */
    owners: () => ['hubspot', 'owners'] as const,
  },
  people: {
    /** Everyone with an account (the People tab). */
    all: ['people'] as const,
  },
  /** The Deals tab (PLAN-V29 T5-5): every query about it starts with `deals`. */
  deals: {
    all: ['deals'] as const,
    owners: () => ['deals', 'owners'] as const,
    lists: () => ['deals', 'list'] as const,
    list: (query: QueryOf<'list_deals'>) => ['deals', 'list', query ?? {}] as const,
    /** One deal's page, with the list it was opened from (for its place, J and K). */
    deal: (dealId: string, query: QueryOf<'read_deal'>) =>
      ['deals', 'deal', dealId, query ?? {}] as const,
    allOfDeal: (dealId: string) => ['deals', 'deal', dealId] as const,
    review: (dealId: string, reviewId: string) => ['deals', 'review', dealId, reviewId] as const,
  },
  /**
   * The Dashboards tab (PLAN-V30 T3-1): every query about it starts with `dashboards`. The list of
   * modules (with my star) and each module, each for a scope ("team" or "me"). A saved target
   * clears them all, so a changed target shows at once.
   */
  dashboards: {
    all: ['dashboards'] as const,
    lists: () => ['dashboards', 'list'] as const,
    list: (scope: string) => ['dashboards', 'list', scope] as const,
    module: (key: string, scope: string) => ['dashboards', 'module', key, scope] as const,
  },
}
