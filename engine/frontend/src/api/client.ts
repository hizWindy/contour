/**
 * The one way the website talks to the backend.
 *
 * `api` is a typed openapi-fetch client. Its paths and types come from `openapi.json` (run
 * `npm run types` after the backend contract changes). The base URL is the relative `/api/v1`,
 * never an absolute address: in development Vite proxies `/api` to the backend, and a test checks
 * that no source file holds the backend's address.
 *
 * A failed call becomes an `ApiProblem` (title, detail, code, status, field errors, run id,
 * request id). Use `unwrap(await api.GET(...))` to get the data or throw the problem. TanStack
 * Query catches the throw, and `ErrorState` shows it.
 *
 * Every call has a time limit (PLAN-V15 T2-2): 20 seconds for the server to start answering, more
 * for an upload, a CSV download or a long change (`timeLimitFor`). A call that runs out becomes a
 * `timeout` problem. A failure to reach the server becomes `offline` (the browser says so) or
 * `unreachable`. A deploy's proxy page (a 502, 503 or 504 with no JSON) becomes `updating`. Only
 * these four codes are made here; every other code is the backend's own. The words are in
 * `words.ts`.
 */
import createClient from 'openapi-fetch'
import type { FieldError, paths } from './types'
import { plainFieldMessage, statusWords, WORDS, type Words } from './words'

export const API_BASE_URL = '/api/v1'

/** What a failed call says, in the shape of the backend's `ProblemDetails`. */
export interface ApiProblemFields {
  title: string
  detail?: string | null
  code?: string | null
  status: number
  errors?: FieldError[]
  run_id?: string | null
  /** Why a session ended, on a 401 `auth_required`: `idle`, `expired` or `ended`. */
  reason?: string | null
  /**
   * How long to wait before trying again: from a sign-in's 401 or 429 (PLAN-V6 B4), or the
   * `Retry-After` header of a 503 (PLAN-V15).
   */
  retry_after_seconds?: number | null
  /** The code that ties this to a line in the backend's log, like `7F3K92QD` (PLAN-V15 T1-2). */
  request_id?: string | null
  /** The person a problem names, like the deleted person on Add person's 409 (PLAN-V37). */
  person_id?: string | null
  /**
   * The booking the server kept although Outlook refused it, on a 503 `outlook_unavailable` of
   * `POST /calendar/bookings` (PLAN-V41 T1-2). Left out: the server kept nothing.
   */
  booking_id?: string | null
}

/**
 * A failed API call. `title` is short and safe to show. `detail` says what to do next. `code` is
 * a stable word to switch on (`too_many_runs`). `status` is the HTTP status, or 0 when the
 * backend could not be reached at all. `errors` lists the wrong fields of a 422. `run_id` is set
 * when the problem is about a run.
 * `reason` and `retry_after_seconds` come with the sign-in's answers (PLAN-V6 B3, B4) and a 503.
 * `request_id` is the code to send to an admin, and `at` is when it happened. `person_id` names
 * the person a problem is about, like Add person's deleted person to restore (PLAN-V37).
 * `booking_id` names the booking the server kept, when Outlook refused it: it waits in Calendar
 * (PLAN-V41).
 */
export class ApiProblem extends Error {
  readonly title: string
  readonly detail: string | null
  readonly code: string | null
  readonly status: number
  readonly errors: FieldError[]
  readonly run_id: string | null
  readonly reason: string | null
  readonly retry_after_seconds: number | null
  readonly request_id: string | null
  readonly person_id: string | null
  readonly booking_id: string | null
  readonly at: Date

  constructor(fields: ApiProblemFields) {
    super(fields.detail ? `${fields.title}. ${fields.detail}` : fields.title)
    this.name = 'ApiProblem'
    this.title = fields.title
    this.detail = fields.detail ?? null
    this.code = fields.code ?? null
    this.status = fields.status
    this.errors = fields.errors ?? []
    this.run_id = fields.run_id ?? null
    this.reason = fields.reason ?? null
    this.retry_after_seconds = fields.retry_after_seconds ?? null
    this.request_id = fields.request_id ?? null
    this.person_id = fields.person_id ?? null
    this.booking_id = fields.booking_id ?? null
    this.at = new Date()
  }
}

/** True for the 401 a route gives when no one is signed in (or the session ended). */
export function isSignInNeeded(value: unknown): value is ApiProblem {
  return value instanceof ApiProblem && value.status === 401 && value.code === 'auth_required'
}

export function isApiProblem(value: unknown): value is ApiProblem {
  return value instanceof ApiProblem
}

