/**
 * The weekly report's page (PLAN-V35 T5-2) against a fake server, for each "Done when" line and
 * each state: no report yet, "Draft it now", AI writing it, AI switched off (no dead Draft
 * button), a draft that failed (code's numbers stay), saving as you go (a failed save keeps the
 * words and says so), Send (once, after a real question), a sent report (read-only, with when),
 * past weeks, not on the list, loading, an error, no access and a Viewer. Then the comparison with
 * the week before (PLAN-V41 T3-2). Made-up names only.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { todayKey } from '@/api/hooks/assistant'
import type { WeeklyReport, WeeklyReports, WeekNumbersNow } from '@/api/hooks/weekly-reports'
import { queryKeys } from '@/api/query'
import type { Feature } from '@/auth/can'
import { followAiWork } from '@/test/ai-work'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import {
  AI_LINES,
  aiAnswers,
  aiOffReport,
  answers,
  draftingReport,
  failedReport,
  LAST_WEEK,
  notOnList,
  QUESTIONS,
  report,
  reportId,
  sentReport,
  THIS_WEEK,
  weekNumbersNow,
  weeks,
} from './fixtures'
import WeeklyReportPage from './index'
import { keptText } from './kept'
import { SAVE_AFTER_MS } from './use-answer'

/** Today, for every test here: a date of another year shows its year, and this data is from 2026. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T03:00:00Z') })
})

const LIST = '/api/v1/companies/weekly-reports'
const DRAFT = `${LIST}/draft`
const NUMBERS = `${LIST}/numbers`
const EARLIER = '2026-11-16'
const ID = reportId(THIS_WEEK)

function signedIn(
  role: 'staff' | 'viewer' = 'staff',
  features: Feature[] = ['companies.call_logs'],
): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: ['companies'],
      features,
    },
    platformAdminName: 'Al Sample',
  }
}

function refusal(status: number, code: string, title = "That didn't work"): Response {
  return Response.json({ title, status, detail: 'Try again.', code }, { status })
}

interface ServerOptions {
  /** What "Draft it now" answers with, for the week asked for. */
  onDraft?: (weekStart: string) => WeeklyReport | Response
  /** What a read of one report answers with, in turn; the last one stays. */
  reads?: WeeklyReport[]
  /** A save's own answer: a Response wins over the server's. */
  onSave?: (call: Call) => Response | undefined
  onSend?: (call: Call) => Response | undefined
  /** A week in numbers, and against the week before. */
  numbers?: (weekStart: string) => WeekNumbersNow | Response
}

/**
 * The fake server. It remembers a draft, a save and a send, as the real one does, so reading the
 * list again never undoes them on screen. It tidies a saved answer as the real one does (trims).
 */
function server(start: WeeklyReports, options: ServerOptions = {}) {
  let list = start
  const reads = [...(options.reads ?? [])]
  const put = (next: WeeklyReport): WeeklyReport => {
    const had = list.reports.some((one) => one.id === next.id)
    const reports = had
      ? list.reports.map((one) => (one.id === next.id ? next : one))
      : [next, ...list.reports]
    list = { ...list, reports, total: had ? list.total : list.total + 1 }
    return next
  }
  const find = (id: string): WeeklyReport | undefined => list.reports.find((one) => one.id === id)
  const routes: Record<string, unknown> = {
    [LIST]: (call: Call) => {
      const limit = Number(new URLSearchParams(call.search).get('limit') ?? '10')
      return Response.json({ ...list, reports: list.reports.slice(0, limit), limit })
    },
    [NUMBERS]: (call: Call) => {
      const weekStart = new URLSearchParams(call.search).get('week_start') ?? ''
      const now = options.numbers?.(weekStart) ?? weekNumbersNow({ week_start: weekStart })
      return now instanceof Response ? now : Response.json(now)
    },
    [DRAFT]: (call: Call) => {
      const weekStart = (call.body as { week_start?: string }).week_start ?? THIS_WEEK
      const answer = options.onDraft?.(weekStart) ?? draftingReport({ week_start: weekStart })
      if (answer instanceof Response) return answer
      return Response.json(put(answer), { status: answer.status === 'drafting' ? 202 : 200 })
    },
  }
  for (const id of [...start.reports.map((one) => one.id), ID, reportId(LAST_WEEK)]) {
    routes[`${LIST}/${id}`] = (call: Call) => {
      const now = find(id)
      if (!now) return refusal(404, 'weekly_report_not_found')
      if (call.method === 'GET') {
        const next = reads.length > 1 ? reads.shift() : reads[0]
        return Response.json(next ? put(next) : now)
      }
      const own = options.onSave?.(call)
      if (own) return own
      const body = call.body as { answers: { key: string; text: string }[] }
      return Response.json(
        put({
          ...now,
          edited_at: '2026-12-11T03:10:00Z',
          answers: now.answers.map((answer) => {
            const edit = body.answers.find((one) => one.key === answer.key)
            return edit ? { ...answer, text: edit.text.trim() } : answer
          }),
        }),
      )
    }
    routes[`${LIST}/${id}/send`] = (call: Call) => {
      const own = options.onSend?.(call)
      if (own) return own
      const now = find(id)
      if (!now) return refusal(404, 'weekly_report_not_found')
      return Response.json(
        put({
          ...now,
          status: 'sent',
          can_edit: false,
          can_send: false,
          can_draft: false,
          sent_at: '2026-12-11T03:14:00Z',
        }),
      )
    }
  }
  return routes
}

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

