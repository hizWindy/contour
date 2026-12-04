/**
 * The rules behind Today's rows (PLAN-V22 T2-2, choices 6 and 8), in plain code with no screen, so
 * each can be tested on its own:
 *
 * - **The parts,** the most urgent first: tasks, then "Jump on this now" (PLAN-V30 T2-3: the big
 *   moves Core Signal saw at my companies, sent with Today's answer but never one of its `parts`,
 *   shown while there is one), meetings, the pre-reads sent to me (PLAN-V23 T2-4), calls, deals. A
 *   person sees only the parts the server lists for them (`parts`). Then the website's own part,
 *   "Worth a call this month" (PLAN-V29 T4-2): my top 5 picks from My accounts, for the Research
 *   tick, read apart from Today's answer, so it is never one of its `parts`.
 * - **The Deals part** (PLAN-V29 T5-6, choice 37): each deal's top check and one action first,
 *   red first (`deal_steps`), then the deals that need a nudge. A deal with a line of its own
 *   isn't nudged as well (TBC): a deal whose close date passed is both.
 * - **The tasks' groups:** overdue, today's, then the next 7 days' (folded). Inside a group the
 *   server's order stays.
 * - **J and K** move through every row on screen, in the page's order. The folded group's rows
 *   count only while it is open.
 * - **A row's company,** for L (log a call) and for the voice bar's `on_page` (choice 8).
 */
import type {
  AccountPick,
  AccountReason,
  AccountReasonKind,
  AssistantOnPage,
  Schemas,
  Today,
  TodayCompany,
  TodayDeal,
  TodayDealStep,
  TodayMeeting,
  TodayMove,
  TodayPart,
  TodayTask,
} from '@/api/types'
import { melbourneDate } from '@/lib/format'
import { appPath } from '@/lib/safe-href'

/** A pre-read sent to me (PLAN-V23 T2-3), with or without a HubSpot user. */
export type TodayPreRead = Schemas['TodayPreRead']

export type CallsTab = 'to_confirm' | 'needs_look'

export type TodayRow =
  | { kind: 'task'; id: string; task: TodayTask }
  | { kind: 'meeting'; id: string; meeting: TodayMeeting }
  | { kind: 'pre_read'; id: string; preRead: TodayPreRead }
  | { kind: 'calls'; id: string; tab: CallsTab; count: number }
  | { kind: 'step'; id: string; step: TodayDealStep }
  | { kind: 'deal'; id: string; deal: TodayDeal }
  | { kind: 'pick'; id: string; pick: AccountPick }
  | { kind: 'move'; id: string; move: TodayMove }

export const TASK_ORDER: readonly TodayTask['group'][] = ['overdue', 'today', 'soon']

export function taskRowId(task: Pick<TodayTask, 'id'>): string {
  return `task:${task.id}`
}

/** A meeting's id: HubSpot's, or its pre-read's for one typed in. */
export function meetingRowId(meeting: TodayMeeting): string {
  return `meeting:${meeting.id ?? meeting.form?.id ?? `${meeting.company.key}@${meeting.starts_at}`}`
}

export function preReadRowId(preRead: Pick<TodayPreRead, 'form_id'>): string {
  return `pre-read:${preRead.form_id}`
}

/** The pre-reads sent to me: none from a server that doesn't send them yet. */
export function preReadsOf(today: Pick<Today, 'pre_reads'>): readonly TodayPreRead[] {
  return today.pre_reads ?? []
}

export function callsRowId(tab: CallsTab): string {
  return `calls:${tab}`
}

export function dealRowId(deal: Pick<TodayDeal, 'id'>): string {
  return `deal:${deal.id}`
}

export function pickRowId(pick: Pick<AccountPick, 'hubspot_id'>): string {
  return `pick:${pick.hubspot_id}`
}

export function stepRowId(step: Pick<TodayDealStep, 'id'>): string {
  return `step:${step.id}`
}

/** One saved change can hold several moves (a new leader and a jump): its id and the move's kind. */
export function moveRowId(move: Pick<TodayMove, 'id' | 'kind'>): string {
  return `move:${String(move.id)}:${move.kind}`
}

