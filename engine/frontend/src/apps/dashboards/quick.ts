/**
 * Each report's quick actions (PLAN-V31 choice 29, T4-2): one main button and at most two others,
 * each a flow the website already has. Pure code, tested without a page (`quick.test.ts`); the row
 * of buttons is `quick-actions.tsx`, and the drafts' clicks are `use-row-actions.ts`.
 *
 * | Report   | Quick action              | What it does                                             |
 * | -------- | ------------------------- | -------------------------------------------------------- |
 * | BD       | Call the next lead (main) | call prep for the lead waiting longest for a follow-up   |
 * | BD       | Draft all follow-ups      | Draft all: each lead waiting, one card at a time         |
 * | Sales    | Nudge quiet deals (main)  | Draft all nudges: each quiet deal, one card at a time    |
 * | Sales    | Fix close dates           | Deals, showing the deals whose close date has passed     |
 * | Overview | none                      | its cards link into each report                          |
 *
 * - **Which rows.** The leads waiting for a follow-up are Do next's (the server's waiting list, the
 *   oldest call first), then the funnel's Called step's (up to 25), one a company. The quiet deals
 *   are Do next's, then each stage's (up to 25 each), one a deal.
 * - **Only what can be done.** A quick action with nothing to do, or one this person can't take,
 *   is left out: Call the next lead needs call prep (`components/next-step/`), a draft needs its
 *   button on the rows (the server sends only the buttons a person may use), and Fix close dates
 *   needs the Deals tick and a deal whose close date has passed. So a Viewer has none.
 * - **The first one shown is the main one** (Navy). The page turns it off while it has another
 *   main button: a picked step's "Draft all" (`quick-actions.tsx`).
 * - **Whose deals** Fix close dates opens: everyone's on Whole team, and the list's own default
 *   (yours) on Just me (TBC at Al-khair's look). Deals reads `flag` from the address (Part 5).
 */
import type {
  DashboardChart,
  DashboardFunnel,
  DashboardOut,
  DashboardRow,
  DashboardScope,
  DashboardStages,
} from '@/api/types'
import type { DoNextAction } from '@/components/dashboards'
import { placeOf } from '@/components/next-step/steps'
import { targetOf, type RowAccess, type RowActionKey } from './actions'
import {
  CALL_NEXT_LEAD,
  DRAFT_ALL_FOLLOW_UPS,
  FIX_CLOSE_DATES,
  FIX_CLOSE_DATES_NOTE,
  followUpsNote,
  nextLeadNote,
  NUDGE_QUIET_DEALS,
  nudgesNote,
} from './words'

export type QuickKey = 'call_next_lead' | 'draft_follow_ups' | 'nudge_quiet' | 'fix_close_dates'

/** What a quick action drafts, one card at a time. */
export type QuickDrafts = 'follow_up' | 'nudge'

export interface QuickAction {
  key: QuickKey
  /** Its button: the words, the icon, a link or not, and what it does beyond its name. */
  button: DoNextAction
  /** The first one shown: the screen's main button, unless the page has another just then. */
  main: boolean
  /** What it drafts, and the rows it drafts them for. Null for a link. */
  drafts: { kind: QuickDrafts; rows: readonly DashboardRow[] } | null
}

/** The Deals list, showing the deals whose close date has passed: `/deals?flag=...`. */
export function lateDealsHref(scope: DashboardScope): string {
  const params = new URLSearchParams()
  // Whole team is everyone's deals; Just me is the list's own default (yours), left out.
  if (scope === 'team') params.set('owner', 'everyone')
  params.set('flag', 'close_date_passed')
  return `/deals?${params.toString()}`
}

function isFunnel(chart: DashboardChart): chart is DashboardFunnel {
  return chart.kind === 'funnel'
}

function isStages(chart: DashboardChart): chart is DashboardStages {
  return chart.kind === 'stages'
}