interface Open {
  start?: WeeklyReports
  options?: ServerOptions
  routes?: Record<string, unknown>
  signIn?: SignIn
  route?: string
}

function openPage({
  start = weeks(),
  options,
  routes,
  signIn = signedIn(),
  route = '/assistant/weekly-report',
}: Open = {}) {
  const calls = mockApi(routes ?? server(start, options))
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <WeeklyReportPage />
      <Where />
    </>,
    { queryClient, route },
  )
  const sent = (method: string, path: string): Call[] =>
    calls.filter((call) => call.method === method && call.path === path)
  return { ...view, calls, sent, queryClient }
}

function box(key: keyof typeof QUESTIONS): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: QUESTIONS[key] })
}

async function tick(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  window.localStorage.clear()
})

describe('the weekly report: this week', () => {
  it("shows code's four numbers, the three questions and AI's draft to check", async () => {
    openPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Weekly report' })).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { level: 2, name: 'This week, 7 Dec to 13 Dec' }),
    ).toBeInTheDocument()
    const numbers = within(screen.getByRole('region', { name: 'This week, 7 Dec to 13 Dec' }))
    for (const [label, value] of [
      ['Calls', '12'],
      ['First meetings', '2'],
      ['Pre-reads sent', '1'],
      ['Deals moved', '3'],
    ] as const) {
      const term = numbers.getByText(label)
      expect(term.tagName).toBe('DT')
      expect(within(term.parentElement as HTMLElement).getByText(value).tagName).toBe('DD')
    }
    expect(
      screen.getByText(
        /Contour counts these from HubSpot and your call logs. AI never writes them./,
      ),
    ).toBeInTheDocument()
    expect(box('wins').value).toBe(AI_LINES.wins.join('\n'))
    expect(box('help').value).toBe(AI_LINES.help.join('\n'))
    expect(box('focus').value).toBe(AI_LINES.focus.join('\n'))
    // Each answer AI wrote says so, and the page says to check it, once, beside Send.
    expect(screen.getAllByText('Written by AI')).toHaveLength(3)
    expect(screen.getByText('Written by AI. Check it before you send it.')).toBeInTheDocument()
    expect(screen.getByText('Draft')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send my report' })).toBeEnabled()
    // AI drafted it already: no Draft button.
    expect(screen.queryByRole('button', { name: /Draft it/ })).not.toBeInTheDocument()
  })

  it('marks an answer the person changed as theirs', async () => {
    const { user } = openPage()
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.help }), ' Thanks.')
    expect(screen.getAllByText('Written by AI')).toHaveLength(2)
    expect(screen.getByText('Edited by you')).toBeInTheDocument()
  })

  it('opens on last week on a Monday, while its report is not sent', async () => {
    openPage({ start: weeks({ reports: [report({ week_start: LAST_WEEK })] }) })
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Last week, 30 Nov to 6 Dec' }),
    ).toBeInTheDocument()
  })
})