/** Jump on this now (PLAN-V30 T2-3): none from a server that doesn't send them yet. */
export function movesOf(today: Pick<Today, 'moves'>): readonly TodayMove[] {
  return today.moves ?? []
}

/** A move's kind as My accounts shows it, so its icon is the same in both places. */
const MOVE_REASON_KIND: Readonly<Record<TodayMove['kind'], AccountReasonKind>> = {
  headcount_jump: 'growth',
  new_leader: 'leader',
  new_office: 'office',
  capital_raise: 'growth',
}

const JUMP_PREFIX = /^jump on this now:\s*/i

/**
 * A move as a reason line, the way My accounts shows it: "A new COO", from Core Signal, on its
 * day. The part's title already says "Jump on this now", so each line doesn't again.
 */
export function moveReason(move: TodayMove): AccountReason {
  const said = move.words.replace(JUMP_PREFIX, '').trim()
  return {
    kind: MOVE_REASON_KIND[move.kind],
    text: said ? `${said.charAt(0).toUpperCase()}${said.slice(1)}` : move.words,
    day: move.on ?? melbourneDate(move.found_at),
    source: 'Core Signal',
    url: null,
    jump: true,
  }
}

/** A company's page, by its HubSpot id. */
export function companyHref(key: string): string {
  return `/companies/${encodeURIComponent(key)}`
}

/** A deal's page on the Deals tab, in my deals' list. */
export function dealHref(dealId: string): string {
  return `/deals/${encodeURIComponent(dealId)}`
}

/** The company's page: its HubSpot record, else its project's own page (a lead's card). */
export function moveHref(move: Pick<TodayMove, 'hubspot_id' | 'link'>): string | null {
  if (move.hubspot_id) return companyHref(move.hubspot_id)
  // Only a page of this app: a path, never another site (`//host` or `/\host` too).
  return appPath(move.link)
}

/** My deals' top checks and one action each: none from a server that doesn't send them yet. */
export function dealStepsOf(today: Pick<Today, 'deal_steps'>): readonly TodayDealStep[] {
  return today.deal_steps ?? []
}

/** The deals that need a nudge, but those with a line of their own above them (TBC). */
export function nudgesOf(today: Pick<Today, 'deals' | 'deal_steps'>): readonly TodayDeal[] {
  const lined = new Set(dealStepsOf(today).map((step) => step.id))
  return today.deals.filter((deal) => !lined.has(deal.id))
}

/** True when this person sees the part. */
export function sees(today: Pick<Today, 'parts'>, part: TodayPart): boolean {
  return today.parts.includes(part)
}

/** The tasks in their groups, in order. Empty groups are left out. */
export function taskGroups(
  tasks: readonly TodayTask[],
): { group: TodayTask['group']; tasks: TodayTask[] }[] {
  return TASK_ORDER.map((group) => ({
    group,
    tasks: tasks.filter((task) => task.group === group),
  })).filter((one) => one.tasks.length > 0)
}

/** The calls part's rows: each kind of work waiting, only when there is some. */
export function callsRows(today: Pick<Today, 'calls'>): Extract<TodayRow, { kind: 'calls' }>[] {
  const tabs: [CallsTab, number][] = [
    ['to_confirm', today.calls.to_confirm],
    ['needs_look', today.calls.needs_look],
  ]
  return tabs
    .filter(([, count]) => count > 0)
    .map(([tab, count]) => ({ kind: 'calls', id: callsRowId(tab), tab, count }))
}

/**
 * Every row on screen, in the page's order: what J and K move through. `picks` are the website's
 * "Worth a call this month", last.
 */
