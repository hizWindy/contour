/**
 * A fake backend for the Deals tests (PLAN-V29 T5-5). It answers as T5-5's routes do, keeps what
 * changes between requests (a review that runs, then ends), and records every request, so a test
 * can check what was sent and how often. The words it answers with are the backend's own
 * (`apps/companies/deals/service.py`, `review.py`, `update.py`). Made-up names only
 * (`fixtures.ts`).
 *
 * A deal's page has the fixture's parts (`dealOut`), with any of a test's own (`pages`), like the
 * sample deal's (PLAN-V32 T2-4). The reviews it starts end as `readyReview`, in PLAN-V32's shape.
 *
 * The list and a deal's page take PLAN-V31 T5-1's `sort` (newest first unless `rating`) and
 * `flag` (one check's id; any other is the backend's 422), and the list adds up its `groups`
 * after the words and the flag, before the rating, as the backend does.
 *
 *     const server = dealServer({ reviews: { [RED_ID]: readyReview() } })
 *     ... sentTo(server, 'POST', `${DEALS_PATH}/${RED_ID}/review`) lists each start.
 */
import { vi } from 'vitest'
import type {
  AssistantTaskIn,
  DealFillOut,
  DealLink,
  DealOut,
  DealOwners,
  DealPage,
  DealReviewOut,
  DealRow,
  HubSpotWrite,
} from '@/api/types'
import type { JobLine } from '@/api/hooks/ops'
import { makeWrite } from '@/components/hubspot/test-write'
import { SAMPLE_USER } from '@/test/fake-auth'
import {
  AMBER,
  CHECKED_ON,
  dealOut,
  fillsOut,
  GREEN,
  groupsOf,
  OWNERS,
  readyReview,
  RED,
} from './fixtures'

export const DEALS_PATH = '/api/v1/companies/deals'
export const TASKS_PATH = '/api/v1/companies/assistant/tasks'

/** The backend's words, for the tests to check against. */
export const WORDS = {
  viewerNote: "Viewers can read a deal's review, but can't start one.",
  reviewsOff:
    "Deal reviews are switched off. An admin can switch them on in Admin, Settings. The deal's checks still show.",
  dayCap:
    "Deal reviews have reached today's limit of US$1.00. They start again tomorrow. An admin can raise it in Admin, Settings.",
  notActive:
    "HubSpot marks its stage closed now, so it isn't on the Deals tab. Go back to the list.",
  updatesOff: "Updating deals isn't on yet. Ask your Platform admin.",
  claudeBusy: 'Claude is busy right now. Try again in a minute.',
} as const

export interface Sent {
  method: string
  path: string
  search: URLSearchParams
  body: unknown
  headers: Headers
}

/** A problem the server answers with, in its own words. */
export interface Refusal {
  status: number
  code: string
  title: string
  detail: string
}

/** Every database connection busy for a moment (`core/api/errors.py`): a reason that passes. */
export const BUSY: Refusal = {
  status: 503,
  code: 'busy',
  title: 'Contour is busy',
  detail: 'Try again in a few seconds.',
}

export const DAY_CAP: Refusal = {
  status: 409,
  code: 'deal_review_day_cap',
  title: "Deal reviews have reached today's limit",
  detail: WORDS.dayCap,
}