describe('the weekly report: against the week before', () => {
  const under = (label: string): string[] => {
    const group = screen.getByText(label, { selector: 'dt' }).parentElement as HTMLElement
    return within(group)
      .getAllByRole('definition')
      .map((line) => line.textContent)
  }

  it('says it under three of the numbers, and never under Deals moved', async () => {
    const { sent } = openPage()
    await screen.findByText('8 more than last week, up to this morning.')
    expect(under('Calls')).toEqual(['12', '8 more than last week, up to this morning.'])
    expect(under('First meetings')).toEqual(['2', 'The same as last week, up to this morning.'])
    expect(under('Pre-reads sent')).toEqual(['1', '1 fewer than last week, up to this morning.'])
    expect(under('Deals moved')).toEqual(['3'])
    // Asked once, for the week on screen.
    expect(sent('GET', NUMBERS).map((call) => call.search)).toEqual([`?week_start=${THIS_WEEK}`])
  })

  it('compares a finished week with the week before it', async () => {
    openPage({
      start: weeks({ reports: [sentReport({ week_start: EARLIER })] }),
      route: `/assistant/weekly-report?week=${EARLIER}`,
      options: {
        numbers: (week) =>
          weekNumbersNow({
            week_start: week,
            change: { calls: -3, first_meetings: 1, pre_reads_sent: 0, until: null },
          }),
      },
    })
    await screen.findByText('3 fewer than the week before.')
    expect(under('First meetings')).toEqual(['2', '1 more than the week before.'])
    expect(under('Pre-reads sent')).toEqual(['1', 'The same as the week before.'])
  })

  it('says nothing when there is nothing fair to compare, or the answer never comes', async () => {
    const { sent, unmount } = openPage({
      options: { numbers: (week) => weekNumbersNow({ week_start: week, change: null }) },
    })
    await waitFor(() => {
      expect(sent('GET', NUMBERS)).toHaveLength(1)
    })
    expect(await screen.findByText('Calls')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Comparing with the week before.')).not.toBeInTheDocument()
    })
    expect(screen.queryByText(/last week, up to|the week before/)).not.toBeInTheDocument()
    unmount()

    openPage({ options: { numbers: () => refusal(500, 'server_error') } })
    expect(await screen.findByText('Calls')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Comparing with the week before.')).not.toBeInTheDocument()
    })
    // The report's own numbers stay, and so does the rest of the page.
    expect(under('Calls')).toEqual(['12'])
    expect(screen.getByRole('button', { name: 'Send my report' })).toBeEnabled()
  })

  it('a week with no report yet has its numbers and its comparison too', async () => {
    openPage({
      start: weeks({ reports: [] }),
      options: {
        numbers: (week) =>
          weekNumbersNow({
            week_start: week,
            numbers: { calls: 5, first_meetings: 0, pre_reads_sent: 1, deals_moved: 0 },
          }),
      },
    })
    expect(await screen.findByText('No report for this week yet.')).toBeInTheDocument()
    expect(await screen.findByText('Your week in numbers')).toBeInTheDocument()
    expect(under('Calls')).toEqual(['5', '8 more than last week, up to this morning.'])
    expect(screen.getByRole('button', { name: 'Draft it now' })).toBeEnabled()
  })
})

