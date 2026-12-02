/**
 * A dashboard row and its buttons (PLAN-V30 T4-1 to T4-3, choices 5, 24 and 25), as the shared "Do
 * next" list shows them, each mapped to a flow the website already has. The server sends only the
 * buttons this person may use (`apps/dashboards/actions.py`). A button that would open a page this
 * person can't open is left out here too.
 *
 * | Button             | Where it goes                                                          |
 * | ------------------ | ---------------------------------------------------------------------- |
 * | Draft a follow-up  | the Assistant's task card, drafted with no AI (`drafts.ts`)            |
 * | Draft a nudge      | the same card: a call to nudge the client about the deal               |
 * | Send the proposal  | the same card: an email task to send the proposal the client asked for |
 * | Set a reminder     | the same card, with the server's reminder                              |
 * | Hand over to Ops   | the same card, with the server's reminder for the won deal             |
 * | Draft the pre-read | the pre-read's page: its draft, else one started (Meetings' "Draft it") |
 * | Call now           | the company's page with call prep open                                 |
 * | Open a deal        | the deal on the Deals tab, else the company in HubSpot (a new tab)     |
 * | Move the date      | the deal on the Deals tab, where its close date is moved in HubSpot    |
 *
 * **A deal's row** (Sales) is named by its deal, and its company is named too unless the deal's
 * name already says it. The name opens the deal on the Deals tab while it is open, else its
 * company.
 *
 * **A company not in HubSpot yet** (a lead the Lead Finder found, on the Overview's big move) has
 * no HubSpot id: its name opens its own page here (`company.link`, like `/leads/<id>`), and it has
 * no Call now, since call prep needs a HubSpot company.
 *
 * **AI drafts a pre-read**, so a button that starts one says so, as Meetings' "Draft it" does:
 * "Draft the pre-read" with Meetings' own words, and "Draft all 4" with `PRE_READS_NOTE`.
 *
 * Nothing is sent on its own: each card or page has its own check and send. Pure code, tested
 * without a page (`actions.test.ts`); the clicks themselves are `use-row-actions.ts`.
 */
import type {
  AccountReason,
  AccountReasonKind,
  DashboardFunnel,
  DashboardFunnelStep,
  DashboardRow,
  DashboardScope,
} from '@/api/types'
import { preReadHref } from '@/apps/companies/meetings/params'
import { DRAFT_IT_NOTE } from '@/apps/companies/meetings/words'
import type { DoNextAction, DoNextGroup, DoNextItem, DoNextKind } from '@/components/dashboards'
import { melbourneDate } from '@/lib/format'
import { appPath, safeHref } from '@/lib/safe-href'
import { CORE_SIGNAL, firstOf, kindTitle, PRE_READS_NOTE, stoppedTitle } from './words'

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
  draft_nudge: 'draft',
  send_proposal: 'draft',
  set_reminder: 'remind',
  hand_over: 'remind',
  call_now: 'call',
  open_deal: 'deal',
  move_date: 'open',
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
      // Call prep is a HubSpot company's: a company not in HubSpot yet has none.
      return access.companies && row.company.hubspot_id
        ? { href: prepHref(row.company.hubspot_id), external: false }
        : 'left out'
    case 'open_deal': {
      if (row.deal_id && access.deals) return { href: dealHref(row.deal_id), external: false }
      // No deal yet: one is opened in HubSpot, on the company's page there.
      const there = access.hubspot ? safeHref(row.company.hubspot_url) : null
      return there ? { href: there, external: true } : 'left out'
    }
    case 'move_date':
      // The close date is moved on the deal's page (PLAN-V29 T5-5), which sends it to HubSpot.
      return row.deal_id && access.deals
        ? { href: dealHref(row.deal_id), external: false }
        : 'left out'
    case 'draft_pre_read':
      // A draft already there opens; else the page starts one, then opens it.
      return row.form_id ? { href: preReadHref(row.form_id), external: false } : null
    case 'set_reminder':
    case 'hand_over':
    case 'draft_follow_up':
    case 'draft_nudge':
    case 'send_proposal':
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
    // A task the server didn't word can't be drafted.
    const task = action.action === 'set_reminder' || action.action === 'hand_over'
    if (task && action.reminder === null) return []
    const place = placeOf(row, action.action, access)
    if (place === 'left out') return []
    // One that starts a pre-read says AI drafts it; one that opens a draft is a plain link.
    const drafts = action.action === 'draft_pre_read' && place === null
    return [
      {
        key: action.action,
        label: action.label,
        kind: KINDS[action.action],
        busy: busy === busyKey(row, action.action),
        href: place?.href ?? null,
        external: place?.external ?? false,
        ...(drafts ? { note: DRAFT_IT_NOTE } : {}),
      },
    ]
  })
}

/**
 * Where a row's name goes: an open deal on the Deals tab; a company's own page here when the
 * server names one (`link`: a lead not in HubSpot yet); else the company's page, if allowed. A
 * company with neither goes nowhere, never to the Companies list.
 */
function nameHref(row: DashboardRow, access: RowAccess): string | null {
  // A won deal is closed in HubSpot, so the Deals tab doesn't open it: its company does.
  if (row.deal && row.deal_id && row.kind !== 'won_deal' && access.deals) {
    return dealHref(row.deal_id)
  }
  const own = appPath(row.company.link)
  if (own !== null) return own
  return row.company.hubspot_id && access.companies ? companyHref(row.company.hubspot_id) : null
}

/**
 * A row's small facts: a deal's company (unless its name says it), and whose it is on the whole
 * team's list. On Just me, or one rep's list, they are all the same person's.
 */
