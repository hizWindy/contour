/**
 * The weekly report's page (PLAN-V35 T5-2) against a fake server, for each "Done when" line and
 * each state: no report yet, "Draft it now", AI writing it, AI switched off (no dead Draft
 * button), a draft that failed (code's numbers stay), saving as you go (a failed save keeps the
 * words and says so), Send (once, after a real question), a sent report (read-only, with when),
 * past weeks, not on the list, loading, an error, no access and a Viewer. Then the comparison with
 * the week before (PLAN-V41 T3-2), and a report that AI fills in during the week (T3-6): a box
 * typed in on Tuesday, one cleared on purpose, "Draft it now" and Send before Friday at noon. Last,
 * the same report open in two tabs, and words typed here after it was sent there (T3-9). Made-up
 * names only.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { todayKey } from '@/api/hooks/assistant'
import {
  weeklyReportsKey,
  type WeeklyReport,
  type WeeklyReports,
  type WeekNumbersNow,
} from '@/api/hooks/weekly-reports'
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
  dailyReport,
  draftingReport,
  failedReport,
  LAST_WEEK,
  LATER_LINES,
  notOnList,
  opensOn,
  QUESTIONS,
  report,
  reportId,
  sentReport,
  THIS_WEEK,
  weekNumbersNow,
  weeks,
} from './fixtures'
import WeeklyReportPage from './index'
import { keptAnswer } from './kept'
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

/** When the fake server took its nth save: a second after the one before. */
function savedAt(nth: number): string {
  return `2026-12-11T03:10:${String(nth).padStart(2, '0')}Z`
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
  /** What the report holds once AI wrote in it, just after the page was first read. */
  aiWrites?: WeeklyReport
}

/**
 * The fake server. It remembers a draft, a save and a send, as the real one does, so reading the
 * list again never undoes them on screen. It tidies a saved answer as the real one does (trims).
 * It keeps the real one's two rules on AI's daily lines: one written after the page was read waits
 * beside the box of the next save, and is never sent unseen. A waiting line that is in the words
 * now stops waiting. And on two tabs (PLAN-V41 T3-9): each save moves `edited_at` on, a send of
 * words that were changed since is refused, and a sent report takes no more words.
 */
function server(start: WeeklyReports, options: ServerOptions = {}) {
  let list = start
  let { aiWrites } = options
  let saves = 0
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
      const answer = {
        ...list,
        opens_on: opensOn(list.reports),
        reports: list.reports.slice(0, limit),
        limit,
      }
      if (aiWrites) put(aiWrites)
      aiWrites = undefined
      return Response.json(answer)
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
      // A draft never changes when the person last saved words of their own.
      const edited_at = answer.edited_at ?? find(answer.id)?.edited_at ?? null
      return Response.json(put({ ...answer, edited_at }), {
        status: answer.status === 'drafting' ? 202 : 200,
      })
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
      if (now.status === 'sent') {
        return refusal(409, 'weekly_report_sent', 'This report is already sent')
      }
      const body = call.body as { answers: { key: string; text: string; based_on: string }[] }
      saves += 1
      return Response.json(
        put({
          ...now,
          edited_at: savedAt(saves),
          answers: now.answers.map((answer) => {
            const edit = body.answers.find((one) => one.key === answer.key)
            if (!edit) return answer
            const text = edit.text.trim()
            // Only while the box still held AI's own words: the person's are theirs already.
            const unseen =
              answer.text === answer.ai_lines.join('\n')
                ? answer.ai_lines.filter((line) => !edit.based_on.includes(line))
                : []
            const waiting = [...(answer.waiting ?? []), ...unseen]
            return { ...answer, text, waiting: waiting.filter((line) => !text.includes(line)) }
          }),
        }),
      )
    }
    routes[`${LIST}/${id}/send`] = (call: Call) => {
      const own = options.onSend?.(call)
      if (own) return own
      const now = find(id)
      if (!now) return refusal(404, 'weekly_report_not_found')
      if (now.status === 'sent') return Response.json(now)
      const shown = call.body as { ai_at: string | null; edited_at?: string | null }
      if (shown.ai_at !== (now.ai_at ?? null)) {
        return refusal(409, 'weekly_report_ai_added', 'AI added to your report')
      }
      if (shown.edited_at !== undefined && (now.edited_at ?? '') > (shown.edited_at ?? '')) {
        return refusal(409, 'weekly_report_changed', 'Your report was changed')
      }
      return Response.json(
        put({
          ...now,
          status: 'sent',
          can_edit: false,
          can_send: false,
          can_draft: false,
          sent_at: '2026-12-11T03:14:00Z',
          added_today: 0,
          answers: now.answers.map((answer) => ({ ...answer, waiting: [] })),
        }),
      )
    }
  }
  return routes
}

