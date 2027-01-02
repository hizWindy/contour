import { describe, expect, it, vi } from 'vitest'
import {
  api,
  ApiProblem,
  API_BASE_URL,
  fieldErrorMap,
  hubspotUploadForm,
  isApiProblem,
  newIdempotencyKey,
  onWriteDone,
  problemFromResponse,
  TIME_LIMITS,
  timeLimitFor,
  toApiProblem,
  unwrap,
  uploadHubspotExport,
} from './client'

const PAGE = window.location.href

function pathOf(request: Request): string {
  const url = new URL(request.url)
  return `${url.pathname}${url.search}`
}

/** Replaces the global fetch with a mock that answers with `respond`, and returns the mock. */
function mockFetch(respond: (request: Request) => Response | Promise<Response>) {
  const mock = vi.fn((request: Request) => Promise.resolve(respond(request)))
  vi.stubGlobal('fetch', mock)
  return mock
}

function problemJson(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  })
}

async function failure(call: Promise<unknown>): Promise<ApiProblem> {
  try {
    await call
  } catch (error) {
    if (error instanceof ApiProblem) {
      return error
    }
    throw error
  }
  throw new Error('The call should have failed')
}

describe('the client', () => {
  it('calls the relative base /api/v1, never an absolute backend address', async () => {
    const fetchMock = mockFetch(() => Response.json({ status: 'ok' }))

    await api.GET('/health')

    expect(API_BASE_URL).toBe('/api/v1')
    const request = fetchMock.mock.calls[0]?.[0]
    expect(request && new URL(request.url).origin).toBe(new URL(PAGE).origin)
    expect(request && pathOf(request)).toBe('/api/v1/health')
  })

  it('sends a repeated key for each value of a list filter', async () => {
    const fetchMock = mockFetch(() => Response.json({ total: 0, items: [] }))

    await api.GET('/lead-finder/leads', {
      params: { query: { result: ['pass', 'watch'], city: ['Melbourne'], min_score: 70 } },
    })

    const request = fetchMock.mock.calls[0]?.[0]
    expect(request && pathOf(request)).toBe(
      '/api/v1/lead-finder/leads?result=pass&result=watch&city=Melbourne&min_score=70',
    )
  })

  it('looks the global fetch up on every call, so a test can replace it at any time', async () => {
    const first = mockFetch(() => Response.json({ status: 'ok' }))
    await api.GET('/health')
    const second = mockFetch(() => Response.json({ status: 'ok' }))
    await api.GET('/health')

    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('tells its listeners about each write the server took, and not about reads or refusals', async () => {
    const heard = vi.fn()
    const stop = onWriteDone(heard)
    try {
      mockFetch(() => Response.json({ status: 'ok' }))
      await api.GET('/health')
      expect(heard).not.toHaveBeenCalled()

      mockFetch(() => new Response(null, { status: 204 }))
      await api.POST('/auth/logout')
      expect(heard).toHaveBeenCalledTimes(1)

      mockFetch(() => problemJson(409, { title: 'Conflict', status: 409 }))
      await api.POST('/auth/logout')
      expect(heard).toHaveBeenCalledTimes(1)
    } finally {
      stop()
    }

    mockFetch(() => new Response(null, { status: 204 }))
    await api.POST('/auth/logout')
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('never fails a write that worked because a listener failed', async () => {
    const stop = onWriteDone(() => {
      throw new Error('a broken listener')
    })
    try {
      mockFetch(() => new Response(null, { status: 204 }))
      const { response } = await api.POST('/auth/logout')
      expect(response.status).toBe(204)
    } finally {
      stop()
    }
  })

  it('makes an idempotency key that is a UUID', () => {
    expect(newIdempotencyKey()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    )
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey())
  })
})

describe('unwrap and ApiProblem', () => {
  it('returns the data of a good answer', async () => {
    mockFetch(() => Response.json({ status: 'ok', database: true }))

    const data = unwrap(await api.GET('/health'))

    expect(data).toEqual({ status: 'ok', database: true })
  })

  it('returns undefined for a 204, which has no body', async () => {
    mockFetch(() => new Response(null, { status: 204 }))

    const data = unwrap(
      await api.GET('/runs/{run_id}/events', { params: { path: { run_id: 'r1' } } }),
    )

    expect(data).toBeUndefined()
  })

  it('throws a typed problem with every field of a 409', async () => {
    mockFetch(() =>
      problemJson(409, {
        type: 'about:blank',
        title: 'Runs are busy',
        status: 409,
        detail: 'Too many runs are going at once (20). Try again in a few minutes.',
        code: 'too_many_runs',
        most: 20,
      }),
    )

    const problem = await failure(
      api.POST('/runs', { body: { app: 'lead_finder', mode: 'discovery' } }).then(unwrap),
    )

    expect(isApiProblem(problem)).toBe(true)
    expect(problem).toBeInstanceOf(Error)
    expect(problem.title).toBe('Runs are busy')
    expect(problem.detail).toBe('Too many runs are going at once (20). Try again in a few minutes.')
    expect(problem.code).toBe('too_many_runs')
    expect(problem.status).toBe(409)
    expect(problem.run_id).toBeNull()
    expect(problem.errors).toEqual([])
    expect(problem.message).toContain('Runs are busy')
  })

  it('names the booking the server kept when Outlook refused it, and none when it kept nothing (PLAN-V41 T1-2)', async () => {
    const refusal = {
      title: "Outlook didn't take it",
      detail: 'Try again in a minute.',
      status: 503,
      code: 'outlook_unavailable',
    }
    const id = '5f0c7d2e-1111-4a5b-9c1d-2f6e8a9b0c1d'
    mockFetch(() => problemJson(503, { ...refusal, booking_id: id }))
    const kept = await failure(api.GET('/health').then(unwrap))
    expect(kept.code).toBe('outlook_unavailable')
    expect(kept.booking_id).toBe(id)

    mockFetch(() => problemJson(503, refusal))
    expect((await failure(api.GET('/health').then(unwrap))).booking_id).toBeNull()
    // Anything but a text is no id.
    mockFetch(() => problemJson(503, { ...refusal, booking_id: 7 }))
    expect((await failure(api.GET('/health').then(unwrap))).booking_id).toBeNull()
  })

  it('keeps the field errors of a 422', async () => {
    mockFetch(() =>
      problemJson(422, {
        title: "A value isn't valid",
        status: 422,
        errors: [
          { field: 'body.params.cities', message: 'Pick at least one city.' },
          { field: 'body.params.since_days', message: 'Use 7 or 30.' },
        ],
      }),
    )

    const problem = await failure(
      api.POST('/runs/estimate', { body: { app: 'lead_finder', mode: 'discovery' } }).then(unwrap),
    )

    expect(problem.status).toBe(422)
    expect(problem.errors).toHaveLength(2)
    expect(fieldErrorMap(problem)).toEqual({
      cities: 'Pick at least one city.',
      since_days: 'Use 7 or 30.',
    })
  })

  it('reads FastAPI default validation errors as field errors too', () => {
    const problem = problemFromResponse(new Response(null, { status: 422 }), {
      detail: [{ loc: ['query', 'limit'], msg: 'Input should be at most 200' }],
    })

    expect(problem.errors).toEqual([
      { field: 'query.limit', message: 'Input should be at most 200' },
    ])
    expect(fieldErrorMap(problem)).toEqual({ limit: 'Input should be at most 200' })
  })

  it('reads a proxy page (a 502 with no JSON) as "updating", and shows no raw text', async () => {
    mockFetch(
      () =>
        new Response(
          '<html><body><h1>502 Bad Gateway</h1><script>alert(1)</script></body></html>',
          {
            status: 502,
          },
        ),
    )

    const problem = await failure(api.GET('/health').then(unwrap))

    expect(problem.status).toBe(502)
    expect(problem.code).toBe('updating')
    expect(problem.title).toBe('Contour is updating')
    expect(problem.detail).toBe("It'll be back in about a minute. This page will reload by itself.")
    expect(problem.message).not.toContain('<html>')
    expect(problem.message).not.toContain('alert')
  })

  it('has a title and a next step for every status it names', () => {
    for (const status of [400, 403, 404, 409, 413, 422, 429, 500, 501, 502, 503, 504]) {
      const problem = problemFromResponse(new Response(null, { status }), undefined)
      expect(problem.title, `${status} title`).not.toBe('The request failed')
      expect(problem.detail, `${status} detail`).toBeTruthy()
    }
  })

  it('falls back to a generic title for a status it does not know', () => {
    const problem = problemFromResponse(new Response(null, { status: 418 }), undefined)

    expect(problem.title).toBe("That didn't work")
    expect(problem.detail).toBe('Try again.')
  })

  it('turns a network failure into the "can\'t reach its server" problem', async () => {
    mockFetch(() => {
      throw new TypeError('Failed to fetch')
    })

    const problem = await failure(api.GET('/health').then(unwrap))

    expect(problem.status).toBe(0)
    expect(problem.code).toBe('unreachable')
    expect(problem.title).toBe("Contour can't reach its server")
    expect(problem.detail).toBe("We'll try again in 10 seconds.")
  })

  it('lets a cancelled request through as it is, so the caller can ignore it', async () => {
    const abort = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })
    mockFetch(() => {
      throw abort
    })

    await expect(api.GET('/health')).rejects.toBe(abort)
  })

  it('never shows the text of an unknown error', () => {
    const problem = toApiProblem(new Error('password=hunter2 at C:\\secret\\file.py'))

    expect(problem.message).not.toContain('hunter2')
    expect(problem.title).toBe("This page couldn't be shown")
    expect(problem.code).toBe('page_error')
  })

  it('never reads a bug in page code as "can\'t reach the server" (PLAN-V15 T2-2)', () => {
    const problem = toApiProblem(new TypeError("Cannot read properties of undefined (reading 'x')"))

    expect(problem.code).toBe('page_error')
    expect(problem.title).not.toContain('reach')
  })

  it('passes an ApiProblem through unchanged', () => {
    const original = new ApiProblem({ title: 'T', status: 400 })

    expect(toApiProblem(original)).toBe(original)
  })

  it('maps field errors for settings and queries too, and keeps the first message of a field', () => {
    const problem = new ApiProblem({
      title: 'x',
      status: 422,
      errors: [
        { field: 'values.run_cap_usd', message: 'Too high' },
        { field: 'values.run_cap_usd', message: 'Second' },
        { field: 'query.limit', message: 'Too big' },
        { field: 'plain', message: 'No prefix' },
      ],
    })

    expect(fieldErrorMap(problem)).toEqual({
      run_cap_usd: 'Too high',
      limit: 'Too big',
      plain: 'No prefix',
    })
  })
})

/** A fetch that never answers: it only ends when its request is cancelled. */
function hangingFetch() {
  return mockFetch(
    (request) =>
      new Promise<Response>((_, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }))
        })
      }),
  )
}