export interface DealServer {
  sent: Sent[]
  /**
   * Sign-in off (everything open), a Viewer with the Deals tick, a staff member with the Deals
   * tick whose account is marked "No HubSpot user" (PLAN-V23 T3-1), or a staff member with the
   * Deals tick alone, so no call prep (PLAN-V32 choice 18).
   */
  signIn: 'off' | 'viewer' | 'no_hubspot_user' | 'staff'
  /**
   * The projects the demo site hides (PLAN-V39 choice 10). With one or more, the sign-in answer
   * is the demo's: `demo: true` and `hidden_projects`. None: live's answer, as before.
   */
  hidden: string[]
  owners: DealOwners | 'fail'
  /** Every active deal, in the server's order: red, then amber, then green. */
  deals: DealRow[]
  /** The list's sentence, as for an owner with no deals. */
  sentence: string | null
  /** A deal's page beyond the fixture's, by deal id. */
  pages: Record<string, Partial<DealOut>>
  /** Deals HubSpot marks closed now: their page is a 404. */
  closed: string[]
  /** Each deal's latest review, as the server holds it. */
  reviews: Record<string, DealReviewOut>
  /** A start the server refuses. */
  refuse: Refusal | null
  /** A start that fails once, then goes, like the database busy for a moment. */
  refuseOnce: Refusal | null
  /** How many reads a new review stays `reviewing`. */
  reads: number
  /** How many requests are ahead of a new review at Claude. */
  ahead: number | null
  /**
   * The calls a review reads while it writes (PLAN-V31 T2-2), for "Reading 8 calls", or null
   * for none. Each read moves a running review one step on, up to its third, "Writing the review".
   */
  calls: number | null
  /** How long a review usually takes, in seconds, or null with too few timed reviews. */
  usual: number | null
  /** How a review ends. */
  ends: 'ready' | 'failed'
  /** The fills' preview. */
  preview: DealFillOut
  /** Each deal's fills as the log has them once sent (`DealOut.fills`). */
  logs: Record<string, DealFillOut>
  /** Why a task can't be written yet, or null when it can. */
  taskWaiting: string | null
  /** The list fails with a 500. */
  failList: boolean
  /** Holds the picker's answer until `release` (a picker that loads slowly). */
  holdOwners: boolean
  release: (() => void) | null
  /**
   * Each deal's job in Ops, by deal id (`GET /client-jobs/by-deal/{deal_id}`, PLAN-V35 T4-4).
   * A deal not named here has none.
   */
  jobLines: Record<string, JobLine>
}

function problem({ status, code, title, detail }: Refusal): Response {
  return Response.json({ title, status, detail, code }, { status })
}

function signedIn(
  change: { role: 'viewer' | 'staff'; hubspot?: 'none' },
  demo: { demo?: boolean; hidden_projects?: string[] } = {},
): Response {
  return Response.json({
    auth_required: true,
    user: {
      ...SAMPLE_USER,
      apps: ['companies'],
      features: ['companies.deals'],
      ...change,
    },
    session: null,
    ...demo,
  })
}

/** Whose deals: Me (Jo Sample here), everyone, or one owner's. */
function whose(server: DealServer, owner: string): DealRow[] {
  if (owner === 'everyone') return server.deals
  if (owner === 'me') {
    const me = server.owners === 'fail' ? OWNERS.me : server.owners.me
    return me ? server.deals.filter((row) => row.owner_id === me.owner_id) : []
  }
  return server.deals.filter((row) => row.owner_id === owner)
}

/** The checks' ids, the only `flag` values the routes take (`rules.yaml`). */
export const CHECK_IDS = [
  'close_date_passed',
  'no_next_step',
  'no_contact',
  'stuck_in_stage',
  'senior_not_contacted',
  'no_decision_maker',
  'incumbent_or_competitor',
  'few_contacts',
] as const

const RATING_ORDER: Record<DealRow['rating'], number> = { red: 0, amber: 1, green: 2 }

/** Newest first by HubSpot's created date, none last; then the name (PLAN-V31 T5-1). */
function newest(a: DealRow, b: DealRow): number {
  const one = a.created_in_hubspot ?? ''
  const two = b.created_in_hubspot ?? ''
  if (one !== two) {
    if (!one) return 1
    if (!two) return -1
    return one < two ? 1 : -1
  }
  return a.name.localeCompare(b.name)
}

/** `sort=rating`: red, then amber, then green, newest first inside each. */
function byRating(a: DealRow, b: DealRow): number {
  return RATING_ORDER[a.rating] - RATING_ORDER[b.rating] || newest(a, b)
}

/**
 * Whose deals, then the words and the flag (`narrowed`, which the groups count), then the rating
 * (`rows`), in the order asked for.
 */