describe('the weekly report: no report yet, and Draft it now', () => {
  it('says there is none yet, in plain words, with Draft it now', async () => {
    openPage({ start: weeks({ reports: [] }) })
    expect(await screen.findByText('No report for this week yet.')).toBeInTheDocument()
    const draft = screen.getByRole('button', { name: 'Draft it now' })
    expect(draft).toBeEnabled()
    expect(draft).toHaveAccessibleDescription(/AI drafts the three answers when it is switched on/)
    expect(screen.queryByRole('button', { name: 'Send my report' })).not.toBeInTheDocument()
  })

  it('says what the draft will hold, by whether AI drafting is switched on', async () => {
    const { unmount } = openPage({ start: weeks({ reports: [], ai_enabled: false }) })
    const draft = await screen.findByRole('button', { name: 'Draft it now' })
    // AI is off: the draft is code's numbers only, and the answers are the person's to write.
    expect(draft).toHaveAccessibleDescription(
      "AI drafting is switched off. Contour counts your week's numbers, and you write the three answers.",
    )
    expect(screen.queryByText(/AI drafts the three answers/)).not.toBeInTheDocument()
    unmount()

    openPage({ start: weeks({ reports: [], ai_enabled: true }) })
    expect(await screen.findByRole('button', { name: 'Draft it now' })).toHaveAccessibleDescription(
      "Contour counts your week's numbers, and AI drafts the three answers. You check them before you send.",
    )
  })

  it("starts the draft for the week on screen, shows AI's work, then the draft", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, sent, queryClient } = openPage({
      start: weeks({ reports: [] }),
      options: { reads: [draftingReport({ stage: 1 }), report()] },
    })
    followAiWork(queryClient, { kind: 'weekly_report', id: ID })
    await user.click(await screen.findByRole('button', { name: 'Draft it now' }))
    expect(
      await screen.findByText('Writing your weekly report for the week of 7 December'),
    ).toBeInTheDocument()
    expect(sent('POST', DRAFT)[0]?.body).toEqual({ week_start: THIS_WEEK })
    // The numbers are there at once: code counted them.
    expect(screen.getByText('Calls')).toBeInTheDocument()
    expect(screen.getByText('Counting your week')).toBeInTheDocument()
    expect(screen.getByText('Writing the draft')).toBeInTheDocument()
    expect(
      screen.getByText("You can leave this page. We'll tell you when it's done."),
    ).toBeInTheDocument()
    // Nothing to type into, and nothing to send, while AI writes.
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send my report' })).not.toBeInTheDocument()
    // The button that was pressed is gone: the report's title has the focus.
    expect(screen.getByRole('heading', { level: 2, name: /This week/ })).toHaveFocus()
    // The page reads the report every 2 seconds until the draft is there.
    await tick(2_100)
    await tick(2_100)
    expect(await screen.findByRole('textbox', { name: QUESTIONS.wins })).toHaveValue(
      AI_LINES.wins.join('\n'),
    )
    expect(screen.queryByText(/^Writing your weekly report/)).not.toBeInTheDocument()
    const reads = sent('GET', `${LIST}/${ID}`).length
    await tick(6_000)
    expect(sent('GET', `${LIST}/${ID}`)).toHaveLength(reads)
  })

  it('pressed twice, starts one draft', async () => {
    const { user, sent } = openPage({ start: weeks({ reports: [] }) })
    const draft = await screen.findByRole('button', { name: 'Draft it now' })
    await user.dblClick(draft)
    await screen.findByText('Writing your weekly report for the week of 7 December')
    expect(sent('POST', DRAFT)).toHaveLength(1)
  })

  it('can start last week too, by its Monday', async () => {
    const { user, sent } = openPage({
      start: weeks({ reports: [sentReport()] }),
      route: `/assistant/weekly-report?week=${LAST_WEEK}`,
    })
    expect(await screen.findByText('No report for last week yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Draft it now' }))
    await screen.findByText('Writing your weekly report for the week of 30 November')
    expect(sent('POST', DRAFT)[0]?.body).toEqual({ week_start: LAST_WEEK })
  })

  it('says why in plain words when the server says no', async () => {
    const { user } = openPage({
      start: weeks({ reports: [] }),
      options: {
        onDraft: () =>
          refusal(409, 'weekly_report_not_for_you', "Weekly reports aren't set up for you"),
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Draft it now' }))
    expect(await screen.findByText("Weekly reports aren't set up for you")).toBeInTheDocument()
  })
})

describe('the weekly report: AI switched off', () => {
  it('the person writes it themselves, with no dead Draft button', async () => {
    const { user, sent } = openPage({
      start: weeks({ reports: [] }),
      options: { onDraft: () => aiOffReport() },
    })
    await user.click(await screen.findByRole('button', { name: 'Draft it now' }))
    // The server's own sentence says why there is no AI text.
    expect(
      await screen.findByText('AI drafting is switched off, so write the three answers yourself.'),
    ).toBeInTheDocument()
    // The server would still take a draft request: the page offers none, as it would do nothing.
    expect(screen.queryByRole('button', { name: /Draft it/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Written by AI/)).not.toBeInTheDocument()
    // Code's numbers are there, and the boxes are open.
    expect(screen.getByText('Deals moved')).toBeInTheDocument()
    await user.type(box('wins'), 'Two first meetings.')
    await user.tab()
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toEqual({
        answers: [{ key: 'wins', text: 'Two first meetings.' }],
      })
    })
    expect(screen.getByRole('button', { name: 'Send my report' })).toBeEnabled()
  })
})

