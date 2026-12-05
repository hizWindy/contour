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
 * - **Next up's list** (PLAN-V33 T4-2, choice 22): `nextUpList`, read by Today's Next up and
 *   "Then:" (`nextUpOf`), Home's "Needs you today" (`topOfToday`) and the phone Home's big number
 *   (`needsYouCount`), so the three never disagree. Not now is kept in `not-now-today.ts`.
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

// --- Next up (PLAN-V33 T4-2, choice 22) ------------------------------------------------------

/**
 * What an item of Next up's list is, in choice 22's order: an overdue task, a meeting that starts
 * within 2 hours, an Off track deal step, then a task due today, calls to confirm, a pre-read sent
 * to me, and the first company worth a call.
 */
export type NextUpKind =
  'overdue_task' | 'meeting' | 'off_track_step' | 'today_task' | 'calls' | 'pre_read' | 'company'

/**
 * An item's main button (choice 22): Log a call (a task or a company), Open the pre-read (a meeting
 * with one, or a pre-read sent to me), Draft the pre-read (a meeting with none), Open the deal (a
 * deal step) or Confirm (the calls to confirm). The screen still checks the person may take it, as
 * Today's own buttons do.
 */
export type NextUpAction = 'log_call' | 'open_pre_read' | 'draft_pre_read' | 'open_deal' | 'confirm'

/** What comes after the main button: Done (a task) or Not now (a meeting or a deal step). */
export type NextUpThen = 'done' | 'not_now'

/** One item of Next up's list. */
export interface NextUpItem {
  /** Its row's id on Today, like "task:t1": the id J and K, Not now and Undo use. */
  id: string
  kind: NextUpKind
  /** The row it is, as Today draws it, with its task, meeting, step, calls, pre-read or company. */
  row: TodayRow
  action: NextUpAction
  then: NextUpThen | null
  /** How many things it stands for: one for each call to confirm, and one for the rest. */
  count: number
  /** Put off with Not now: it is at the end of the list for the rest of the day. */
  notNow: boolean
}

/** A meeting is next up from 2 hours before it starts until it ends (choice 22, TBC). */
export const MEETING_SOON_MS = 2 * 60 * 60 * 1000

/** When something is due or starts, in ms, or null when the server's time can't be read. */
function timeOf(value: string | null): number | null {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : time
}

/**
 * True for a meeting that starts within 2 hours, or that started and hasn't ended yet. A meeting
 * that started with no end time is left out: it can't be told apart from one that ended.
 */
export function startsSoon(
  meeting: Pick<TodayMeeting, 'starts_at' | 'ends_at'>,
  now: Date,
): boolean {
  const starts = timeOf(meeting.starts_at)
  if (starts === null) return false
  const until = starts - now.getTime()
  if (until >= 0) return until <= MEETING_SOON_MS
  const ends = timeOf(meeting.ends_at)
  return ends !== null && ends > now.getTime()
}

/** Earliest first; a time that can't be read goes last. The sort keeps the server's order for ties. */
function byTime<T>(items: readonly T[], time: (item: T) => number | null): T[] {
  return [...items].sort((one, other) => {
    const a = time(one)
    const b = time(other)
    if (a === null || b === null) return a === null ? (b === null ? 0 : 1) : -1
    return a - b
  })
}

export interface NextUpOptions {
  /** My companies worth a call this month, best first (`GET /companies/accounts/picks`). */
  picks?: readonly AccountPick[]
  /** The ids put off with Not now today, in the order they were put off (`not-now-today.ts`). */
  notNow?: readonly string[]
  /** The moment the list is for: a meeting is next up from 2 hours before it starts. */
  now?: Date
}

type ItemOf = Omit<NextUpItem, 'notNow'>

function taskItem(task: TodayTask, kind: 'overdue_task' | 'today_task'): ItemOf {
  const id = taskRowId(task)
  return { id, kind, row: { kind: 'task', id, task }, action: 'log_call', then: 'done', count: 1 }
}

/**
 * Next up's list (choice 22), from Today's answer, with no AI: what Today's Next up shows first,
 * then "Then:", Home's "Needs you today" and the phone Home's big number. Only the parts this
 * person sees (`parts`), and the companies only for whoever reads the picks (the Research tick).
 *
 * 1. Overdue tasks, the most overdue first.
 * 2. Meetings that start within 2 hours (`startsSoon`), the soonest first.
 * 3. Off track deal steps (two flags or more), as the server orders them.
 * 4. Then (TBC at the look): tasks due today, the calls to confirm (one item that counts each
 *    call), the pre-reads sent to me, and the first company worth a call.
 *
 * An item put off with Not now goes to the end, after the rest, in the order it was put off. Undo
 * takes it off that list, so it is back in its place. Built from the fields Today's answer has now:
 * a new kind joins by adding its step here, in its place in the order.
 */