function listOf(
  server: DealServer,
  search: URLSearchParams,
): { mine: DealRow[]; narrowed: DealRow[]; rows: DealRow[] } {
  const owner = search.get('owner') ?? 'me'
  const rating = search.get('rating')
  const flag = search.get('flag')
  const q = (search.get('q') ?? '').toLowerCase()
  const mine = whose(server, owner)
  const narrowed = mine
    .filter(
      (row) =>
        (flag === null || (row.flag_ids ?? []).some((id) => id === flag)) &&
        (q === '' || `${row.name} ${row.company_name}`.toLowerCase().includes(q)),
    )
    .sort(search.get('sort') === 'rating' ? byRating : newest)
  const rows = narrowed.filter((row) => rating === null || row.rating === rating)
  return { mine, narrowed, rows }
}

/** A flag the checks don't have: the routes' 422, in the backend's own words. */
function unknownFlag(search: URLSearchParams): Response | null {
  const flag = search.get('flag')
  if (flag === null || CHECK_IDS.some((id) => id === flag)) return null
  return problem({
    status: 422,
    code: 'unknown_flag',
    title: "We can't filter deals by that",
    detail: "This link filters deals by a flag we don't know. Open Deals without it.",
  })
}

function ownerName(server: DealServer, owner: string): string | null {
  if (owner === 'everyone' || server.owners === 'fail') return null
  if (owner === 'me') return server.owners.me?.name ?? null
  return server.owners.owners.find((item) => item.owner_id === owner)?.name ?? null
}

function listPage(server: DealServer, search: URLSearchParams): DealPage {
  const owner = search.get('owner') ?? 'me'
  const limit = Number(search.get('limit') ?? '50')
  const offset = Number(search.get('offset') ?? '0')
  const { mine, narrowed, rows } = listOf(server, search)
  const count = (rating: DealRow['rating']): number =>
    mine.filter((row) => row.rating === rating).length
  // Me without a HubSpot owner is empty, and says why, as the backend does.
  const noMe =
    owner === 'me' && server.owners !== 'fail' && server.owners.me === null
      ? server.owners.me_sentence
      : null
  return {
    owner,
    owner_name: ownerName(server, owner),
    sentence: noMe ?? server.sentence,
    items: rows.slice(offset, offset + limit),
    total: rows.length,
    counts: { red: count('red'), amber: count('amber'), green: count('green') },
    groups: groupsOf(narrowed),
    limit,
    offset,
    checked_on: CHECKED_ON,
  }
}

function link(row: DealRow | undefined): DealLink | null {
  return row ? { deal_id: row.deal_id, name: row.name } : null
}

function dealPageOf(server: DealServer, dealId: string, search: URLSearchParams): Response {
  const row = server.deals.find((item) => item.deal_id === dealId)
  if (!row) {
    return problem({
      status: 404,
      code: 'deal_not_found',
      title: "We can't find that deal",
      detail:
        'This deal is no longer in our HubSpot copy. Sync with HubSpot, then open the deal again.',
    })
  }
  if (server.closed.includes(dealId)) {
    return problem({
      status: 404,
      code: 'deal_not_active',
      title: "This deal isn't active",
      detail: WORDS.notActive,
    })
  }
  const { rows } = listOf(server, search)
  const index = rows.findIndex((item) => item.deal_id === dealId)
  const canStart = server.signIn !== 'viewer'
  const review = server.reviews[dealId] ?? null
  const page: DealOut = {
    ...dealOut(row),
    review_can_start: canStart,
    review_note: canStart ? null : WORDS.viewerNote,
    ...server.pages[dealId],
    review,
    fills: review?.status === 'ready' ? (server.logs[dealId] ?? null) : null,
    position: index === -1 ? null : index + 1,
    total: rows.length,
    previous: index === -1 ? null : link(rows[index - 1]),
    next: index === -1 ? null : link(rows[index + 1]),
  }
  return Response.json(page)
}

let reviewCount = 0

/** The first review a test starts. The fixture's own (`REVIEW_ID`) is one the server had. */
export const STARTED_ID = '60000000-0000-4000-8000-000000000011'

function nextReviewId(): string {
  reviewCount += 1
  return `60000000-0000-4000-8000-${String(10 + reviewCount).padStart(12, '0')}`
}

