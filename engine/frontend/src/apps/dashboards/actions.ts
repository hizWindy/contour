/**
 * A dashboard row and its buttons (PLAN-V30 T4-1, choices 5 and 24), as the shared "Do next" list
 * shows them, each mapped to a flow the website already has. The server sends only the buttons this
 * person may use (`apps/dashboards/actions.py`). A button that would open a page this person can't
 * open is left out here too.
 *
 * | Button             | Where it goes                                                          |
 * | ------------------ | ---------------------------------------------------------------------- |
 * | Draft a follow-up  | the Assistant's task card, drafted with no AI (`drafts.ts`)            |
 * | Set a reminder     | the Assistant's task card, with the server's reminder                  |
 * | Draft the pre-read | the pre-read's page: its draft, else one started (Meetings' "Draft it") |
 * | Call now           | the company's page with call prep open                                 |
 * | Open a deal        | the deal on the Deals tab, else the company in HubSpot (a new tab)     |
 *
 * Nothing is sent on its own: each card or page has its own check and send. Pure code, tested
 * without a page (`actions.test.ts`); the clicks themselves are `use-row-actions.ts`.
 */
import type {
  DashboardFunnel,
  DashboardFunnelStep,
  DashboardRow,
  DashboardScope,
} from '@/api/types'
import { preReadHref } from '@/apps/companies/meetings/params'
import type { DoNextAction, DoNextGroup, DoNextItem, DoNextKind } from '@/components/dashboards'
import { safeHref } from '@/lib/safe-href'
import { firstOf, kindTitle, stoppedTitle } from './words'

export type RowActionKey = DashboardRow['actions'][number]['action']

/** What this person may open, beyond what the server already left out. */
export interface RowAccess {
  /** A company's page and its call prep (the Companies tick). */
  companies: boolean
  /** A deal on the Deals tab (the Deals tick). */
  deals: boolean
  /** HubSpot itself: not for someone marked "No HubSpot user" (PLAN-V23 T3-4). */
  hubspot: boolean
}

/** Each button's icon, by what it does. */
const KINDS: Readonly<Record<RowActionKey, DoNextKind>> = {
  draft_follow_up: 'draft',
  draft_pre_read: 'draft',
  set_reminder: 'remind',
  call_now: 'call',
  open_deal: 'deal',
}

/** A company's own page. */
export function companyHref(hubspotId: string): string {
  return `/companies/${encodeURIComponent(hubspotId)}`
}

/** A company's page with its call prep open (`company-page.tsx` reads `prep`). */
export function prepHref(hubspotId: string): string {
  return `${companyHref(hubspotId)}?prep=1`
}

/** A deal's page on the Deals tab. */
export function dealHref(dealId: string): string {
  return `/deals/${encodeURIComponent(dealId)}`
}

/** The busy mark of one button: "follow_up:301:draft_pre_read". */
export function busyKey(row: Pick<DashboardRow, 'key'>, action: RowActionKey): string {
  return `${row.key}:${action}`
}

/** The group button's busy mark. */
export const DRAFT_ALL = 'draft_all'

/** Where a button that only opens a page goes, or null for one the page does itself. */
function placeOf(
  row: DashboardRow,
  action: RowActionKey,
  access: RowAccess,
): { href: string; external: boolean } | null | 'left out' {
  switch (action) {
    case 'call_now':
      return access.companies
        ? { href: prepHref(row.company.hubspot_id), external: false }
        : 'left out'
    case 'open_deal': {
      if (row.deal_id && access.deals) return { href: dealHref(row.deal_id), external: false }
      // No deal yet: one is opened in HubSpot, on the company's page there.
      const there = access.hubspot ? safeHref(row.company.hubspot_url) : null
      return there ? { href: there, external: true } : 'left out'
    }
    case 'draft_pre_read':
      // A draft already there opens; else the page starts one, then opens it.
      return row.form_id ? { href: preReadHref(row.form_id), external: false } : null
    case 'set_reminder':
    case 'draft_follow_up':
      return null
  }
}

/** A row's buttons, the main one first, as the list shows them. */
export function actionsOf(
  row: DashboardRow,
  access: RowAccess,
  busy: string | null = null,
): DoNextAction[] {
  return row.actions.flatMap((action) => {
    if (action.action === 'set_reminder' && action.reminder === null) return []
    const place = placeOf(row, action.action, access)
    if (place === 'left out') return []
    return [
      {
        key: action.action,
        label: action.label,
        kind: KINDS[action.action],
        busy: busy === busyKey(row, action.action),
        href: place?.href ?? null,
        external: place?.external ?? false,
      },
    ]
  })
}

/** One row of the list: the company, why it is here, whose it is, and its buttons. */
export function itemOf(
  row: DashboardRow,
  access: RowAccess,
  scope: DashboardScope,
  busy: string | null = null,
): DoNextItem {
  return {
    key: row.key,
    name: row.company.name,
    href: access.companies ? companyHref(row.company.hubspot_id) : null,
    why: row.line,
    // Whose it is, on the whole team's list. On Just me they are all yours.
    facts: scope === 'team' && row.owner ? [row.owner] : [],
    actions: actionsOf(row, access, busy),
  }
}

/** Do next, grouped by why each row is there, the groups in the order their first row came. */
export function doNextGroups(
  rows: readonly DashboardRow[],
  access: RowAccess,
  scope: DashboardScope,
  busy: string | null = null,
): DoNextGroup[] {
  const groups = new Map<string, DoNextGroup>()
  for (const row of rows) {
    const group = groups.get(row.kind) ?? { key: row.kind, title: kindTitle(row.kind), items: [] }
    group.items.push(itemOf(row, access, scope, busy))
    groups.set(row.kind, group)
  }
  return [...groups.values()]
}

/** The rows of a step whose main button is `action`: what "Draft all" drafts. */
export function draftRowsOf(step: DashboardFunnelStep, action: RowActionKey): DashboardRow[] {
  return step.rows.filter((row) => row.actions[0]?.action === action)
}

/**
 * Who stopped at a funnel step, as one group: its full count, a line when only the first are
 * listed, and "Draft all" when it is the biggest drop and its rows draft something.
 */
export function stepGroup(
  funnel: DashboardFunnel,
  step: DashboardFunnelStep,
  access: RowAccess,
  scope: DashboardScope,
  busy: string | null = null,
): DoNextGroup {
  const draftAll = step.biggest_drop ? funnel.draft_all : null
  return {
    key: `step:${step.key}`,
    title: stoppedTitle(step.key, step.label),
    items: step.rows.map((row) => itemOf(row, access, scope, busy)),
    total: step.rows_total,
    note: step.rows_total > step.rows.length ? firstOf(step.rows.length, step.rows_total) : null,
    bulk:
      draftAll && draftRowsOf(step, draftAll.action).length > 0
        ? { key: DRAFT_ALL, label: draftAll.label, kind: 'draft', busy: busy === DRAFT_ALL }
        : null,
  }
}
