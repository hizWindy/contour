/**
 * The rows of Home's "Needs you today" in plain data (PLAN-V31 T3-2, choice 25): where each kind
 * of row goes, as Today's own button goes, and what it says, in Today's words. Since PLAN-V33
 * T4-2 they are the top 3 of Next up's list (`next-up.test.ts`). Made-up names only: Sample
 * Logistics Pty Ltd, Vitera Pty Ltd, Northwind Pty Ltd, Northwind, Sam Sample.
 */
import { describe, expect, it } from 'vitest'
import { pick, THREE_PICKS } from '@/apps/research/test-accounts'
import { lineOf, needsYouLines } from './needs-you-lines'
import {
  amberStep,
  deal,
  meeting,
  move,
  SAMPLE,
  task,
  TEST_DAY,
  TEST_NOW,
  today,
} from './today/fixtures'
import type { TodayRow } from './today/rows'

const FORM_ID = '0f3c9a2e-1111-2222-3333-444444444444'
const LEAD = '/leads/44444444-4444-4444-8444-444444444444'

/** Where a row goes and what it says, for someone who may open Companies (or not). */
function line(row: TodayRow, canCompanies = true) {
  const said = lineOf(row, TEST_DAY, canCompanies)
  return said && { to: said.to, title: said.title, detail: said.detail.map((part) => part.text) }
}

describe('a row of Needs you today', () => {
  it('opens a task’s company, and says its company and when it is due', () => {
    expect(line({ kind: 'task', id: 'task:t1', task: task() })).toEqual({
      to: '/companies/201',
      title: 'Call Jo Sample about the quote',
      detail: ['Sample Logistics Pty Ltd', 'Overdue, due Tue 17 Nov'],
    })
    const said = lineOf({ kind: 'task', id: 'task:t1', task: task() }, TEST_DAY, true)
    expect(said?.heard).toBe('Call:')
    expect(said?.detail.at(-1)?.late).toBe(true)
  })

  it('opens Today for a task with no company, or for someone without Companies', () => {
    expect(line({ kind: 'task', id: 'task:t2', task: task({ company: null }) })?.to).toBe(
      '/assistant',
    )
    expect(line({ kind: 'task', id: 'task:t1', task: task() }, false)?.to).toBe('/assistant')
  })

  it('opens a meeting’s pre-read, or Today, where one is drafted', () => {
    const form = {
      id: FORM_ID,
      status: 'draft' as const,
      sent_at: null,
      sent_count: 0,
      sent_names: [],
    }
    expect(line({ kind: 'meeting', id: 'meeting:m1', meeting: meeting({ form }) })).toEqual({
      to: `/assistant/meetings/${FORM_ID}`,
      title: 'Vitera Pty Ltd',
      detail: ['Today, 10:00 am', 'Fitout catch-up'],
    })
    expect(
      line({
        kind: 'meeting',
        id: 'meeting:m1',
        meeting: meeting({ day: 'tomorrow', title: ' ' }),
      }),
    ).toEqual({ to: '/assistant', title: 'Vitera Pty Ltd', detail: ['Tomorrow, 10:00 am'] })
  })

  it('opens a pre-read sent to me, and says who sent it', () => {
    const preRead = {
      form_id: FORM_ID,
      company: SAMPLE,
      sent_by: 'Sam Sample',
      starts_at: '2026-11-20T10:00:00+11:00',
      title: 'Design review',
    }
    expect(line({ kind: 'pre_read', id: `pre-read:${FORM_ID}`, preRead })).toEqual({
      to: `/assistant/meetings/${FORM_ID}`,
      title: 'Sample Logistics Pty Ltd',
      detail: ['Pre-read for you', 'Sent by Sam Sample'],
    })
  })

  it('opens the calls on their tab of Call logs, a look needed in the status colour', () => {
    expect(line({ kind: 'calls', id: 'calls:to_confirm', tab: 'to_confirm', count: 3 })).toEqual({
      to: '/assistant/call-logs',
      title: '3 calls to confirm',
      detail: [],
    })
    const look = lineOf(
      { kind: 'calls', id: 'calls:needs_look', tab: 'needs_look', count: 1 },
      TEST_DAY,
      true,
    )
    expect(look?.title).toBe('1 needs a look')
    expect(look?.to).toBe('/assistant/call-logs?tab=needs-look')
    expect(look?.ink).toBe('text-review-ink')
  })

  it('opens a deal’s next step on the Deals tab, and a deal to nudge at its company', () => {
    expect(line({ kind: 'step', id: 'step:502', step: amberStep() })).toEqual({
      to: '/deals/502',
      title: 'Agree a next step and its date',
      detail: ['Vitera Pty Ltd', 'Vitera new office'],
    })
    expect(line({ kind: 'deal', id: 'deal:d1', deal: deal() })).toEqual({
      to: '/companies/201',
      title: 'Sample Logistics Pty Ltd',
      detail: ['Stage 2 fitout', 'Close date passed, 12 Nov'],
    })
  })

  it('opens a big move’s company, or the lead’s card, and says it with Core Signal and its day', () => {
    expect(line({ kind: 'move', id: 'move:41:new_leader', move: move() })).toEqual({
      to: '/companies/301',
      title: 'Northwind Pty Ltd',
      detail: ['Jump on this now: a new COO', 'Core Signal', '12 Nov 2026'],
    })
    const lead = move({ hubspot_id: null, link: LEAD })
    expect(line({ kind: 'move', id: 'move:41:new_leader', move: lead }, false)?.to).toBe(LEAD)
    // A HubSpot company for someone without Companies, or a link to another site: Today.
    expect(line({ kind: 'move', id: 'move:41:new_leader', move: move() }, false)?.to).toBe(
      '/assistant',
    )
    const away = move({ hubspot_id: null, link: 'https://example.com/leads/1' })
    expect(line({ kind: 'move', id: 'move:41:new_leader', move: away })?.to).toBe('/assistant')
  })

  it('opens a company worth a call, and says so with its strongest reason', () => {
    expect(line({ kind: 'pick', id: 'pick:9001', pick: pick() })).toEqual({
      to: '/companies/9001',
      title: 'Northwind',
      detail: ['Worth a call this month', 'A new chief executive started on 3 Nov.'],
    })
    expect(line({ kind: 'pick', id: 'pick:9001', pick: pick({ reasons: [] }) }, false)).toEqual({
      to: '/assistant',
      title: 'Northwind',
      detail: ['Worth a call this month'],
    })
  })

  it("is at most three for a day, in Next up's order", () => {
    const ids = (options = {}) =>
      needsYouLines(today(), TEST_DAY, true, { now: TEST_NOW, ...options }).map((one) => one.id)
    expect(ids()).toEqual(['task:t1', 'meeting:m1', 'task:t2'])
    expect(ids({ notNow: ['task:t1'] })).toEqual(['meeting:m1', 'task:t2', 'calls:to_confirm'])
    const quiet = today({ tasks: [], meetings: [], calls: { to_confirm: 0, needs_look: 0 } })
    expect(
      needsYouLines(quiet, TEST_DAY, true, { picks: THREE_PICKS }).map((one) => one.id),
    ).toEqual(['pick:9001'])
  })
})