/** A 403 or a 404: the thing isn't there for this person. A detail page shows a full page then. */
export function isMissing(value: unknown): boolean {
  return value instanceof ApiProblem && (value.status === 403 || value.status === 404)
}

/** True for the error fetch throws when a request is cancelled (a component left the page). */
export function isAbort(value: unknown): boolean {
  // Not `instanceof DOMException`: the page and Node have different DOMException classes.
  return (
    typeof value === 'object' && value !== null && 'name' in value && value.name === 'AbortError'
  )
}

function made(words: Words, code: string, status = 0): ApiProblem {
  return new ApiProblem({ ...words, code, status })
}

/** True when the browser says it has no network. A browser that can't tell counts as online. */
function browserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/**
 * The problem for a server that can't be reached at all (status 0): `offline` when the browser
 * says so, else `unreachable`.
 */
export function networkProblem(): ApiProblem {
  return browserOffline() ? made(WORDS.offline, 'offline') : made(WORDS.unreachable, 'unreachable')
}

/** The problem for a call that ran out of time (status 0, code `timeout`). */
export function timeoutProblem(): ApiProblem {
  return made(WORDS.timeout, 'timeout')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/** A safe request id: up to 64 letters, digits and dashes (the backend's own rule). */
function asRequestId(value: unknown): string | null {
  const text = asText(value)?.trim() ?? null
  return text && /^[A-Za-z0-9-]{1,64}$/.test(text) ? text : null
}

function readFieldErrors(value: unknown): FieldError[] {
  if (!Array.isArray(value)) {
    return []
  }
  const found: FieldError[] = []
  for (const item of value) {
    if (isRecord(item)) {
      const message = asText(item.message) ?? asText(item.msg)
      if (message) {
        const field = asText(item.field) ?? (Array.isArray(item.loc) ? item.loc.join('.') : null)
        found.push({ field: field ?? '', message: plainFieldMessage(message) })
      }
    }
  }
  return found
}

/** Seconds to wait, from the body's `retry_after_seconds` or the `Retry-After` header. */
function readRetryAfter(response: Response, record: Record<string, unknown>): number | null {
  const fromBody = record.retry_after_seconds
  if (typeof fromBody === 'number' && Number.isFinite(fromBody) && fromBody >= 0) {
    return fromBody
  }
  const header = response.headers.get('retry-after')?.trim()
  if (header && /^\d+$/.test(header)) {
    return Number(header)
  }
  return null
}

/** A deploy's proxy answers 502, 503 or 504 with its own page, not the backend's JSON. */
const UPDATING_STATUSES = new Set([502, 503, 504])

/**
 * Builds the problem for a failed response. `body` is what openapi-fetch parsed: the backend's
 * `ProblemDetails`, or plain text (a proxy's error page) that is never shown to a person. The
 * status decides the words when the body has none.
 */
export function problemFromResponse(response: Response, body?: unknown): ApiProblem {
  const status = response.status
  const json = isRecord(body)
  const record = json ? body : {}
  const requestId =
    asRequestId(record.request_id) ?? asRequestId(response.headers.get('x-request-id'))
  const retryAfter = readRetryAfter(response, record)
  if (!json && UPDATING_STATUSES.has(status)) {
    return new ApiProblem({
      ...WORDS.updating,
      code: 'updating',
      status,
      request_id: requestId,
      retry_after_seconds: retryAfter,
    })
  }
  // The backend's own words win. FastAPI's `{detail: "text"}` is accepted too.
  const code = asText(record.code)
  const fallback = statusWords(status, requestId, code)
  return new ApiProblem({
    title: asText(record.title) ?? fallback?.title ?? "That didn't work",
    detail: asText(record.detail) ?? fallback?.detail ?? 'Try again.',
    code,
    status,
    errors: readFieldErrors(record.errors ?? record.detail),
    run_id: asText(record.run_id),
    reason: asText(record.reason),
    retry_after_seconds: retryAfter,
    request_id: requestId,
    person_id: asText(record.person_id),
    booking_id: asText(record.booking_id),
  })
}

/**
 * Any thrown value as an `ApiProblem`. A failed call is already one (the client below makes the
 * network, time limit and proxy problems). Anything else broke in the page's own code, which says
 * nothing about the connection, so it never reads "can't reach the server". Nothing from an
 * unknown error is shown, because it could hold text the person should not see.
 */
export function toApiProblem(error: unknown): ApiProblem {
  if (error instanceof ApiProblem) {
    return error
  }
  return made(WORDS.page, 'page_error')
}

interface ApiResult<Data> {
  data?: Data
  error?: unknown
  response: Response
}

/**
 * Returns the data of an openapi-fetch result, or throws the `ApiProblem`.
 *
 *     const run = unwrap(await api.GET('/runs/{run_id}', { params: { path: { run_id } } }))
 *
 * A 204 has no body, so `data` is `undefined` there.
 */
export function unwrap<Data>(result: ApiResult<Data>): Data {
  if (result.error !== undefined || !result.response.ok) {
    throw problemFromResponse(result.response, result.error)
  }
  return result.data as Data
}

/** Field errors by field name, for a form: `{ cities: 'Pick at least one city.' }`. */
export function fieldErrorMap(
  problem: ApiProblem,
  prefixes: readonly string[] = ['body.params.', 'body.', 'values.', 'query.'],
): Record<string, string> {
  const map: Record<string, string> = {}
  for (const { field, message } of problem.errors) {
    const prefix = prefixes.find((candidate) => field.startsWith(candidate))
    const name = prefix ? field.slice(prefix.length) : field
    if (!(name in map)) {
      map[name] = message
    }
  }
  return map
}

/*
  Time limits, in ms: how long the server has to start answering (TBC: PLAN-V15 T2-2). The body
  then arrives with no limit, so a big CSV is never cut off halfway.
*/
export const TIME_LIMITS = {
  /** Every read and most changes. */
  normal: 20_000,
  /** An upload, a CSV download, and a change that writes to HubSpot. */
  long: 120_000,
  /** A meeting's transcript, which AI reads inside the request (150 seconds at most, PLAN-V38). */
  read: 180_000,
  /** Rebuilding every HubSpot profile, which embeds them all inside the request. */
  rebuild: 600_000,
} as const

const LONG_CALLS: readonly [string, RegExp, number][] = [
  // The demo site's "Reset now" answers when every sample is filled again: under a minute.
  ['POST', /\/demo\/reset$/, TIME_LIMITS.long],
  ['POST', /\/hubspot\/import$/, TIME_LIMITS.long],
  ['POST', /\/hubspot\/profiles\/rebuild$/, TIME_LIMITS.rebuild],
  ['GET', /\/lead-finder\/leads\/export$/, TIME_LIMITS.long],
  ['POST', /\/lead-finder\/review\/send$/, TIME_LIMITS.long],
  ['POST', /\/lead-finder\/leads\/[^/]+\/hubspot\/send$/, TIME_LIMITS.long],
  // Get email and Get phone's ask wait for Core Signal and Signal Hire, each with a longer limit
  // of its own than a read (PLAN-V34 T5-3): cut off sooner, a click the server still books would
  // look failed. Save to HubSpot searches HubSpot, then makes the contact and its link (T5-4).
  // Reading a phone's lookup again is a read.
  ['POST', /\/lead-finder\/leads\/[^/]+\/contacts\/(email|phone|hubspot)$/, TIME_LIMITS.long],
  // Call notes (PLAN-V17 T3-6): the preview reads each company in HubSpot again, and a retry
  // writes to HubSpot. The batch's confirm answers at once, so it keeps the normal limit.
  ['POST', /\/companies\/call-notes\/preview$/, TIME_LIMITS.long],
  ['POST', /\/companies\/call-notes\/[^/]+\/retry$/, TIME_LIMITS.long],
  // Finance (PLAN-V35 T2-3): a claim goes up with its receipt, a receipt alone too, and the pay
  // run comes down as a CSV file. A phone on a weak connection needs longer than a read.
  ['POST', /\/finance\/claims$/, TIME_LIMITS.long],
  ['PUT', /\/finance\/claims\/[^/]+\/receipt$/, TIME_LIMITS.long],
  ['GET', /\/finance\/approver\/pay-run\.csv$/, TIME_LIMITS.long],
  // Calendar's bookings (PLAN-V35 T6-4 and T6-8): booking, moving, cancelling and finishing write
  // to Outlook and then to HubSpot; the follow-up's sort waits for AI, and its send writes to
  // HubSpot. Cut off sooner, a meeting the server still books would look failed.
  ['POST', /\/calendar\/bookings$/, TIME_LIMITS.long],
  ['POST', /\/calendar\/bookings\/[^/]+\/(move|cancel|finish)$/, TIME_LIMITS.long],
  ['POST', /\/calendar\/bookings\/[^/]+\/follow-up\/(sort|send)$/, TIME_LIMITS.long],
  // People's invites (PLAN-V37, the review of T1-4): Add person and Send again wait for the email,
  // which may take 3 tries of 20 seconds. Cut off sooner, an invite that went would look failed.
  // Delete and Restore send no email, so they keep the normal limit.
  ['POST', /\/people$/, TIME_LIMITS.long],
  ['POST', /\/people\/[^/]+\/invite$/, TIME_LIMITS.long],
  // Status updates (PLAN-V38 T3-3): the check reads each deal in HubSpot again, the save writes to
  // HubSpot, and Remind waits for its email. A change to one card stays in Contour HQ.
  ['POST', /\/strategy-meeting\/updates\/(preview|save|remind)$/, TIME_LIMITS.long],
  // Actions (PLAN-V38 T5-3): "Mark 2 done" or "Close both" may write up to 25 HubSpot tasks in a
  // row. Cut off sooner, a change the server still made would look failed.
  ['POST', /\/strategy-meeting\/actions\/bulk$/, TIME_LIMITS.long],
  // A head start's "Send the invite" (PLAN-V38 T6-5) books through Calendar, in Outlook and then
  // HubSpot, and then ticks the action's HubSpot task. Cut off sooner, a meeting the server still
  // books would look failed.
  ['POST', /\/strategy-meeting\/actions\/[^/]+\/invite$/, TIME_LIMITS.long],
  // The Strategy meeting's minutes (PLAN-V38 T4-5 and T4-6): the send writes to HubSpot and sends
  // the emails, and a transcript goes up and AI reads it inside the request. Cut off sooner, a
  // send the server still makes would look failed.
  ['POST', /\/strategy-meeting\/meetings\/[^/]+\/send$/, TIME_LIMITS.long],
  ['POST', /\/strategy-meeting\/meetings\/[^/]+\/transcript$/, TIME_LIMITS.read],
  // The meeting screen (PLAN-V38 T4-2 and T4-4): AI reads a note inside the request (45 seconds at
  // most), and End meeting waits for AI's summary of the minutes (60 seconds at most). Cut off
  // sooner, a note the server still reads or a meeting it still ends would look failed.
  ['POST', /\/strategy-meeting\/meetings\/[^/]+\/(notes|end)$/, TIME_LIMITS.long],
]

/** The time limit for one call, or `null` for none (a live stream of updates). */
export function timeLimitFor(request: Request): number | null {
  if (request.headers.get('accept')?.includes('text/event-stream')) {
    return null
  }
  const path = new URL(request.url).pathname
  const long = LONG_CALLS.find(
    ([method, pattern]) => method === request.method && pattern.test(path),
  )
  return long ? long[2] : TIME_LIMITS.normal
}

/**
 * Calls `fetchFn` with the request's own cancel signal and the time limit joined in one. A
 * cancel (the page left) stays an `AbortError`; the time limit running out is a `timeout`
 * problem; any other failure to fetch is `offline` or `unreachable`.
 */
async function fetchWithLimit(fetchFn: typeof fetch, request: Request): Promise<Response> {
  const limit = timeLimitFor(request)
  const controller = new AbortController()
  const outer = request.signal
  const forward = (): void => {
    controller.abort(outer.reason)
  }
  if (outer.aborted) {
    forward()
  } else {
    outer.addEventListener('abort', forward, { once: true })
  }
  let timedOut = false
  const timer =
    limit === null
      ? undefined
      : setTimeout(() => {
          timedOut = true
          controller.abort()
        }, limit)
  try {
    return await fetchFn(new Request(request, { signal: controller.signal }))
  } catch (error) {
    if (timedOut) {
      throw timeoutProblem()
    }
    if (isAbort(error)) {
      throw error
    }
    throw networkProblem()
  } finally {
    clearTimeout(timer)
    outer.removeEventListener('abort', forward)
  }
}

/** The methods that only read. Every other one is a write. */
const READS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

const writeListeners = new Set<() => void>()

/**
 * Hears each write the server took (an answer in the 200s to anything but a read), from any page
 * and any client. The top bar's AI work asks again after one (PLAN-V31 T2-4), so a task started
 * with a plain request, like the Assistant's research, shows at once. Gives the way to stop.
 */
export function onWriteDone(listener: () => void): () => void {
  writeListeners.add(listener)
  return () => {
    writeListeners.delete(listener)
  }
}

function tellWriteDone(request: Request, response: Response): void {
  if (!response.ok || READS.has(request.method)) {
    return
  }
  for (const listener of writeListeners) {
    try {
      listener()
    } catch {
      // A listener's own failure never fails the write that worked.
    }
  }
}

/**
 * The demo site's reset (PLAN-V39 choice 12). While it runs, every route but the health check
 * answers 503 `demo_resetting` with `Retry-After: 10`. The site then asks the server nothing more
 * for that long: a call inside the wait gets the same answer again without leaving the browser,
 * so no page, poll or retry can ask faster than the server said. After the wait one call goes
 * out, and the others wait for its answer. Live never sends the code, so nothing waits there.
 */
const RESET_CODE = 'demo_resetting'

interface ResetWait {
  /** No call goes out before this time (ms since 1970). */
  until: number
  /** The server's own answer, given again to each call that waits. */
  body: string
  /** The one call that is asking now, after the wait. */
  asking: Promise<unknown> | null
}

let resetWait: ResetWait | null = null

/** True from the reset's first answer until a call gets any other answer. */
export function demoResetSeen(): boolean {
  return resetWait !== null
}

/**
 * Forgets the wait: the reset this tab asked for has answered ("Reset now"), so it is over. Also
 * for tests, which share this file's state.
 */
export function forgetDemoReset(): void {
  resetWait = null
}

function resetAnswer(wait: ResetWait): Response {
  return new Response(wait.body, {
    status: 503,
    headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '10' },
  })
}