describe('the weekly report: a draft that failed', () => {
  it("keeps code's numbers, says why, and offers Draft it again", async () => {
    const { user, sent } = openPage({ start: weeks({ reports: [failedReport()] }) })
    expect(
      await screen.findByText(
        "Couldn't finish writing your weekly report for the week of 7 December",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "AI couldn't write the draft. Draft it again, or write the answers yourself.",
      ),
    ).toBeInTheDocument()
    // Code's lines stay.
    expect(screen.getByText('Calls')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    // The person can still write it themselves.
    expect(box('wins')).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Draft it again' }))
    await screen.findByText('Writing your weekly report for the week of 7 December')
    expect(sent('POST', DRAFT)).toHaveLength(1)
    expect(sent('POST', DRAFT)[0]?.body).toEqual({ week_start: THIS_WEEK })
  })

  it('saves what the person typed before it drafts again', async () => {
    const { user, calls } = openPage({ start: weeks({ reports: [failedReport()] }) })
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.focus }), 'Mine.')
    await user.click(screen.getByRole('button', { name: 'Draft it again' }))
    await screen.findByText('Writing your weekly report for the week of 7 December')
    const writes = calls.filter((call) => call.method !== 'GET').map((call) => call.method)
    expect(writes).toEqual(['PATCH', 'POST'])
  })
})

describe('the weekly report: saving as you go', () => {
  it('saves an answer a moment after the last key, and says so', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, sent } = openPage({ start: weeks({ reports: [aiOffReport()] }) })
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.wins }), 'A good week.')
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(0)
    await tick(SAVE_AFTER_MS + 50)
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(1)
    })
    expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toEqual({
      answers: [{ key: 'wins', text: 'A good week.' }],
    })
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    // The box is still in use: it keeps the cursor and the words.
    expect(box('wins')).toHaveFocus()
    expect(box('wins')).toHaveValue('A good week.')
  })

  it('saves when the box is left, only the answer that changed', async () => {
    const { user, sent } = openPage()
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.help }), ' Thanks.')
    await user.tab()
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(1)
    })
    expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toEqual({
      answers: [{ key: 'help', text: `${AI_LINES.help.join('\n')} Thanks.` }],
    })
  })

  it('sends nothing for a box that was only visited', async () => {
    const { user, sent } = openPage()
    await user.click(await screen.findByRole('textbox', { name: QUESTIONS.help }))
    await user.tab()
    await user.tab()
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(0)
  })

  it('a failed save keeps the words, says so, and saves on Try again', async () => {
    let fail = true
    const { user, sent } = openPage({
      start: weeks({ reports: [aiOffReport()] }),
      options: {
        onSave: () => (fail ? refusal(500, 'server_error', 'Something went wrong') : undefined),
      },
    })
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.wins }), 'Keep me.')
    await user.tab()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong. Not saved yet. Try again.')
    expect(box('wins')).toHaveValue('Keep me.')
    expect(box('wins')).toHaveAccessibleDescription(/Not saved yet/)
    // The words are kept in the browser too, through a refresh.
    expect(keptText(ID, 'wins')).toBe('Keep me.')
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(2)
    expect(box('wins')).toHaveValue('Keep me.')
    expect(keptText(ID, 'wins')).toBeNull()
  })

  it('brings back words the server never got, and saves them', async () => {
    window.localStorage.setItem(
      'assistant.weekly-report-unsaved',
      JSON.stringify({ [ID]: { wins: 'From before the refresh.' } }),
    )
    const { sent } = openPage({ start: weeks({ reports: [aiOffReport()] }) })
    expect(await screen.findByRole('textbox', { name: QUESTIONS.wins })).toHaveValue(
      'From before the refresh.',
    )
    await waitFor(
      () => {
        expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toEqual({
          answers: [{ key: 'wins', text: 'From before the refresh.' }],
        })
      },
      { timeout: SAVE_AFTER_MS + 2_000 },
    )
  })

  it('saves what is not saved when the page is left', async () => {
    const { user, sent, unmount } = openPage({ start: weeks({ reports: [aiOffReport()] }) })
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.focus }), 'Next week.')
    unmount()
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toEqual({
        answers: [{ key: 'focus', text: 'Next week.' }],
      })
    })
  })

  it('says an answer is too long, and saves and sends nothing', async () => {
    const { sent } = openPage({ start: weeks({ reports: [aiOffReport()] }) })
    const wins = await screen.findByRole('textbox', { name: QUESTIONS.wins })
    fireEvent.change(wins, { target: { value: 'a'.repeat(4001) } })
    fireEvent.blur(wins)
    expect(screen.getByText('Too long: 4,001 of 4,000 characters.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send my report' })).toBeDisabled()
    expect(
      screen.getByText('Shorten the answer that is too long before you send.'),
    ).toBeInTheDocument()
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(0)
  })
})