export function rowsOf(
  today: Today,
  { soonOpen, picks = [] }: { soonOpen: boolean; picks?: readonly AccountPick[] },
): TodayRow[] {
  const rows: TodayRow[] = []
  if (sees(today, 'tasks')) {
    for (const { group, tasks } of taskGroups(today.tasks)) {
      if (group === 'soon' && !soonOpen) continue
      for (const task of tasks) rows.push({ kind: 'task', id: taskRowId(task), task })
    }
  }
  for (const move of movesOf(today)) rows.push({ kind: 'move', id: moveRowId(move), move })
  if (sees(today, 'meetings')) {
    for (const meeting of today.meetings) {
      rows.push({ kind: 'meeting', id: meetingRowId(meeting), meeting })
    }
  }
  if (sees(today, 'pre_reads')) {
    for (const preRead of preReadsOf(today)) {
      rows.push({ kind: 'pre_read', id: preReadRowId(preRead), preRead })
    }
  }
  if (sees(today, 'calls')) rows.push(...callsRows(today))
  if (sees(today, 'deals')) {
    for (const step of dealStepsOf(today)) rows.push({ kind: 'step', id: stepRowId(step), step })
    for (const deal of nudgesOf(today)) rows.push({ kind: 'deal', id: dealRowId(deal), deal })
  }
  for (const pick of picks) rows.push({ kind: 'pick', id: pickRowId(pick), pick })
  return rows
}

/**
 * Home's "Needs you today" (PLAN-V31 choice 25): Today's first `count` rows, in Today's order, with
 * Core Signal's newest big move among them when there is one. The server sends the moves newest
 * first, and they come right after the tasks, so a move is left out only when the tasks fill the
 * rows: then the last of them gives its place to the newest move. The next 7 days' tasks stay
 * folded, as Today opens, and the companies worth a call (Today's own part, read apart) stay out.
 */
export function topOfToday(today: Today, count = 3): TodayRow[] {
  const rows = rowsOf(today, { soonOpen: false })
  const top = rows.slice(0, count)
  const newest = movesOf(today)[0]
  if (!newest || count < 1) return top
  const id = moveRowId(newest)
  if (top.some((row) => row.id === id)) return top
  return [...top.slice(0, count - 1), { kind: 'move', id, move: newest }]
}

/**
 * Nothing due at all: every part this person sees is empty, and the tasks could be read. When they
 * couldn't, the day isn't known to be empty, and the parts say why.
 */
export function nothingToday(today: Today): boolean {
  const tasksKnown = today.tasks_state === 'ok' && today.tasks_sentence === null
  return (
    (!sees(today, 'tasks') || (tasksKnown && today.tasks.length === 0)) &&
    (!sees(today, 'meetings') || today.meetings.length === 0) &&
    (!sees(today, 'pre_reads') || preReadsOf(today).length === 0) &&
    (!sees(today, 'calls') || today.calls.to_confirm + today.calls.needs_look === 0) &&
    (!sees(today, 'deals') || (today.deals.length === 0 && dealStepsOf(today).length === 0))
  )
}

/** A row's company, when it has one: for L and for the voice bar. */
export function companyOf(row: TodayRow | undefined): TodayCompany | null {
  if (!row) return null
  switch (row.kind) {
    case 'task':
      return row.task.company
    case 'meeting':
      return row.meeting.company
    case 'pre_read':
      return row.preRead.company
    case 'step':
      return row.step.company
    case 'deal':
      return row.deal.company
    case 'pick':
      return { key: row.pick.hubspot_id, name: row.pick.company }
    case 'move':
      // A lead that isn't in HubSpot has no company to log a call with.
      return row.move.hubspot_id ? { key: row.move.hubspot_id, name: row.move.name } : null
    case 'calls':
      return null
  }
}

/** What a row puts on screen for the voice bar (choice 8): its company, and its meeting. */
export function onPageOfRow(row: TodayRow | undefined): AssistantOnPage | null {
  const company = companyOf(row)
  if (!row || !company) return null
  if (row.kind === 'meeting') {
    const { id, form } = row.meeting
    return {
      company_key: company.key,
      ...(id ? { meeting_id: id } : {}),
      ...(form ? { form_id: form.id } : {}),
    }
  }
  if (row.kind === 'pre_read') return { company_key: company.key, form_id: row.preRead.form_id }
  return { company_key: company.key }
}

/** The row after this one, or the one before it when it is the last: where the focus goes next. */
export function nextRowId(ids: readonly string[], id: string): string | null {
  const index = ids.indexOf(id)
  if (index === -1) return null
  return ids[index + 1] ?? ids[index - 1] ?? null
}