/** The same report in another tab, or on a phone: it saves and sends on the same fake server. */
function otherTab(routes: Record<string, unknown>, id = ID) {
  const ask = (method: string, path: string, body: unknown): Response =>
    (routes[path] as (call: Call) => Response)({ method, path, search: '', body })
  return {
    save: (key: keyof typeof QUESTIONS, text: string) =>
      ask('PATCH', `${LIST}/${id}`, { answers: [{ key, text, based_on: '' }] }),
    send: () => ask('POST', `${LIST}/${id}/send`, { ai_at: report().ai_at }),
  }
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
  toast.dismiss()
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
        answers: [{ key: 'wins', text: 'Two first meetings.', based_on: '' }],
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
      answers: [{ key: 'wins', text: 'A good week.', based_on: '' }],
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
      // With the words the page showed, so a line AI added since isn't lost under the save.
      answers: [
        {
          key: 'help',
          text: `${AI_LINES.help.join('\n')} Thanks.`,
          based_on: AI_LINES.help.join('\n'),
        },
      ],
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
    expect(keptAnswer(ID, 'wins')).toEqual({ text: 'Keep me.', from: '' })
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(2)
    expect(box('wins')).toHaveValue('Keep me.')
    expect(keptAnswer(ID, 'wins')).toBeNull()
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
          answers: [{ key: 'wins', text: 'From before the refresh.', based_on: '' }],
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
        answers: [{ key: 'focus', text: 'Next week.', based_on: '' }],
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
    // The focus is back where it was, never at the top of the page.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Send my report' })).toHaveFocus()
    })
  })

  it('keeps the focus on its button while it sends, and a second Enter sends nothing more', async () => {
    let answer: (() => void) | undefined
    const held = new Promise<void>((done) => {
      answer = done
    })
    const routes = server(weeks())
    const send = routes[`${LIST}/${ID}/send`] as (call: Call) => Response
    routes[`${LIST}/${ID}/send`] = async (call: Call) => {
      await held
      return send(call)
    }
    const { user, sent } = openPage({ routes })
    await user.click(await screen.findByRole('button', { name: 'Send my report' }))
    await user.tab()
    await user.keyboard('{Enter}')
    const busy = await screen.findByRole('button', { name: 'Sending…' })
    expect(busy).toHaveFocus()
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard('{Enter}')
    answer?.()
    await screen.findByText(/^Sent 11 Dec 2026/)
    expect(sent('POST', `${LIST}/${ID}/send`)).toHaveLength(1)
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
    expect(writes[0]?.body).toEqual({
      answers: [{ key: 'wins', text: 'Last words.', based_on: '' }],
    })
    // This page's own save is what the send says it showed, not another tab's.
    expect(writes[1]?.body).toEqual({ ai_at: null, edited_at: savedAt(1) })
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
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Send my report' })).toHaveFocus()
    })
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

  it('stays on screen after a send, even with another week still to send', async () => {
    const { user } = openPage({
      start: weeks({ reports: [report(), report({ week_start: LAST_WEEK })] }),
    })
    // It opens on last week's, which isn't sent. The server opens on this week's from then on.
    await screen.findByRole('heading', { level: 2, name: /^Last week/ })
    await user.click(await screen.findByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
    await screen.findByText(/^Sent 11 Dec 2026/)
    expect(screen.getByRole('heading', { level: 2, name: /^Last week/ })).toBeInTheDocument()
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

describe('the weekly report: AI fills it in during the week (PLAN-V41 T3-6)', () => {
  /** Wednesday 9 December, 6:00 pm in Melbourne: an hour after AI added the day. */
  const WEDNESDAY = new Date('2026-12-09T07:00:00Z')
  const own = 'A price for the Perth floor.'

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: WEDNESDAY })
  })

  /** One answer's part of the page: its question, box, mark and waiting lines. */
  function part(key: keyof typeof QUESTIONS) {
    return within(screen.getByRole('group', { name: QUESTIONS[key] }))
  }

  it("says what AI added today, and its daily lines carry the same mark as its draft's", async () => {
    openPage({ start: weeks({ reports: [dailyReport()] }) })
    expect(await screen.findByText('AI added 2 lines today.')).toBeInTheDocument()
    expect(part('wins').getByText('Written by AI')).toBeInTheDocument()
    expect(part('focus').getByText('Written by AI')).toBeInTheDocument()
    expect(screen.getByText('Written by AI. Check it before you send it.')).toBeInTheDocument()
  })

  it('says nothing of today on a day AI added nothing', async () => {
    openPage({ start: weeks({ reports: [dailyReport({ added_today: 0 })] }) })
    await screen.findByRole('textbox', { name: QUESTIONS.wins })
    expect(screen.queryByText(/^AI added/)).not.toBeInTheDocument()
  })

  it("a box typed in on Tuesday keeps its words: AI's line waits beside it, and Add puts it in", async () => {
    const { user, sent } = openPage({ start: weeks({ reports: [dailyReport()] }) })
    await screen.findByRole('textbox', { name: QUESTIONS.help })
    expect(box('help')).toHaveValue(own)
    const list = part('help').getByRole('list', { name: 'Not in your answer yet.' })
    expect(within(list).getByText(LATER_LINES.help)).toBeInTheDocument()
    // Only that box has lines waiting.
    expect(screen.getAllByRole('button', { name: /^Add/ })).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: `Add, ${LATER_LINES.help}` }))
    expect(box('help')).toHaveValue(`${own}\n${LATER_LINES.help}`)
    expect(screen.queryByText('Not in your answer yet.')).not.toBeInTheDocument()
    // The button has gone: the focus is on the answer, never at the top of the page.
    expect(screen.getByRole('group', { name: QUESTIONS.help })).toHaveFocus()
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`).map((call) => call.body)).toEqual([
        {
          answers: [{ key: 'help', text: `${own}\n${LATER_LINES.help}`, based_on: own }],
        },
      ])
    })
    expect(await part('help').findByText('Saved.')).toBeInTheDocument()
    expect(screen.queryByText('Not in your answer yet.')).not.toBeInTheDocument()
  })

  it('with more than one line waiting, the focus goes on to the next Add', async () => {
    const report = dailyReport()
    const waiting = ['First line.', 'Second line.', 'Third line.']
    const { user } = openPage({
      start: weeks({
        reports: [
          {
            ...report,
            answers: report.answers.map((one) => (one.key === 'help' ? { ...one, waiting } : one)),
          },
        ],
      }),
    })
    await user.click(await screen.findByRole('button', { name: 'Add, Second line.' }))
    expect(screen.getByRole('button', { name: 'Add, Third line.' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: 'Add, First line.' })).toHaveFocus()
    expect(box('help')).toHaveValue(`${own}\nSecond line.\nThird line.`)
  })

  it('a box cleared on purpose stays empty, with its new lines beside it', async () => {
    const report = dailyReport()
    openPage({
      start: weeks({
        reports: [
          {
            ...report,
            answers: report.answers.map((one) =>
              one.key === 'wins' ? { ...one, text: '', waiting: [LATER_LINES.wins] } : one,
            ),
          },
        ],
      }),
    })
    expect(await screen.findByRole('textbox', { name: QUESTIONS.wins })).toHaveValue('')
    expect(part('wins').getByRole('button', { name: /^Add/ })).toBeInTheDocument()
    // The mark is over the waiting line only: the empty box holds nothing of AI's.
    expect(part('wins').getAllByText('Written by AI')).toHaveLength(1)
  })

  it('clearing a box saves it empty, with the words it showed', async () => {
    const { user, sent } = openPage({ start: weeks({ reports: [dailyReport()] }) })
    await user.clear(await screen.findByRole('textbox', { name: QUESTIONS.focus }))
    await user.tab()
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toEqual({
        answers: [{ key: 'focus', text: '', based_on: AI_LINES.focus.join('\n') }],
      })
    })
  })

  /** Wednesday's report once AI added a line to one of its boxes, after the page was read. */
  function withFreshLine(key: keyof typeof QUESTIONS, line: string): WeeklyReport {
    const before = dailyReport()
    return {
      ...before,
      ai_at: '2026-12-09T07:00:05Z',
      added_today: 3,
      answers: before.answers.map((one) =>
        one.key === key
          ? { ...one, text: `${one.text}\n${line}`, ai_lines: [...one.ai_lines, line] }
          : one,
      ),
    }
  }

  it('a line AI added while the page was open waits beside the box that was being changed', async () => {
    const fresh = 'Call Sample Labs on Monday.'
    const { user, sent } = openPage({
      start: weeks({ reports: [dailyReport()] }),
      options: { aiWrites: withFreshLine('focus', fresh) },
    })
    const focus = await screen.findByRole('textbox', { name: QUESTIONS.focus })
    await user.clear(focus)
    await user.type(focus, 'Mine now.')
    await user.tab()
    expect(await screen.findByRole('button', { name: `Add, ${fresh}` })).toBeInTheDocument()
    expect(box('focus')).toHaveValue('Mine now.')
    // The save said what the page had shown.
    expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toEqual({
      answers: [{ key: 'focus', text: 'Mine now.', based_on: AI_LINES.focus.join('\n') }],
    })
  })

  it('words kept from an earlier visit say what the box showed then, not what it shows now', async () => {
    window.localStorage.setItem(
      'assistant.weekly-report-unsaved',
      JSON.stringify({ [ID]: { focus: { text: 'Mine, from Tuesday.', from: 'Older line.' } } }),
    )
    const { sent } = openPage({ start: weeks({ reports: [dailyReport()] }) })
    expect(await screen.findByRole('textbox', { name: QUESTIONS.focus })).toHaveValue(
      'Mine, from Tuesday.',
    )
    await waitFor(
      () => {
        expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toEqual({
          answers: [{ key: 'focus', text: 'Mine, from Tuesday.', based_on: 'Older line.' }],
        })
      },
      { timeout: SAVE_AFTER_MS + 2_000 },
    )
  })

  it('"Draft it now" stays on a week of daily lines, and its words stay in view while AI writes', async () => {
    const { user, sent } = openPage({
      start: weeks({ reports: [dailyReport()] }),
      options: {
        onDraft: () =>
          dailyReport({
            status: 'drafting',
            stage: 1,
            can_edit: false,
            can_send: false,
            can_draft: false,
            daily_only: false,
          }),
      },
    })
    const draft = await screen.findByRole('button', { name: 'Draft it now' })
    expect(draft).toHaveAccessibleDescription(
      'AI reads your whole week and writes its lines again. What you wrote stays.',
    )
    await user.click(draft)
    await screen.findByText('Writing your weekly report for the week of 7 December')
    expect(sent('POST', DRAFT)[0]?.body).toEqual({ week_start: THIS_WEEK })
    // Not grey blocks: what they wrote is still there to read.
    expect(screen.getByText(own)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Draft it now' })).not.toBeInTheDocument()
  })

  it('while AI drafts, only a box it may write in is grey: one cleared on purpose stays empty', async () => {
    const before = dailyReport().answers
    openPage({
      start: weeks({
        reports: [
          draftingReport({
            answers: before.map((one) =>
              one.key === 'wins'
                ? { ...one, text: '' } // cleared: AI had written there
                : one.key === 'help'
                  ? { ...one, text: '', waiting: [] } // never filled
                  : one,
            ),
          }),
        ],
      }),
    })
    await screen.findByText('Writing your weekly report for the week of 7 December')
    const grey = (key: keyof typeof QUESTIONS): Element | null =>
      document.querySelector(`[data-answer="${key}"] [data-slot="answer-pending"]`)
    expect(grey('help')).not.toBeNull()
    expect(grey('wins')).toBeNull()
    expect(grey('focus')).toBeNull()
    expect(screen.getByText('No answer.')).toBeInTheDocument()
  })

  it('a week with nothing in it yet says what a first draft holds', async () => {
    openPage({
      start: weeks({
        reports: [dailyReport({ answers: answers(), ai_written: false, added_today: 0 })],
      }),
    })
    expect(await screen.findByRole('button', { name: 'Draft it now' })).toHaveAccessibleDescription(
      /^Contour counts your week's numbers/,
    )
  })

  it("says why Friday's draft isn't there, also over AI's daily lines", async () => {
    openPage({
      start: weeks({
        reports: [
          dailyReport({
            daily_only: false,
            drafted_at: '2026-12-11T01:00:10Z',
            note: 'AI reached its limit for today, so write the three answers yourself.',
          }),
        ],
      }),
    })
    expect(
      await screen.findByText(
        'AI reached its limit for today, so write the three answers yourself.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Draft it/ })).not.toBeInTheDocument()
  })

  it("before Friday at noon, Send asks once that the week isn't over, then sends", async () => {
    const { user, sent } = openPage({ start: weeks({ reports: [dailyReport()] }) })
    await user.click(await screen.findByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog', {
      name: "The week isn't over. Send it now?",
    })
    expect(dialog).toHaveAccessibleDescription(
      "The rest of your week won't be in it. It shows under Reporting's BD pipeline, and Monday's email lists it as sent. A sent report can't be changed.",
    )
    await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
    await screen.findByText(/^Sent 11 Dec 2026/)
    // One question, and the send says when AI had last written in what was on screen.
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(sent('POST', `${LIST}/${ID}/send`).map((call) => call.body)).toEqual([
      { ai_at: '2026-12-09T06:00:20Z', edited_at: '2026-12-08T03:00:00Z' },
    ])
  })

  it('never sends a line nobody has seen: it shows it, says why, and sends the next time', async () => {
    const fresh = 'Northwind signed.'
    const later = withFreshLine('wins', fresh)
    const { user, sent } = openPage({
      start: weeks({ reports: [dailyReport()] }),
      options: { aiWrites: later },
    })
    const press = async (): Promise<void> => {
      await user.click(await screen.findByRole('button', { name: 'Send my report' }))
      const dialog = await screen.findByRole('alertdialog')
      await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
    }
    await press()
    expect(await screen.findByText('AI added to your report')).toBeInTheDocument()
    await waitFor(() => {
      expect(box('wins').value).toContain(fresh)
    })
    expect(screen.getByText('AI added 3 lines today.')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await press()
    await screen.findByText(/^Sent 11 Dec 2026/)
    expect(sent('POST', `${LIST}/${ID}/send`).map((call) => call.body)).toEqual([
      { ai_at: '2026-12-09T06:00:20Z', edited_at: '2026-12-08T03:00:00Z' },
      { ai_at: later.ai_at, edited_at: '2026-12-08T03:00:00Z' },
    ])
  })

  it("a save that brings a new line back behind the question doesn't count as having seen it", async () => {
    const { user, sent } = openPage({
      start: weeks({ reports: [dailyReport()] }),
      options: { aiWrites: withFreshLine('wins', 'Northwind signed.') },
    })
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.help }), ' Thanks.')
    // Pressing Send leaves the box, which saves it: the answer has AI's new line in another box.
    await user.click(screen.getByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(1)
    })
    await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
    expect(await screen.findByText('AI added to your report')).toBeInTheDocument()
    expect(sent('POST', `${LIST}/${ID}/send`).map((call) => call.body)).toEqual([
      { ai_at: '2026-12-09T06:00:20Z', edited_at: '2026-12-08T03:00:00Z' },
    ])
    expect(screen.getByRole('button', { name: 'Send my report' })).toBeInTheDocument()
  })

  it("opens on last week's while that one isn't sent, with this week's filling in", async () => {
    openPage({
      start: weeks({ reports: [dailyReport(), report({ week_start: LAST_WEEK })] }),
    })
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Last week, 30 Nov to 6 Dec' }),
    ).toBeInTheDocument()
  })

  it('a sent report and a Viewer have no waiting lines and no buttons', async () => {
    const { unmount } = openPage({
      start: weeks({ reports: [dailyReport()] }),
      signIn: signedIn('viewer'),
    })
    expect(await screen.findByText(own)).toBeInTheDocument()
    expect(screen.queryByText('Not in your answer yet.')).not.toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: /^This week/ })).queryByRole('button'),
    ).toBeNull()
    unmount()

    openPage({ start: weeks({ reports: [sentReport()] }) })
    expect(await screen.findByText(/^Sent 11 Dec 2026/)).toBeInTheDocument()
    expect(screen.queryByText(/^AI added/)).not.toBeInTheDocument()
    expect(screen.queryByText('Not in your answer yet.')).not.toBeInTheDocument()
  })
})

/** The page, and the same report in another tab. */
function open(start: WeeklyReports = weeks(), routes = server(start)) {
  return { ...openPage({ routes }), routes, other: otherTab(routes) }
}

/** The window gets the focus back. A tab that is opened again hears both. */
function comeBack(): void {
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  window.dispatchEvent(new Event('focus'))
}

describe('the weekly report: open in two tabs, or on a phone too (PLAN-V41 T3-9)', () => {
  const pressSend = async (user: ReturnType<typeof openPage>['user']): Promise<void> => {
    await user.click(await screen.findByRole('button', { name: 'Send my report' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send my report' }))
  }

  it('takes the newer words when its window gets the focus back, with the cursor in the box too', async () => {
    const { user, sent, other } = open()
    await user.click(await screen.findByRole('textbox', { name: QUESTIONS.wins }))
    other.save('wins', 'From the other tab.')
    other.save('help', 'This one too.')
    expect(box('wins')).toHaveValue(AI_LINES.wins.join('\n'))

    comeBack()
    await waitFor(() => {
      expect(box('wins')).toHaveValue('From the other tab.')
    })
    expect(box('help')).toHaveValue('This one too.')
    expect(box('wins')).toHaveFocus()
    // The two events of one switch are one read.
    expect(sent('GET', LIST)).toHaveLength(2)

    // What is typed next goes on from the newer words, and says so to the server.
    await user.type(box('wins'), ' And here.')
    await user.tab()
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`).map((call) => call.body)).toEqual([
        {
          answers: [
            {
              key: 'wins',
              text: 'From the other tab. And here.',
              based_on: 'From the other tab.',
            },
          ],
        },
      ])
    })
  })

  it('no longer says "Saved." under words that came from the other tab', async () => {
    const { user, other } = open()
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.help }), ' Thanks.')
    await user.tab()
    await screen.findByText('Saved.')
    other.save('help', 'Changed on my phone.')
    comeBack()
    await waitFor(() => {
      expect(box('help')).toHaveValue('Changed on my phone.')
    })
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it("words typed here that aren't saved yet stay, and the other boxes take the newer ones", async () => {
    const { user, sent, other } = open()
    const wins = await screen.findByRole('textbox', { name: QUESTIONS.wins })
    await user.clear(wins)
    await user.type(wins, 'Typed here.')
    other.save('wins', 'From the other tab.')
    other.save('help', 'This one too.')
    comeBack()
    await waitFor(() => {
      expect(box('help')).toHaveValue('This one too.')
    })
    // The read brought them, not the answer to a save.
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(0)
    expect(wins).toHaveValue('Typed here.')
    await user.tab()
    await waitFor(() => {
      expect(sent('PATCH', `${LIST}/${ID}`)[0]?.body).toMatchObject({
        answers: [{ key: 'wins', text: 'Typed here.' }],
      })
    })
  })

  it('keeps what was typed here in the box while its tidied copy comes back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user } = open()
    const help = await screen.findByRole('textbox', { name: QUESTIONS.help })
    await user.clear(help)
    await user.type(help, 'Mine. ')
    await tick(SAVE_AFTER_MS + 50)
    await screen.findByText('Saved.')
    // The server dropped the space at the end. The box has it until it is left.
    comeBack()
    await tick(50)
    expect(help).toHaveValue('Mine. ')
    await user.tab()
    expect(help).toHaveValue('Mine.')
  })

  it('a slow read never puts older words back over a save', async () => {
    const routes = server(weeks())
    const list = routes[LIST] as (call: Call) => Response
    let release: () => void = () => undefined
    let slow = false
    routes[LIST] = (call: Call) => {
      const answer = list(call)
      if (!slow) return answer
      // Read now, and on its way for a while.
      return new Promise<Response>((resolve) => {
        release = () => {
          resolve(answer)
        }
      })
    }
    const { user, queryClient } = open(weeks(), routes)
    const help = await screen.findByRole('textbox', { name: QUESTIONS.help })
    slow = true
    comeBack()
    await user.type(help, ' Thanks.')
    await user.tab()
    await screen.findByText('Saved.')
    release()
    await waitFor(() => {
      expect(queryClient.isFetching({ queryKey: weeklyReportsKey() })).toBe(0)
    })
    expect(help).toHaveValue(`${AI_LINES.help.join('\n')} Thanks.`)
  })

  it('reads it again when another tab here has saved, and not for each key typed there', async () => {
    const { sent, other } = open()
    await screen.findByRole('textbox', { name: QUESTIONS.help })
    const KEPT = 'assistant.weekly-report-unsaved'
    const typed = JSON.stringify({ [ID]: { help: { text: 'From there.', from: '' } } })
    const heard = (oldValue: string | null, newValue: string | null): void => {
      window.dispatchEvent(new StorageEvent('storage', { key: KEPT, oldValue, newValue }))
    }
    heard(null, typed)
    expect(sent('GET', LIST)).toHaveLength(1)
    other.save('help', 'From there.')
    heard(typed, null)
    await waitFor(() => {
      expect(box('help')).toHaveValue('From there.')
    })
    expect(sent('GET', LIST)).toHaveLength(2)
  })

  it('never sends words changed in another tab: it says so, shows them, and sends the next time', async () => {
    const { user, sent, other } = open()
    await screen.findByRole('textbox', { name: QUESTIONS.help })
    other.save('help', 'Changed on my phone.')
    await pressSend(user)
    expect(await screen.findByText('Your report was changed')).toBeInTheDocument()
    await waitFor(() => {
      expect(box('help')).toHaveValue('Changed on my phone.')
    })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Send my report' })).toHaveFocus()
    })

    await pressSend(user)
    await screen.findByText(/^Sent 11 Dec 2026/)
    expect(sent('POST', `${LIST}/${ID}/send`).map((call) => call.body)).toEqual([
      { ai_at: report().ai_at, edited_at: null },
      { ai_at: report().ai_at, edited_at: savedAt(1) },
    ])
  })

  it("a save that brings the other tab's words back behind the question doesn't count as having seen them", async () => {
    const { user, sent, other } = open()
    await user.type(await screen.findByRole('textbox', { name: QUESTIONS.help }), ' Thanks.')
    other.save('focus', 'Changed on my phone.')
    // Pressing Send leaves the box, which saves it: the answer has the other tab's words too.
    await pressSend(user)
    expect(await screen.findByText('Your report was changed')).toBeInTheDocument()
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(1)
    expect(sent('POST', `${LIST}/${ID}/send`).map((call) => call.body)).toEqual([
      { ai_at: report().ai_at, edited_at: null },
    ])
    expect(box('focus')).toHaveValue('Changed on my phone.')
    expect(box('help')).toHaveValue(`${AI_LINES.help.join('\n')} Thanks.`)
  })
})