/** The rows of a kind, in the order given, each company or deal once. */
function rowsOf(
  rows: readonly DashboardRow[],
  kind: DashboardRow['kind'],
  keyOf: (row: DashboardRow) => string,
): DashboardRow[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    const key = keyOf(row)
    if (row.kind !== kind || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const companyOf = (row: DashboardRow): string => row.company.hubspot_id || row.key
const dealOf = (row: DashboardRow): string => row.deal_id ?? row.key

/** The leads waiting for a follow-up the page holds: Do next's first, then the Called step's. */
export function waitingRows(dashboard: DashboardOut): DashboardRow[] {
  const funnel = dashboard.charts.find(isFunnel)
  const called = funnel?.steps.find((step) => step.key === 'called')?.rows ?? []
  return rowsOf([...dashboard.do_next, ...called], 'follow_up', companyOf)
}

/** Every deal the page holds: Do next's first, then each stage's. */
function dealRows(dashboard: DashboardOut): DashboardRow[] {
  const stages = dashboard.charts.find(isStages)
  return [...dashboard.do_next, ...(stages?.bars.flatMap((bar) => bar.rows) ?? [])]
}

/** The quiet deals the page holds. */
export function quietRows(dashboard: DashboardOut): DashboardRow[] {
  return rowsOf(dealRows(dashboard), 'quiet_deal', dealOf)
}

/** The rows with a button that drafts this. */
function draftable(rows: readonly DashboardRow[], action: RowActionKey): DashboardRow[] {
  return rows.filter((row) => row.actions.some((one) => one.action === action))
}

function bdActions(dashboard: DashboardOut, access: RowAccess, busy: boolean) {
  const waiting = waitingRows(dashboard)
  const found: Omit<QuickAction, 'main'>[] = []
  for (const row of waiting) {
    const place = placeOf('call_now', targetOf(row), access)
    if (!place) continue
    found.push({
      key: 'call_next_lead',
      button: {
        key: 'call_next_lead',
        label: CALL_NEXT_LEAD,
        kind: 'call',
        href: place.href,
        external: false,
        note: nextLeadNote(row.company.name),
      },
      drafts: null,
    })
    break
  }
  const follow = draftable(waiting, 'draft_follow_up')
  if (follow.length > 0) {
    found.push({
      key: 'draft_follow_ups',
      button: {
        key: 'draft_follow_ups',
        label: DRAFT_ALL_FOLLOW_UPS,
        kind: 'draft',
        busy,
        note: followUpsNote(follow.length),
      },
      drafts: { kind: 'follow_up', rows: follow },
    })
  }
  return found
}

function salesActions(
  dashboard: DashboardOut,
  access: RowAccess,
  scope: DashboardScope,
  busy: boolean,
) {
  const found: Omit<QuickAction, 'main'>[] = []
  const quiet = draftable(quietRows(dashboard), 'draft_nudge')
  if (quiet.length > 0) {
    found.push({
      key: 'nudge_quiet',
      button: {
        key: 'nudge_quiet',
        label: NUDGE_QUIET_DEALS,
        kind: 'draft',
        busy,
        note: nudgesNote(quiet.length),
      },
      drafts: { kind: 'nudge', rows: quiet },
    })
  }
  const late = dealRows(dashboard).some((row) => row.kind === 'late_deal')
  if (late && access.deals) {
    found.push({
      key: 'fix_close_dates',
      button: {
        key: 'fix_close_dates',
        label: FIX_CLOSE_DATES,
        kind: 'open',
        href: lateDealsHref(scope),
        external: false,
        note: FIX_CLOSE_DATES_NOTE,
      },
      drafts: null,
    })
  }
  return found
}

/**
 * A report's quick actions, the main one first: at most three, only those with something to do.
 * `busy`: drafts are taking turns, so the draft buttons wait.
 */
export function quickActionsOf(
  dashboard: DashboardOut,
  access: RowAccess,
  scope: DashboardScope,
  busy = false,
): QuickAction[] {
  const found =
    dashboard.key === 'bd'
      ? bdActions(dashboard, access, busy)
      : dashboard.key === 'sales'
        ? salesActions(dashboard, access, scope, busy)
        : []
  return found.slice(0, 3).map((action, index) => ({ ...action, main: index === 0 }))
}