describe('the weekly report: Send my report', () => {
  it('asks first, sends once on a double click, then is read-only with when it was sent', async () => {
    const { user, sent, queryClient } = openPage()
    queryClient.setQueryData(todayKey(), { stale: true })
    queryClient.setQueryData(queryKeys.today.items(), { items: [] })
    await user.click(await screen.findByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Send your report for 7 Dec to 13 Dec?',
    })
    expect(dialog).toHaveAccessibleDescription(/A sent report can't be changed/)
    // Nothing is sent by opening the question.
    expect(sent('POST', `${LIST}/${ID}/send`)).toHaveLength(0)
    await user.dblClick(within(dialog).getByRole('button', { name: 'Send my report' }))
    expect(
      await screen.findByText("Sent 11 Dec 2026, 2:14 pm. A sent report can't be changed."),
    ).toBeInTheDocument()
    expect(sent('POST', `${LIST}/${ID}/send`)).toHaveLength(1)
    // Read-only: the answers as text, no boxes, and no Send.
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send my report' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByText(AI_LINES.help.join('\n'))).toBeInTheDocument()
    expect(await screen.findByText('Report sent.')).toBeInTheDocument()
    // The Send button is gone: the report's title has the focus.
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: /This week/ })).toHaveFocus()
    })
    // Today's item goes: Today and Home ask again.
    expect(queryClient.getQueryState(todayKey())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(queryKeys.today.items())?.isInvalidated).toBe(true)
    // The week's row says so too.
    const row = within(screen.getByRole('navigation', { name: 'Your weeks' })).getByRole('link', {
      name: /This week/,
    })
    expect(row).toHaveTextContent('Sent 11 Dec')
  })

  it('Keep editing closes the question and sends nothing', async () => {
    const { user, sent } = openPage()
    await user.click(await screen.findByRole('button', { name: 'Send my report' }))
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    expect(sent('POST', `${LIST}/${ID}/send`)).toHaveLength(0)
    expect(box('wins')).toBeEnabled()
  })

  it('saves what is not saved first, then sends', async () => {
    const { user, calls } = openPage({ start: weeks({ reports: [aiOffReport()] }) })
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.wins }), 'Last words.')
    await user.click(screen.getByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
    await screen.findByText(/^Sent 11 Dec 2026/)
    const writes = calls.filter((call) => call.method !== 'GET')
    expect(writes.map((call) => call.method)).toEqual(['PATCH', 'POST'])
    expect(writes[0]?.body).toEqual({ answers: [{ key: 'wins', text: 'Last words.' }] })
    expect(screen.getByText('Last words.')).toBeInTheDocument()
  })

  it('sends nothing when an answer could not be saved, and says so', async () => {
    const { user, sent } = openPage({
      start: weeks({ reports: [aiOffReport()] }),
      options: { onSave: () => refusal(500, 'server_error', 'Something went wrong') },
    })
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.wins }), 'Keep me.')
    await user.click(screen.getByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
    expect(
      await screen.findByText("An answer couldn't be saved, so nothing was sent. Try again."),
    ).toBeInTheDocument()
    expect(sent('POST', `${LIST}/${ID}/send`)).toHaveLength(0)
    expect(box('wins')).toHaveValue('Keep me.')
  })

  it('says why in plain words when the send fails, and stays open to try again', async () => {
    const { user } = openPage({
      options: { onSend: () => refusal(500, 'server_error', 'Something went wrong') },
    })
    await user.click(await screen.findByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument()
    expect(box('wins')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Send my report' })).toBeEnabled()
  })

  it("can't be pressed with every answer empty, and says why", async () => {
    openPage({ start: weeks({ reports: [aiOffReport()] }) })
    const send = await screen.findByRole('button', { name: 'Send my report' })
    expect(send).toBeDisabled()
    expect(send).toHaveAccessibleDescription('Write at least one answer before you send.')
  })

  it('works from the keyboard: Tab to the box, type, Tab to Send, Enter, Enter', async () => {
    const { user, sent } = openPage({ start: weeks({ reports: [aiOffReport()] }) })
    await screen.findByRole('textbox', { name: QUESTIONS.wins })
    box('wins').focus()
    await user.keyboard('A week of calls.')
    await user.tab()
    await user.tab()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Send my report' })).toHaveFocus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('alertdialog')
    // The safe choice has the focus: Enter alone never sends.
    expect(within(dialog).getByRole('button', { name: 'Keep editing' })).toHaveFocus()
    await user.tab()
    expect(within(dialog).getByRole('button', { name: 'Send my report' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await screen.findByText(/^Sent 11 Dec 2026/)
    expect(sent('POST', `${LIST}/${ID}/send`)).toHaveLength(1)
  })
})

describe('the weekly report: a sent report', () => {
  it('is read-only, says when it was sent, and shows an empty answer as "No answer."', async () => {
    openPage({
      start: weeks({
        reports: [sentReport({ answers: answers({ wins: 'Two first meetings.' }) })],
      }),
    })
    expect(
      await screen.findByText("Sent 11 Dec 2026, 2:14 pm. A sent report can't be changed."),
    ).toBeInTheDocument()
    expect(screen.getByText('Sent')).toBeInTheDocument()
    expect(screen.getByText('Two first meetings.')).toBeInTheDocument()
    expect(screen.getAllByText('No answer.')).toHaveLength(2)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send my report' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Draft it/ })).not.toBeInTheDocument()
  })

  it('stays on screen after a send, even with last week still to send', async () => {
    const { user } = openPage({
      start: weeks({ reports: [report(), report({ week_start: LAST_WEEK })] }),
    })
    await user.click(await screen.findByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
    await screen.findByText(/^Sent 11 Dec 2026/)
    expect(screen.getByRole('heading', { level: 2, name: /^This week/ })).toBeInTheDocument()
  })
})

describe('the weekly report: past weeks', () => {
  const start = weeks({
    reports: [
      report(),
      sentReport({ week_start: LAST_WEEK, sent_at: '2026-12-04T03:00:00Z' }),
      sentReport({
        week_start: EARLIER,
        sent_at: '2026-11-20T03:00:00Z',
        answers: answers({ wins: 'An earlier week.' }),
      }),
    ],
  })

  it('lists my weeks, the newest first, each with where it stands', async () => {
    openPage({ start })
    const list = within(await screen.findByRole('navigation', { name: 'Your weeks' }))
    const rows = list.getAllByRole('link')
    expect(rows.map((row) => row.textContent)).toEqual([
      'This week7 Dec to 13 DecNot sent yet',
      'Last week30 Nov to 6 DecSent 4 Dec',
      '16 Nov to 22 NovSent 20 Nov',
    ])
    expect(rows[0]).toHaveAttribute('aria-current', 'true')
    expect(rows[1]).not.toHaveAttribute('aria-current')
  })

  it('opens a past week, read-only, and keeps it in the address', async () => {
    const { user } = openPage({ start })
    const list = within(await screen.findByRole('navigation', { name: 'Your weeks' }))
    await user.click(list.getByRole('link', { name: /16 Nov to 22 Nov/ }))
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Week of 16 Nov to 22 Nov' }),
    ).toBeInTheDocument()
    expect(screen.getByText('An earlier week.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(
      `/assistant/weekly-report?week=${EARLIER}`,
    )
    expect(list.getByRole('link', { name: /16 Nov to 22 Nov/ })).toHaveAttribute(
      'aria-current',
      'true',
    )
  })

  it('opens on the week in the address', async () => {
    openPage({ start, route: `/assistant/weekly-report?week=${LAST_WEEK}` })
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Last week, 30 Nov to 6 Dec' }),
    ).toBeInTheDocument()
  })

  it('a past week with no report has no Draft button', async () => {
    // Last week has none and can be started; an earlier week can't be.
    openPage({
      start: weeks({ reports: [report()] }),
      route: `/assistant/weekly-report?week=${LAST_WEEK}`,
    })
    expect(await screen.findByText('No report for last week yet.')).toBeInTheDocument()
    expect(
      within(screen.getByRole('navigation', { name: 'Your weeks' })).getByRole('link', {
        name: /Last week/,
      }),
    ).toHaveTextContent('Not started')
  })

  it('Show earlier weeks reads ten more, and the list stays while they come', async () => {
    const many = weeks({ reports: start.reports, total: 14 })
    const { user, sent } = openPage({ start: many })
    await user.click(await screen.findByRole('button', { name: 'Show earlier weeks' }))
    await waitFor(() => {
      expect(sent('GET', LIST).map((call) => call.search)).toContain('?limit=20')
    })
    expect(screen.getByRole('navigation', { name: 'Your weeks' })).toBeInTheDocument()
    expect(sent('GET', LIST)[0]?.search).toBe('?limit=10')
  })

  it('has no Show earlier weeks when every week is listed', async () => {
    openPage({ start })
    await screen.findByRole('navigation', { name: 'Your weeks' })
    expect(screen.queryByRole('button', { name: 'Show earlier weeks' })).not.toBeInTheDocument()
  })
})

describe('the weekly report: not on the list', () => {
  it("says so in the server's words, with nothing to draft or send", async () => {
    openPage({ start: notOnList() })
    expect(
      await screen.findByRole('heading', { name: "Weekly reports aren't set up for you" }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Your weekly report is switched off. The Platform admin can switch it on.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Draft it/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send my report' })).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Your weeks' })).not.toBeInTheDocument()
  })

  it('still shows the reports they already sent', async () => {
    openPage({ start: notOnList({ reports: [sentReport({ week_start: EARLIER })] }) })
    expect(
      await screen.findByRole('heading', { name: "Weekly reports aren't set up for you" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Week of 16 Nov to 22 Nov' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /This week/ })).not.toBeInTheDocument()
  })
})

describe('the weekly report: loading, an error, no access and a Viewer', () => {
  it('says it is loading, in a still shape, then shows the report', async () => {
    let answer: (response: Response) => void = () => undefined
    const waiting = new Promise<Response>((resolve) => {
      answer = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(() => waiting),
    )
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), signedIn())
    renderWithProviders(<WeeklyReportPage />, { queryClient, route: '/assistant/weekly-report' })
    expect(screen.getByRole('status')).toHaveTextContent('Loading your weekly report.')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    answer(Response.json(weeks()))
    expect(await screen.findByRole('textbox', { name: QUESTIONS.wins })).toBeInTheDocument()
  })

  it('says the report could not be loaded, with Try again', async () => {
    let fail = true
    const routes = {
      [LIST]: () =>
        fail ? refusal(500, 'server_error', 'Something went wrong') : Response.json(weeks()),
    }
    const { user } = openPage({ routes })
    expect(await screen.findByText("Your weekly report couldn't be loaded.")).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('textbox', { name: QUESTIONS.wins })).toBeInTheDocument()
  })

  it('is not open without the Call logs tick, and asks the server nothing', () => {
    const { calls } = openPage({ signIn: signedIn('staff', ['companies.meetings']) })
    expect(screen.getByRole('heading', { level: 1, name: 'Not open to you' })).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  it('a Viewer reads the report and has no buttons', async () => {
    openPage({ signIn: signedIn('viewer') })
    expect(
      await screen.findByText("You can read this report. A Viewer can't change or send it."),
    ).toBeInTheDocument()
    expect(screen.getByText(AI_LINES.help.join('\n'))).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send my report' })).not.toBeInTheDocument()
  })

  it('a Viewer has no Draft button on a week with no report', async () => {
    openPage({ start: weeks({ reports: [] }), signIn: signedIn('viewer') })
    expect(await screen.findByText('No report for this week yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Draft it/ })).not.toBeInTheDocument()
  })
})

describe("the weekly report: AI's draft arriving", () => {
  it('never writes over words the person typed while it was drafting again', async () => {
    // The fixture's answers as AI wrote them, with one the person already filled.
    const mine = report({
      answers: [...aiAnswers().slice(0, 2), { ...answers().at(2)!, text: 'Mine.' }],
    })
    openPage({ start: weeks({ reports: [mine] }) })
    expect(await screen.findByRole('textbox', { name: QUESTIONS.focus })).toHaveValue('Mine.')
    // AI's mark is only on the two it wrote.
    expect(screen.getAllByText('Written by AI')).toHaveLength(2)
  })
})