describe('the request layer (PLAN-V15 T2-2)', () => {
  it('gives up after 20 seconds with no answer, as a "timeout" problem', async () => {
    vi.useFakeTimers()
    const fetchMock = hangingFetch()

    const call = failure(api.GET('/health').then(unwrap))
    await vi.advanceTimersByTimeAsync(TIME_LIMITS.normal - 1)
    expect(fetchMock.mock.calls[0]?.[0].signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const problem = await call

    expect(problem.code).toBe('timeout')
    expect(problem.status).toBe(0)
    expect(problem.title).toBe('Contour took too long to answer')
    expect(problem.detail).toBe('Nothing was lost. Try again.')
  })

  it("keeps the page's own cancel a cancel, not a timeout", async () => {
    hangingFetch()
    const controller = new AbortController()

    const call = api.GET('/health', { signal: controller.signal })
    controller.abort()

    await expect(call).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('has a longer limit for an upload, a CSV download and a HubSpot write, and none for a stream', () => {
    const at = (path: string, init?: RequestInit) =>
      timeLimitFor(new Request(`http://localhost:3000/api/v1${path}`, init))

    expect(at('/lead-finder/leads')).toBe(TIME_LIMITS.normal)
    expect(at('/hubspot/import', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(at('/lead-finder/leads/export')).toBe(TIME_LIMITS.long)
    expect(at('/lead-finder/review/send', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(at('/lead-finder/leads/abc/hubspot/send', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(at('/hubspot/profiles/rebuild', { method: 'POST' })).toBe(TIME_LIMITS.rebuild)
    expect(at('/runs/r1/events', { headers: { accept: 'text/event-stream' } })).toBeNull()
    // Get email, Get phone and Save to HubSpot (PLAN-V34 T5-3 and T5-4); a lookup's read is a read
    for (const kind of ['email', 'phone', 'hubspot']) {
      expect(at(`/lead-finder/leads/abc/contacts/${kind}`, { method: 'POST' })).toBe(
        TIME_LIMITS.long,
      )
    }
    expect(at('/lead-finder/contacts/phone/r1')).toBe(TIME_LIMITS.normal)
    expect(at('/lead-finder/contacts')).toBe(TIME_LIMITS.normal)
    // Calendar's bookings write to Outlook and HubSpot (PLAN-V35 T6-4 and T6-8). The draft, the
    // reads and "Don't ask again" keep the normal limit.
    expect(at('/calendar/bookings', { method: 'POST' })).toBe(TIME_LIMITS.long)
    for (const write of ['move', 'cancel', 'finish', 'follow-up/sort', 'follow-up/send']) {
      expect(at(`/calendar/bookings/b1/${write}`, { method: 'POST' })).toBe(TIME_LIMITS.long)
    }
    expect(at('/calendar/bookings/draft', { method: 'POST' })).toBe(TIME_LIMITS.normal)
    expect(at('/calendar/bookings/b1/follow-up/skip', { method: 'POST' })).toBe(TIME_LIMITS.normal)
    expect(at('/calendar/bookings')).toBe(TIME_LIMITS.normal)
    expect(at('/calendar/bookings/b1/brief')).toBe(TIME_LIMITS.normal)
    // People's invites wait for the email (PLAN-V37, the review of T1-4); the rest is normal.
    expect(at('/people', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(at('/people/p1/invite', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(at('/people')).toBe(TIME_LIMITS.normal)
    expect(at('/people/p1/invite')).toBe(TIME_LIMITS.normal)
    expect(at('/people/p1', { method: 'DELETE' })).toBe(TIME_LIMITS.normal)
    expect(at('/people/p1/restore', { method: 'POST' })).toBe(TIME_LIMITS.normal)
    expect(at('/people/p1/password', { method: 'POST' })).toBe(TIME_LIMITS.normal)
    // Status updates' check, save and Remind wait for HubSpot or the email (PLAN-V38 T3-3).
    for (const write of ['preview', 'save', 'remind']) {
      expect(at(`/strategy-meeting/updates/${write}`, { method: 'POST' })).toBe(TIME_LIMITS.long)
    }
    expect(at('/strategy-meeting/updates')).toBe(TIME_LIMITS.normal)
    expect(at('/strategy-meeting/updates/p1', { method: 'PATCH' })).toBe(TIME_LIMITS.normal)
    // Actions' "Mark 2 done" and "Close both" may write 25 HubSpot tasks (PLAN-V38 T5-3); one
    // tick writes one, so it keeps the normal limit.
    expect(at('/strategy-meeting/actions/bulk', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(at('/strategy-meeting/actions/a1/done', { method: 'POST' })).toBe(TIME_LIMITS.normal)
    // A head start's Send the invite books through Calendar, then ticks (PLAN-V38 T6-5).
    expect(at('/strategy-meeting/actions/a1/invite', { method: 'POST' })).toBe(TIME_LIMITS.long)
    // The minutes' send and a transcript's read (PLAN-V38 T4-5 and T4-6); the rest is normal.
    expect(at('/strategy-meeting/meetings/m1/send', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(at('/strategy-meeting/meetings/m1/transcript', { method: 'POST' })).toBe(
      TIME_LIMITS.read,
    )
    expect(TIME_LIMITS.read).toBeGreaterThan(150_000)
    expect(at('/strategy-meeting/meetings/m1/minutes')).toBe(TIME_LIMITS.normal)
    expect(at('/strategy-meeting/meetings/m1/summary', { method: 'PUT' })).toBe(TIME_LIMITS.normal)
    // A note that AI reads (45 seconds at most) and End meeting, which waits for AI's summary (60
    // seconds at most). Taking a note's part, or moving on, keeps the normal limit.
    expect(at('/strategy-meeting/meetings/m1/notes', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(at('/strategy-meeting/meetings/m1/end', { method: 'POST' })).toBe(TIME_LIMITS.long)
    expect(TIME_LIMITS.long).toBeGreaterThan(60_000)
    for (const part of ['add', 'not-now', 'undo']) {
      expect(at(`/strategy-meeting/meetings/m1/notes/n1/${part}`, { method: 'POST' })).toBe(
        TIME_LIMITS.normal,
      )
    }
    expect(at('/strategy-meeting/meetings/m1/step', { method: 'PUT' })).toBe(TIME_LIMITS.normal)
  })

  it('says "offline" when the browser has no network', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    mockFetch(() => {
      throw new TypeError('Failed to fetch')
    })

    const problem = await failure(api.GET('/health').then(unwrap))

    expect(problem.code).toBe('offline')
    expect(problem.title).toBe("You're offline")
    expect(problem.detail).toBe('Contour will carry on when your connection is back.')
  })

  it('reads a 503 or 504 with no JSON as "updating" too', async () => {
    for (const status of [503, 504]) {
      mockFetch(() => new Response('upstream connect error', { status }))
      const problem = await failure(api.GET('/health').then(unwrap))
      expect(problem.code, `${status}`).toBe('updating')
    }
  })

  it('keeps the backend\'s own 503 "busy", with its wait from Retry-After', async () => {
    mockFetch(
      () =>
        new Response(
          JSON.stringify({
            title: 'Contour is busy',
            detail: 'Try again in a few seconds.',
            status: 503,
            code: 'busy',
          }),
          {
            status: 503,
            headers: { 'content-type': 'application/problem+json', 'retry-after': '5' },
          },
        ),
    )

    const problem = await failure(api.GET('/health').then(unwrap))

    expect(problem.code).toBe('busy')
    expect(problem.retry_after_seconds).toBe(5)
  })

  it('reads the request id from the error body, or else from the X-Request-ID header', async () => {
    mockFetch(() => problemJson(500, { title: 'x', status: 500, request_id: '7F3K92QD' }))
    expect((await failure(api.GET('/health').then(unwrap))).request_id).toBe('7F3K92QD')

    mockFetch(() => new Response(null, { status: 500, headers: { 'x-request-id': 'AB12CD34' } }))
    const problem = await failure(api.GET('/health').then(unwrap))
    expect(problem.request_id).toBe('AB12CD34')
    expect(problem.title).toBe('Something went wrong on our side')
    expect(problem.detail).toBe(
      'Try again. If it happens again, send this code to an admin: AB12CD34.',
    )
  })

  it('drops a request id that is not letters, digits and dashes', () => {
    const problem = problemFromResponse(
      new Response(null, { status: 500, headers: { 'x-request-id': '<b>id</b>' } }),
      undefined,
    )

    expect(problem.request_id).toBeNull()
    expect(problem.detail).toBe('Try again. If it happens again, tell an admin.')
  })

  it("turns Pydantic's field messages into plain words", () => {
    const problem = problemFromResponse(new Response(null, { status: 422 }), {
      detail: [
        { loc: ['body', 'name'], msg: 'Field required' },
        { loc: ['body', 'limit'], msg: 'Input should be greater than or equal to 1' },
        { loc: ['body', 'result'], msg: "Input should be 'pass', 'watch' or 'drop'" },
        { loc: ['body', 'note'], msg: 'Value error, Pick a city first.' },
      ],
    })

    expect(fieldErrorMap(problem)).toEqual({
      name: 'Fill this in.',
      limit: 'Use 1 or more.',
      result: 'Pick one of: pass, watch or drop.',
      note: 'Pick a city first.',
    })
  })
})

describe('the HubSpot upload', () => {
  const file = new File(['a,b\n1,2'], 'COMPANIES.xlsx', { type: 'application/octet-stream' })

  it('puts the file in a FormData that keeps its name and bytes', async () => {
    const form = hubspotUploadForm(file)
    const sent = form.get('file')

    expect(sent).toBeInstanceOf(File)
    expect((sent as File).name).toBe('COMPANIES.xlsx')
    expect(await (sent as File).text()).toBe('a,b\n1,2')
  })

  it('posts multipart to /hubspot/import and lets the browser set the boundary', async () => {
    const fetchMock = mockFetch(() =>
      Response.json({
        companies: 3,
        deals: 1,
        offices: 4,
        skipped_rows: 0,
        skipped_sheets: [],
        profiles_rebuilt: 3,
      }),
    )

    const result = unwrap(await uploadHubspotExport(file))

    const request = fetchMock.mock.calls[0]?.[0]
    expect(request?.method).toBe('POST')
    expect(request && pathOf(request)).toBe('/api/v1/hubspot/import')
    expect(request?.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/)
    expect(result.companies).toBe(3)
  })
})