function startReview(server: DealServer, dealId: string, again: boolean): Response {
  if (server.signIn === 'viewer') {
    return problem({
      status: 403,
      code: 'viewer_read_only',
      title: 'Viewers can only look',
      detail: 'Your role can read this page but not change it.',
    })
  }
  if (server.refuse) return problem(server.refuse)
  if (server.refuseOnce) {
    const once = server.refuseOnce
    server.refuseOnce = null
    return problem(once)
  }
  const held = server.reviews[dealId]
  if (held?.status === 'reviewing') return Response.json(held, { status: 202 })
  if (held?.status === 'ready' && !again) {
    return Response.json({ ...held, reused: true })
  }
  const review = readyReview({
    id: nextReviewId(),
    deal_id: dealId,
    status: 'reviewing',
    review: null,
    sources: [],
    waiting_ahead: server.ahead,
    finished_at: null,
    stage: 0,
    usual_seconds: server.usual,
  })
  server.reviews[dealId] = review
  return Response.json(review, { status: 202 })
}

function readReview(server: DealServer, dealId: string, reviewId: string): Response {
  const held = server.reviews[dealId]
  if (held?.id !== reviewId) {
    return problem({
      status: 404,
      code: 'deal_review_not_found',
      title: "We can't find that review",
      detail: 'Open the deal again.',
    })
  }
  if (held.status === 'reviewing') {
    if (server.reads > 0) {
      server.reads -= 1
      const ahead = held.waiting_ahead === null ? null : Math.max(0, held.waiting_ahead - 1)
      // One step on, up to the third: writing the review, when it reads the calls.
      const stage = Math.min((held.stage ?? 0) + 1, 2)
      const reading = stage === 2 && server.calls !== null
      server.reviews[dealId] = {
        ...held,
        waiting_ahead: ahead,
        stage,
        stage_count: reading ? { what: 'calls', count: server.calls ?? 0 } : null,
      }
    } else {
      server.reviews[dealId] =
        server.ends === 'ready'
          ? readyReview({ id: held.id, deal_id: dealId, stage: 3 })
          : readyReview({
              id: held.id,
              deal_id: dealId,
              status: 'failed',
              review: null,
              sources: [],
              error: WORDS.claudeBusy,
              // A failed review stops at the step it failed at.
              stage: held.stage ?? 0,
            })
    }
  }
  return Response.json(server.reviews[dealId])
}

function taskWrite(server: DealServer, body: AssistantTaskIn, done: boolean): HubSpotWrite {
  const base = makeWrite()
  return makeWrite({
    app: 'companies',
    subject: `task:${body.company_key}`,
    status: done ? 'done' : 'previewed',
    plan: {
      ...base.plan,
      kind: 'task',
      action: 'create',
      company_id: body.company_key,
      company_name: 'Northwind',
      deal_id: body.deal_id ?? null,
      fields: [],
      tasks: [`Email: ${body.subject}, due 30 Nov 2026, for you`],
      warnings: [],
    },
    can_write: server.taskWaiting === null,
    waiting_for: server.taskWaiting,
    hubspot_url: done ? 'https://app.hubspot.com/contacts/1/record/0-27/8001' : null,
  })
}