export function nextUpList(today: Today, options: NextUpOptions = {}): NextUpItem[] {
  const { picks = [], notNow = [], now = new Date() } = options
  const items: ItemOf[] = []
  const tasks = sees(today, 'tasks') ? today.tasks : []

  const overdue = tasks.filter((task) => task.group === 'overdue')
  for (const task of byTime(overdue, (one) => timeOf(one.due_at))) {
    items.push(taskItem(task, 'overdue_task'))
  }
  if (sees(today, 'meetings')) {
    const soon = today.meetings.filter((meeting) => startsSoon(meeting, now))
    for (const meeting of byTime(soon, (one) => timeOf(one.starts_at))) {
      const id = meetingRowId(meeting)
      items.push({
        id,
        kind: 'meeting',
        row: { kind: 'meeting', id, meeting },
        action: meeting.form ? 'open_pre_read' : 'draft_pre_read',
        then: 'not_now',
        count: 1,
      })
    }
  }
  if (sees(today, 'deals')) {
    for (const step of dealStepsOf(today).filter((one) => one.rating === 'red')) {
      const id = stepRowId(step)
      items.push({
        id,
        kind: 'off_track_step',
        row: { kind: 'step', id, step },
        action: 'open_deal',
        then: 'not_now',
        count: 1,
      })
    }
  }
  for (const task of tasks.filter((one) => one.group === 'today')) {
    items.push(taskItem(task, 'today_task'))
  }
  if (sees(today, 'calls') && today.calls.to_confirm > 0) {
    const id = callsRowId('to_confirm')
    const count = today.calls.to_confirm
    items.push({
      id,
      kind: 'calls',
      row: { kind: 'calls', id, tab: 'to_confirm', count },
      action: 'confirm',
      then: null,
      count,
    })
  }
  if (sees(today, 'pre_reads')) {
    for (const preRead of preReadsOf(today)) {
      const id = preReadRowId(preRead)
      items.push({
        id,
        kind: 'pre_read',
        row: { kind: 'pre_read', id, preRead },
        action: 'open_pre_read',
        then: null,
        count: 1,
      })
    }
  }
  const [first] = picks
  if (first) {
    const id = pickRowId(first)
    items.push({
      id,
      kind: 'company',
      row: { kind: 'pick', id, pick: first },
      action: 'log_call',
      then: null,
      count: 1,
    })
  }

  const later = new Set(notNow)
  const kept = items
    .filter((item) => !later.has(item.id))
    .map((item) => ({ ...item, notNow: false }))
  const putOff = notNow.flatMap((id) => {
    const item = items.find((one) => one.id === id)
    return item ? [{ ...item, notNow: true }] : []
  })
  return [...kept, ...putOff]
}

/**
 * How many things need me today, for the phone Home's big number (PLAN-V33 choice 31): Next up's
 * items without the company worth a call, each call to confirm counted.
 */
export function needsYouCount(items: readonly NextUpItem[]): number {
  return items.reduce((sum, item) => (item.kind === 'company' ? sum : sum + item.count), 0)
}

/** How many items "Then:" shows under Next up (choice 22). */
export const THEN_COUNT = 2

/** Next up (the list's first item) and "Then:" (the two after it), from Next up's list. */
export function nextUpOf(items: readonly NextUpItem[]): {
  next: NextUpItem | null
  then: NextUpItem[]
} {
  const [next = null, ...rest] = items
  return { next, then: rest.slice(0, THEN_COUNT) }
}

/**
 * Home's "Needs you today" (PLAN-V31 choice 25; PLAN-V33 T4-2): the first `count` items of Next
 * up's list, so Home never disagrees with Today (TBC at the look). Since PLAN-V33 it follows Next
 * up's order, not Today's rows': Core Signal's newest big move isn't kept among them any more
 * (Today's "Jump on this now" still shows it).
 */
export function topOfToday(
  today: Today,
  { count = 3, ...options }: NextUpOptions & { count?: number } = {},
): NextUpItem[] {
  return nextUpList(today, options).slice(0, Math.max(0, count))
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