/** Reads an answer for the reset's code: it starts or renews the wait, or ends the one it met. */
async function noteReset(response: Response, met: ResetWait | null): Promise<void> {
  if (response.status === 503) {
    const body = await response
      .clone()
      .text()
      .catch(() => '')
    if (body.includes(`"${RESET_CODE}"`)) {
      const seconds = Number(response.headers.get('Retry-After')) || 10
      resetWait = { until: Date.now() + seconds * 1000, body, asking: null }
      return
    }
  }
  // Any other answer to a call sent during the wait: the reset is over. An answer to a call sent
  // before the reset says nothing about it.
  if (resetWait === met) resetWait = null
}

/**
 * Sends a call through the reset's wait. `past` is the connection's own check ("Try now" and its
 * 10 second look): it always goes out. The health check stays open during a reset and says
 * nothing about its end, so it is neither held nor read.
 */
async function throughReset(
  request: Request,
  past: boolean,
  ask: () => Promise<Response>,
): Promise<Response> {
  if (/\/health(\?|$)/.test(request.url)) return ask()
  while (resetWait && !past) {
    const wait = resetWait
    if (Date.now() < wait.until) return resetAnswer(wait)
    if (!wait.asking) break
    await wait.asking.catch(() => undefined)
  }
  const met = resetWait
  const asked = ask().then(async (response) => {
    await noteReset(response, met)
    return response
  })
  if (met) {
    // The others wait for this call's answer, read and noted, before they look again.
    met.asking = asked
    const done = (): void => {
      if (met.asking === asked) met.asking = null
    }
    void asked.then(done, done)
  }
  return asked
}