async function respond(server: DealServer, request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method
  const text = method === 'GET' ? '' : await request.clone().text()
  const body: unknown = text ? JSON.parse(text) : null
  server.sent.push({ method, path, search: url.searchParams, body, headers: request.headers })

  if (path === '/api/v1/auth/me') {
    const demo = server.hidden.length > 0 ? { demo: true, hidden_projects: server.hidden } : {}
    if (server.signIn === 'viewer') return signedIn({ role: 'viewer' }, demo)
    if (server.signIn === 'no_hubspot_user') {
      return signedIn({ role: 'staff', hubspot: 'none' }, demo)
    }
    if (server.signIn === 'staff') return signedIn({ role: 'staff' }, demo)
    return Response.json({ auth_required: false, user: null, session: null, ...demo })
  }
  // The deal's job in Ops: one, or none. Never an error (the route is open to anyone signed in).
  if (path.startsWith('/api/v1/client-jobs/by-deal/')) {
    const job = server.jobLines[decodeURIComponent(path.split('/').pop() ?? '')]
    return Response.json({ jobs: job ? [job] : [], total: job ? 1 : 0, can_see: true })
  }
  if (path === `${DEALS_PATH}/owners`) {
    if (server.holdOwners) {
      await new Promise<void>((resolve) => {
        server.release = resolve
      })
    }
    return server.owners === 'fail'
      ? problem({
          status: 500,
          code: 'server_error',
          title: 'Something went wrong on our side',
          detail: 'Try again in a minute.',
        })
      : Response.json(server.owners)
  }
  if (path === DEALS_PATH && method === 'GET') {
    if (server.failList) {
      return problem({
        status: 500,
        code: 'server_error',
        title: 'Something went wrong on our side',
        detail: 'Try again in a minute.',
      })
    }
    return unknownFlag(url.searchParams) ?? Response.json(listPage(server, url.searchParams))
  }
  if (path === `${TASKS_PATH}/preview` && method === 'POST') {
    return Response.json(taskWrite(server, body as AssistantTaskIn, false))
  }
  if (path === TASKS_PATH && method === 'POST') {
    return Response.json(taskWrite(server, body as AssistantTaskIn, true), { status: 201 })
  }
  const parts = path.startsWith(`${DEALS_PATH}/`)
    ? path.slice(DEALS_PATH.length + 1).split('/')
    : []
  const [dealId, part, reviewId] = parts
  if (dealId !== undefined && part === undefined && method === 'GET') {
    return unknownFlag(url.searchParams) ?? dealPageOf(server, dealId, url.searchParams)
  }
  if (dealId !== undefined && part === 'review' && method === 'POST') {
    return startReview(server, dealId, (body as { again?: boolean } | null)?.again === true)
  }
  if (dealId !== undefined && part === 'reviews' && reviewId !== undefined && method === 'GET') {
    return readReview(server, dealId, reviewId)
  }
  if (dealId !== undefined && part === 'fills' && reviewId === 'preview' && method === 'POST') {
    const asked = (body as { review_id?: string } | null)?.review_id ?? ''
    return Response.json({ ...server.preview, review_id: asked })
  }
  if (dealId !== undefined && part === 'fills' && reviewId === undefined && method === 'POST') {
    if (!server.preview.can_write) {
      return problem({
        status: 409,
        code: 'deal_updates_off',
        title: "Updating deals isn't on yet",
        detail: WORDS.updatesOff,
      })
    }
    const sent: DealFillOut = {
      ...server.preview,
      review_id: server.reviews[dealId]?.id ?? server.preview.review_id,
      status: 'done',
      fills: server.preview.fills.map((line) =>
        line.state === 'new' ? { ...line, state: 'written' } : line,
      ),
    }
    server.logs[dealId] = sent
    return Response.json(sent)
  }
  return problem({ status: 404, code: 'not_found', title: 'Not found', detail: 'Not here.' })
}

/** Starts the fake backend: the three deals, Jo Sample as Me, and no reviews yet. */
export function dealServer(changes: Partial<DealServer> = {}): DealServer {
  reviewCount = 0
  const server: DealServer = {
    sent: [],
    signIn: 'off',
    hidden: [],
    owners: OWNERS,
    deals: [RED, AMBER, GREEN],
    sentence: null,
    pages: {},
    closed: [],
    reviews: {},
    refuse: null,
    refuseOnce: null,
    reads: 1,
    ahead: 2,
    calls: null,
    usual: null,
    ends: 'ready',
    preview: fillsOut(),
    logs: {},
    taskWaiting: null,
    failList: false,
    holdOwners: false,
    release: null,
    jobLines: {},
    ...changes,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => respond(server, request)),
  )
  return server
}

/** The requests a test sent to one address, in order. */
export function sentTo(server: DealServer, method: string, path: string): Sent[] {
  return server.sent.filter((one) => one.method === method && one.path === path)
}