describe('the weekly report: sent from another tab, with words typed here (PLAN-V41 T3-9)', () => {
  const typed = `${AI_LINES.help.join('\n')} Too late.`
  const WHY = 'Not in your report. It was sent 11 Dec 2026, 2:14 pm, before these words were saved.'
  const SENT = "Sent 11 Dec 2026, 2:14 pm. A sent report can't be changed."

  /** The page as the person left it: words typed in one box, and the report sent somewhere else. */
  async function tooLate() {
    const page = open()
    await page.user.type(await screen.findByRole('textbox', { name: QUESTIONS.help }), ' Too late.')
    page.other.send()
    return page
  }

  it('says it was sent and when, and keeps the words in a box to copy, with the focus', async () => {
    const { user, sent } = await tooLate()
    // They save by themselves a moment after the last key, and the server says no.
    const words = await screen.findByRole('textbox', { name: WHY }, { timeout: 5_000 })
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(1)
    expect(words).toHaveValue(typed)
    expect(words).toHaveAttribute('readonly')
    expect(words).toHaveFocus()
    // The sent report, with its own answer: never "Not saved yet", and nothing to try again.
    expect(screen.getByText(SENT)).toBeInTheDocument()
    expect(screen.getByText(AI_LINES.help.join('\n'))).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: QUESTIONS.help })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe(typed)
  })

  it('never asks to try again on its way out', async () => {
    const seen: string[] = []
    const { user } = await tooLate()
    const watch = new MutationObserver(() => {
      seen.push(...screen.queryAllByRole('alert').map((one) => one.textContent))
    })
    watch.observe(document.body, { childList: true, subtree: true })
    await user.tab()
    await screen.findByRole('textbox', { name: WHY })
    watch.disconnect()
    expect(seen).toEqual([])
  })

  it('hears of it when its window gets the focus back, before it saves anything', async () => {
    const { sent } = await tooLate()
    comeBack()
    expect(await screen.findByRole('textbox', { name: WHY })).toHaveFocus()
    expect(sent('PATCH', `${LIST}/${ID}`)).toHaveLength(0)
  })

  it('keeps the words for the next visit, also when the tab that sent it forgot them', async () => {
    const { unmount, routes } = await tooLate()
    window.localStorage.clear()
    comeBack()
    await screen.findByRole('textbox', { name: WHY })
    expect(keptAnswer(ID, 'help')?.text).toBe(typed)
    unmount()

    openPage({ routes })
    expect(await screen.findByRole('textbox', { name: WHY })).toHaveValue(typed)
    // Nothing went away here, so the focus stays where the person is.
    expect(document.body).toHaveFocus()
  })

  it('closes the question that is open over it, and sends nothing', async () => {
    const { user, sent } = await tooLate()
    await user.click(screen.getByRole('button', { name: 'Send my report' }))
    const words = await screen.findByRole('textbox', { name: WHY })
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(words).toHaveFocus()
    })
    expect(sent('POST', `${LIST}/${ID}/send`)).toHaveLength(0)
    expect(screen.queryByText('Report sent.')).not.toBeInTheDocument()
  })

  it('with nothing typed here, it is the sent report and nothing more', async () => {
    const { user, other } = open()
    await user.click(await screen.findByRole('textbox', { name: QUESTIONS.help }))
    other.save('help', 'The words that were sent.')
    other.send()
    comeBack()
    expect(await screen.findByText(SENT)).toBeInTheDocument()
    expect(screen.getByText('The words that were sent.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    // The box that had the focus is gone: it is on the report's title.
    expect(screen.getByRole('heading', { level: 2, name: /This week/ })).toHaveFocus()
  })

  it('a save that fails once the page is left says where to copy them', async () => {
    const { unmount } = await tooLate()
    unmount()
    renderWithProviders(<p>Another page</p>)
    expect(await screen.findByText(`"${QUESTIONS.help}" wasn't saved`)).toBeInTheDocument()
    expect(
      screen.getByText(
        'This report is already sent. Your words are kept in this browser. Open Weekly report to copy them.',
      ),
    ).toBeInTheDocument()
    expect(keptAnswer(ID, 'help')?.text).toBe(typed)
  })
})