function factsOf(row: DashboardRow, owners: boolean): string[] {
  const facts: string[] = []
  const company = row.company.name
  if (row.deal && !row.deal.name.toLocaleLowerCase().includes(company.toLocaleLowerCase())) {
    facts.push(company)
  }
  if (owners && row.owner) facts.push(row.owner)
  return facts
}

/** "Jump on this now: " before a big move's words. Its group's title says it once. */
const JUMP_START = /^jump on this now(?::\s*|$)/i
/** ". Found by Core Signal on 27 Nov." after them: the source and the day go under the words. */
const FOUND_END = /\.\s*found by core signal on [^.]*\.?$/i
/** A move's icon, as My accounts and Today give it; a jump in headcount or a raise is growth. */
const MOVE_KINDS: readonly (readonly [RegExp, AccountReasonKind])[] = [
  [/^a new office\b/i, 'office'],
  [/^a new\b/i, 'leader'],
]

/**
 * The Overview's big move (`big_move`, choice 15) as Today and My accounts say a move: "A new COO",
 * with its icon, then "Core Signal" and the day it was found. The server sends one line, "Jump on
 * this now: a new COO. Found by Core Signal on 27 Nov.", so the words and the icon come from it
 * (the server's own patterns, `core/coresignal/moves.py`). Null for another row, or for a line in
 * other words: the row then shows the server's line as it is.
 */
export function moveReasonOf(
  row: Pick<DashboardRow, 'kind' | 'line' | 'at'>,
): AccountReason | null {
  if (row.kind !== 'big_move') return null
  const line = row.line.trim()
  if (!FOUND_END.test(line)) return null
  const said = line.replace(FOUND_END, '').replace(JUMP_START, '').trim()
  if (!said) return null
  return {
    kind: MOVE_KINDS.find(([words]) => words.test(said))?.[1] ?? 'growth',
    text: `${said.charAt(0).toUpperCase()}${said.slice(1)}`,
    day: (row.at && melbourneDate(row.at)) || null,
    source: CORE_SIGNAL,
    url: null,
    jump: true,
  }
}

/** One row of the list: the company or the deal, why it is here, whose it is, and its buttons. */
export function itemOf(
  row: DashboardRow,
  access: RowAccess,
  scope: DashboardScope,
  busy: string | null = null,
  owners = scope === 'team',
): DoNextItem {
  return {
    key: row.key,
    name: row.deal?.name ?? row.company.name,
    href: nameHref(row, access),
    why: row.line,
    facts: factsOf(row, owners),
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

/**
 * The Overview's Needs you today: one group for each dashboard, in the server's order, titled by
 * the dashboard. Each holds that dashboard's most urgent row, so no count shows beside it.
 */
export function moduleGroups(
  rows: readonly DashboardRow[],
  titleOf: (module: string) => string,
  access: RowAccess,
  scope: DashboardScope,
  busy: string | null = null,
): DoNextGroup[] {
  const groups = new Map<string, DoNextGroup>()
  for (const row of rows) {
    const module = row.module ?? row.kind
    const group = groups.get(module) ?? {
      key: `module:${module}`,
      title: row.module ? titleOf(row.module) : kindTitle(row.kind),
      items: [],
      count: false,
    }
    group.items.push(itemOf(row, access, scope, busy))
    groups.set(module, group)
  }
  return [...groups.values()]
}

/** A chart's click list, as the server sends it, and the words over it. */
export interface PickedList {
  key: string
  title: string
  rows: readonly DashboardRow[]
  /** How many in all: the list holds the first 25 at most. */
  total: number
  /** A line over the rows, before the one that says the list is cut. */
  note?: string | null
  /** The words when the list is cut. Default: "The 25 most urgent of 40." */
  cut?: (shown: number, total: number) => string
  /** Whose each row is, on the whole team's list (the default). Off for one rep's list. */
  owners?: boolean
}

/**
 * A chart's click list as one group: the rows behind a picked bar or line, with the full count,
 * and a line when only the first are listed.
 */
export function listGroup(
  list: PickedList,
  access: RowAccess,
  scope: DashboardScope,
  busy: string | null = null,
): DoNextGroup {
  const cutWords = list.cut ?? firstOf
  const cut = list.total > list.rows.length ? cutWords(list.rows.length, list.total) : null
  const said = [list.note, cut].filter((line): line is string => Boolean(line))
  return {
    key: list.key,
    title: list.title,
    items: list.rows.map((row) =>
      itemOf(row, access, scope, busy, (list.owners ?? true) && scope === 'team'),
    ),
    total: list.total,
    note: said.length > 0 ? said.join(' ') : null,
  }
}

/** The rows of a step whose main button is `action`: what "Draft all" drafts. */
export function draftRowsOf(step: DashboardFunnelStep, action: RowActionKey): DashboardRow[] {
  return step.rows.filter((row) => row.actions[0]?.action === action)
}

/**
 * Who stopped at a funnel step, as one group: its full count, a line when only the first are
 * listed, and "Draft all" when it is the biggest drop and its rows draft something. For pre-reads
 * it says that AI drafts each one (`PRE_READS_NOTE`); follow-ups are drafted with no AI.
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
    ...listGroup(
      {
        key: `step:${step.key}`,
        title: stoppedTitle(step.key, step.label),
        rows: step.rows,
        total: step.rows_total,
      },
      access,
      scope,
      busy,
    ),
    bulk:
      draftAll && draftRowsOf(step, draftAll.action).length > 0
        ? {
            key: DRAFT_ALL,
            label: draftAll.label,
            kind: 'draft',
            busy: busy === DRAFT_ALL,
            ...(draftAll.action === 'draft_pre_read' ? { note: PRE_READS_NOTE } : {}),
          }
        : null,
  }
}