export interface ApiClientOptions {
  /** A fetch to use instead of the global one. For tests. */
  fetch?: typeof fetch
  /** Goes out during the demo's reset too. Only the connection's own check sets it. */
  pastReset?: boolean
}

/**
 * Makes a client. The app uses the shared `api` below. The global fetch is looked up on every
 * call, so a test can replace it with `vi.stubGlobal('fetch', ...)` at any time.
 */
export function createApiClient(options: ApiClientOptions = {}) {
  return createClient<paths>({
    baseUrl: API_BASE_URL,
    fetch: async (request) => {
      const response = await throughReset(request, options.pastReset === true, () =>
        fetchWithLimit(options.fetch ?? globalThis.fetch, request),
      )
      tellWriteDone(request, response)
      return response
    },
  })
}

export const api = createApiClient()

/** The connection's own check during the demo's reset: the one call that never waits. */
export const apiPastReset = createApiClient({ pastReset: true })

/** A new key for the `Idempotency-Key` header of `POST /runs`, so a double click starts one run. */
export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

/**
 * Sends a HubSpot export (.xlsx) to `POST /hubspot/import`.
 *
 * The upload is `multipart/form-data`. openapi-typescript types the file field as a string, so
 * the typed body carries the file's name and the custom `bodySerializer` builds the real
 * `FormData` from the `File`. The browser then sets the content type and the boundary itself.
 */
export function uploadHubspotExport(file: File, client: typeof api = api) {
  return client.POST('/hubspot/import', {
    body: { file: file.name },
    bodySerializer: () => hubspotUploadForm(file),
  })
}

/** The form a HubSpot export goes in. Exported so a test can read it back. */
export function hubspotUploadForm(file: File): FormData {
  const form = new FormData()
  form.append('file', file, file.name)
  return form
}
