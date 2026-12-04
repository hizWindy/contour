/**
 * Each report's quick actions (`quick.ts`, PLAN-V31 choice 29, T4-2): BD has "Call the next lead"
 * (main) and "Draft all follow-ups"; Sales has "Nudge quiet deals" (main) and "Fix close dates",
 * which opens Deals filtered to overdue close dates; the Overview has none. One main, at most three,
 * and only what this person can do. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { DashboardOut } from '@/api/types'
import type { RowAccess } from './actions'
import {
  BD,
  FOLLOW_UP_ROW,
  FUNNEL,
  LATE_ROW,
  OPEN_ROW,
  OVERVIEW,
  PROPOSAL_ROW,
  QUIET_ROW,
  SALES,
  SALES_ME,
} from './fixtures'
import { lateDealsHref, quickActionsOf, quietRows, waitingRows } from './quick'

const ALL: RowAccess = { companies: true, callPrep: true, deals: true, hubspot: true }

const keys = (dashboard: DashboardOut, access = ALL) =>
  quickActionsOf(dashboard, access, 'team').map((action) => [action.key, action.main])

describe('the BD pipeline', () => {
  it('has Call the next lead (main), then Draft all follow-ups', () => {
    const [call, draft] = quickActionsOf(BD, ALL, 'team')
    expect(keys(BD)).toEqual([
      ['call_next_lead', true],
      ['draft_follow_ups', false],
    ])
    // Call prep for the lead waiting longest: Do next's first follow-up (the server's oldest call).
    expect(call?.button).toMatchObject({
      label: 'Call the next lead',
      kind: 'call',
      href: '/companies/302?prep=1',
      note: 'Opens call prep for Sample Logistics Pty Ltd, the lead waiting longest for a follow-up.',
    })
    expect(call?.drafts).toBeNull()
    // Every lead waiting the page holds: Do next's, then the Called step's, one a company.
    expect(draft?.button).toMatchObject({
      label: 'Draft all follow-ups',
      kind: 'draft',
      busy: false,
      note: 'Drafts 3 follow-ups in the Assistant, one card at a time. Nothing is sent on its own.',
    })
    expect(draft?.drafts?.kind).toBe('follow_up')
    expect(draft?.drafts?.rows.map((row) => row.company.name)).toEqual([
      'Sample Logistics Pty Ltd',
      'Northwind',
      'Sample Systems',
    ])
  })

  it('takes the waiting leads from Do next first, then the Called step', () => {
    const calledFirst: DashboardOut = {
      ...BD,
      do_next: [
        {
          ...FOLLOW_UP_ROW,
          key: 'follow_up:309',
          company: { ...FOLLOW_UP_ROW.company, hubspot_id: '309', name: 'Sample Ridge' },
        },
      ],
    }
    expect(waitingRows(calledFirst).map((row) => row.company.hubspot_id)).toEqual([
      '309',
      '302',
      '306',
      '307',
    ])
    expect(quickActionsOf(calledFirst, ALL, 'team')[0]?.button.href).toBe('/companies/309?prep=1')
  })

  it('leaves out Call the next lead without call prep: Draft all follow-ups is then the main one', () => {
    expect(keys(BD, { ...ALL, callPrep: false })).toEqual([['draft_follow_ups', true]])
    expect(keys(BD, { ...ALL, companies: false })).toEqual([['draft_follow_ups', true]])
  })

  it('has none when no lead is waiting, or when the rows have no draft button (a Viewer)', () => {
    const called = FUNNEL.steps.map((step) => ({ ...step, rows: [] }))
    const nobody: DashboardOut = {
      ...BD,
      do_next: BD.do_next.filter((row) => row.kind !== 'follow_up'),
      charts: [{ ...FUNNEL, steps: called }, ...BD.charts.slice(1)],
    }
    expect(quickActionsOf(nobody, ALL, 'team')).toEqual([])
    const looking: DashboardOut = {
      ...BD,
      do_next: BD.do_next.map((row) => ({ ...row, actions: [] })),
      charts: [
        {
          ...FUNNEL,
          steps: FUNNEL.steps.map((step) => ({
            ...step,
            rows: step.rows.map((row) => ({ ...row, actions: [] })),
          })),
        },
        ...BD.charts.slice(1),
      ],
    }
    expect(keys(looking, { ...ALL, callPrep: false })).toEqual([])
  })

  it('marks the drafts busy while drafts take turns', () => {
    expect(quickActionsOf(BD, ALL, 'team', true)[1]?.button.busy).toBe(true)
  })
})

describe('the Sales pipeline', () => {
  it('has Nudge quiet deals (main), then Fix close dates, which opens Deals filtered to overdue close dates', () => {
    const [nudge, fix] = quickActionsOf(SALES, ALL, 'team')
    expect(keys(SALES)).toEqual([
      ['nudge_quiet', true],
      ['fix_close_dates', false],
    ])
    expect(nudge?.button).toMatchObject({
      label: 'Nudge quiet deals',
      kind: 'draft',
      note: 'Drafts a nudge for 1 quiet deal in the Assistant, one card at a time. Nothing is sent on its own.',
    })
    expect(nudge?.drafts).toEqual({ kind: 'nudge', rows: [QUIET_ROW] })
    expect(fix?.button).toMatchObject({
      label: 'Fix close dates',
      href: '/deals?owner=everyone&flag=close_date_passed',
      external: false,
      note: 'Opens Deals, showing the deals whose close date has passed.',
    })
    // Just me: the Deals list's own default, my deals.
    expect(quickActionsOf(SALES_ME, ALL, 'me')[1]?.button.href).toBe(
      '/deals?flag=close_date_passed',
    )
    expect(lateDealsHref('team')).toBe('/deals?owner=everyone&flag=close_date_passed')
  })

  it('nudges each quiet deal the page holds once: Do next’s, then each stage’s', () => {
    const another = { ...QUIET_ROW, key: 'quiet_deal:d-909', deal_id: 'd-909' }
    const more: DashboardOut = {
      ...SALES,
      charts: SALES.charts.map((chart) =>
        chart.kind === 'stages'
          ? {
              ...chart,
              bars: chart.bars.map((bar) => ({ ...bar, rows: [...bar.rows, another, QUIET_ROW] })),
            }
          : chart,
      ),
    }
    expect(quietRows(more).map((row) => row.deal_id)).toEqual(['d-902', 'd-909'])
  })

  it('leaves out Fix close dates without the Deals tick, or with no deal overdue', () => {
    expect(keys(SALES, { ...ALL, deals: false })).toEqual([['nudge_quiet', true]])
    const onTime: DashboardOut = {
      ...SALES,
      do_next: [QUIET_ROW, PROPOSAL_ROW],
      charts: SALES.charts.map((chart) =>
        chart.kind === 'stages'
          ? {
              ...chart,
              bars: chart.bars.map((bar) => ({
                ...bar,
                rows: bar.rows.filter((row) => row !== LATE_ROW),
              })),
            }
          : chart,
      ),
    }
    expect(keys(onTime)).toEqual([['nudge_quiet', true]])
    // Only a late deal: Fix close dates is the main one.
    expect(keys({ ...onTime, do_next: [LATE_ROW, OPEN_ROW], charts: [] })).toEqual([
      ['fix_close_dates', true],
    ])
  })
})

describe('the Overview', () => {
  it('has no quick actions: its cards link into each report', () => {
    expect(quickActionsOf(OVERVIEW, ALL, 'team')).toEqual([])
  })
})
