/**
 * The rules behind Today's tiles and rows (PLAN-V22 T2-2, choice 8; PLAN-V33 Part 4, choices 21 to
 * 27), in plain code with no screen, so each can be tested on its own:
 *
 * - **The tiles,** in their order on a laptop (choice 21): Next up, Your day, Tasks, Waiting on you,
 *   My week, and Worth a call this month. A person sees only the parts the server lists for them
 *   (`parts`): Your day needs the meetings, Tasks the tasks, and Waiting on you the calls, the deals
 *   or the pre-reads sent to me.
 * - **Your day:** today's meetings by time, and tomorrow's: shown under one or two of today's, else
 *   folded (`dayMeetings`, `showsTomorrow`; PLAN-V41 choice 8).
 * - **Tasks:** the tasks overdue or due today, the most overdue first, the top 3 shown (TBC).
 * - **Waiting on you:** the calls to confirm (and those that need a look), my deals' next steps and
 *   the pre-reads sent to me, each as one number with its link (`waitingRows`).
 * - **Worth a call this month** (choice 21): "Jump on this now" (PLAN-V30 T2-3: the big moves Core
 *   Signal saw at my companies, sent with Today's answer but never one of its `parts`), then my top
 *   5 from My accounts (PLAN-V29 T4-2, the Research tick, read apart from Today's answer), each
 *   company once (`worthRows`).
 * - **First calls** (PLAN-V35 T5-3, choice 34): who to call today, up to three, as the morning
 *   job saved them (`firstCallsOf`). None, or another day's: no tile at all.
 * - **J and K** move through every row on screen in the tiles' order (`rowsOf`): Next up's item
 *   first, then Your day's meetings (tomorrow's only while they show), the Tasks tile's, Waiting
 *   on you's, First calls' and Worth a call's. My week has no rows.
 * - **A row's company,** for L (log a call) and for the voice bar's `on_page` (choice 8).
 * - **Next up's list** (PLAN-V33 T4-2, choice 22): `nextUpList`, read by Today's Next up and
 *   "Then:" (`nextUpOf`), Home's "Needs you today" (`topOfToday`) and the phone Home's big number
 *   (`needsYouCount`), so the three never disagree. Not now is kept in `not-now-today.ts`.
 * - **Other projects' items** (PLAN-V35 T1-4, choice 7): what Finance, Ops, Calendar and the AI
 *   helpers add through the server's hook (`items`), each with its place. A `next_up` item joins
 *   Next up's list (`nextUpList` says where), and a `waiting` item is a row of Waiting on you.
 *   A `next_up` item that Next up's tile has no room for is a row there too (`itemsLeftOver`), so
 *   no item the server sends is ever off the page (PLAN-V35 T1-5).
 *   A project needs no change here: its item's words, link and button come with it.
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
  TodayItem,
  TodayPart,
  TodayTask,
} from '@/api/types'
import { preReadHref } from '@/apps/companies/meetings/params'
import { melbourneDate } from '@/lib/format'
import { appPath } from '@/lib/safe-href'
import { MEETINGS_PATH } from '../paths'
import { NOTHING_NEEDS_YOU, NOTHING_RIGHT_NOW } from './words'

/** A pre-read sent to me (PLAN-V23 T2-3), with or without a HubSpot user. */
export type TodayPreRead = Schemas['TodayPreRead']

export type CallsTab = 'to_confirm' | 'needs_look'

/** What a number in Waiting on you counts, besides the calls (choice 21). */
export type CountWhat = 'deal_steps' | 'pre_reads'

export type TodayRow =
  | { kind: 'task'; id: string; task: TodayTask }
  | { kind: 'meeting'; id: string; meeting: TodayMeeting }
  | { kind: 'pre_read'; id: string; preRead: TodayPreRead }
  | { kind: 'calls'; id: string; tab: CallsTab; count: number }
  | { kind: 'step'; id: string; step: TodayDealStep }
  | { kind: 'deal'; id: string; deal: TodayDeal }
  | { kind: 'pick'; id: string; pick: AccountPick }
  /** A big move, with the other moves at the same company (Worth a call has a row a company). */
  | { kind: 'move'; id: string; move: TodayMove; also?: readonly TodayMove[] }
  /** A number in Waiting on you, and the page that shows what it counts. */
  | { kind: 'count'; id: string; what: CountWhat; count: number; to: string }
  /** What another project added (PLAN-V35 T1-4): in Next up's list or in Waiting on you. */
  | { kind: 'item'; id: string; item: TodayItem }
  /** One of this morning's first calls (PLAN-V35 T5-3), with its place: 1 is the best call. */
  | { kind: 'first_call'; id: string; call: TodayFirstCall; place: number }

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

/** One of the morning's first calls (PLAN-V35 T5-3). */
export type TodayFirstCall = Schemas['TodayFirstCall']
/** The morning's first calls: who to call today, and who chose them. */
export type TodayFirstCalls = Schemas['TodayFirstCalls']

export function firstCallRowId(call: Pick<TodayFirstCall, 'company'>): string {
  return `first-call:${call.company.key}`
}

/**
 * This morning's first calls (PLAN-V35 T5-3, choice 34), or null for no tile at all: none were
 * picked (the server sends null), none are left, or they are another day's (a page left open past
 * midnight shows no stale list). `day` is today in Melbourne.
 */
export function firstCallsOf(
  today: Pick<Today, 'first_calls'>,
  day: string = melbourneDate(),
): TodayFirstCalls | null {
  const calls = today.first_calls ?? null
  return calls && calls.day === day && calls.picks.length > 0 ? calls : null
}

/** The first calls as rows, the best call first, each company once. */
export function firstCallRows(
  today: Pick<Today, 'first_calls'>,
  day?: string,
): Extract<TodayRow, { kind: 'first_call' }>[] {
  const seen = new Set<string>()
  const rows: Extract<TodayRow, { kind: 'first_call' }>[] = []
  for (const call of firstCallsOf(today, day)?.picks ?? []) {
    if (seen.has(call.company.key)) continue
    seen.add(call.company.key)
    rows.push({ kind: 'first_call', id: firstCallRowId(call), call, place: rows.length + 1 })
  }
  return rows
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

/**
 * An item's row id: the server's id ("finance:claims_to_approve"), the same at every read, after
 * "item:", so it can never be taken for a task's or a meeting's.
 */
export function itemRowId(item: Pick<TodayItem, 'id'>): string {
  return `item:${item.id}`
}

/**
 * What the other projects added (PLAN-V35 T1-4), in the server's order: none from a server that
 * doesn't send them yet. With `place`, only Next up's or only Waiting on you's.
 */
export function itemsOf(
  today: Pick<Today, 'items'>,
  place?: TodayItem['place'],
): readonly TodayItem[] {
  const items = today.items ?? []
  return place ? items.filter((item) => item.place === place) : items
}

/**
 * Where an item's one button goes: only a page of this app (`appPath`). The server sends nothing
 * else; a link that isn't one draws no button.
 */
export function itemHref(item: Pick<TodayItem, 'link'>): string | null {
  return appPath(item.link)
}

/** How many things an item stands for: its count, or one. */
export function itemCount(item: Pick<TodayItem, 'count'>): number {
  return item.count ?? 1
}

function itemRow(item: TodayItem): Extract<TodayRow, { kind: 'item' }> {
  return { kind: 'item', id: itemRowId(item), item }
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

/** True when this person sees the part. */
export function sees(today: Pick<Today, 'parts'>, part: TodayPart): boolean {
  return today.parts.includes(part)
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

// --- The tiles (PLAN-V33 T4-3, choice 21) ----------------------------------------------------

/** My deals, Off track first: where Waiting on you's deal steps go when there are more than one. */
export const DEAL_STEPS_HREF = '/deals?sort=rating'

/** Tomorrow's meetings show on their own under this many of today's at most (PLAN-V41 choice 8). */
const TOMORROW_SHOWN_UNDER = 2

/**
 * Tomorrow's meetings show without a click under one or two of today's, so a short day's tile holds
 * something useful. Under three or more, and on a day with none (one line), they stay folded.
 */
export function showsTomorrow(today: number): boolean {
  return today > 0 && today <= TOMORROW_SHOWN_UNDER
}

/** Your day's meetings: today's by time, and tomorrow's, by time. */
export function dayMeetings(today: Pick<Today, 'meetings' | 'parts'>): {
  today: TodayMeeting[]
  tomorrow: TodayMeeting[]
} {
  if (!sees(today, 'meetings')) return { today: [], tomorrow: [] }
  const on = (day: TodayMeeting['day']) =>
    byTime(
      today.meetings.filter((meeting) => meeting.day === day),
      (one) => timeOf(one.starts_at),
    )
  return { today: on('today'), tomorrow: on('tomorrow') }
}

/** Where Your day's "now" line goes: before the first of today's meetings that hasn't started. */
export function nowLineAt(meetings: readonly TodayMeeting[], now: Date): number {
  const index = meetings.findIndex((meeting) => {
    const starts = timeOf(meeting.starts_at)
    return starts !== null && starts > now.getTime()
  })
  return index === -1 ? meetings.length : index
}

/** A meeting going on now: started, and not ended. One with no end time is never "now". */
export function meetingNow(
  meeting: Pick<TodayMeeting, 'starts_at' | 'ends_at'>,
  now: Date,
): boolean {
  const starts = timeOf(meeting.starts_at)
  const ends = timeOf(meeting.ends_at)
  return starts !== null && ends !== null && starts <= now.getTime() && now.getTime() < ends
}

/** A meeting's pre-read: the server's word, else worked out from its form, as the server does. */
export function preReadStateOf(
  meeting: Pick<TodayMeeting, 'pre_read' | 'form'>,
  drafting = false,
): 'ready' | 'drafting' | 'not_started' {
  if (drafting) return 'drafting'
  if (meeting.pre_read) return meeting.pre_read
  const status = meeting.form?.status
  if (status === 'draft' || status === 'sent') return 'ready'
  return status === 'drafting' ? 'drafting' : 'not_started'
}

/** How many of the tasks the Tasks tile shows (TBC: "the top few"). */
export const TASKS_SHOWN = 3

/** The Tasks tile's tasks: overdue or due today, the most overdue first. */
export function tasksForToday(today: Pick<Today, 'tasks' | 'parts'>): TodayTask[] {
  if (!sees(today, 'tasks')) return []
  const overdue = today.tasks.filter((task) => task.group === 'overdue')
  return [
    ...byTime(overdue, (one) => timeOf(one.due_at)),
    ...today.tasks.filter((task) => task.group === 'today'),
  ]
}

/**
 * The other projects' items for Next up that its tile doesn't show (PLAN-V35 T1-5), in the
 * server's order. `onTile` is what the tile shows: Next up's item and "Then:". The tile has room
 * for 3 things, and unlike a task, a meeting or a deal step, such an item has no other tile on
 * Today. So the ones left over are rows in Waiting on you (`waitingRows`): one behind three other
 * things, or one put off with Not now. Every item the server sends is then on Today, once.
 */
export function itemsLeftOver(
  today: Pick<Today, 'items'>,
  onTile: readonly Pick<NextUpItem, 'row'>[],
): TodayItem[] {
  const shown = new Set(onTile.flatMap(({ row }) => (row.kind === 'item' ? [row.item.id] : [])))
  return itemsOf(today, 'next_up').filter((item) => !shown.has(item.id))
}

/**
 * Waiting on you's numbers, each a row with its link: the calls to confirm and those that need a
 * look (Call logs' tabs), my deals' next steps (the deal for one, else my deals by rating) and the
 * pre-reads sent to me (the pre-read for one, else Meetings). Only the ones above 0. Then the
 * other projects' items (PLAN-V35 T1-4), in the server's order: those for Next up that its tile
 * doesn't show (`itemsLeftOver`), then what they have waiting on me.
 *
 * `onTile` is what Next up's tile shows (its item and "Then:"). Left out, none is on the tile, so
 * every item for Next up is a row here: shown twice is better than not shown.
 */
export function waitingRows(
  today: Today,
  onTile: readonly Pick<NextUpItem, 'row'>[] = [],
): TodayRow[] {
  const rows: TodayRow[] = sees(today, 'calls') ? callsRows(today) : []
  const steps = sees(today, 'deals') ? dealStepsOf(today) : []
  const [step] = steps
  if (step) {
    rows.push({
      kind: 'count',
      id: 'count:deal_steps',
      what: 'deal_steps',
      count: steps.length,
      to: steps.length === 1 ? dealHref(step.id) : DEAL_STEPS_HREF,
    })
  }
  const preReads = sees(today, 'pre_reads') ? preReadsOf(today) : []
  const [preRead] = preReads
  if (preRead) {
    rows.push({
      kind: 'count',
      id: 'count:pre_reads',
      what: 'pre_reads',
      count: preReads.length,
      to: preReads.length === 1 ? preReadHref(preRead.form_id) : MEETINGS_PATH,
    })
  }
  return [
    ...rows,
    ...itemsLeftOver(today, onTile).map(itemRow),
    ...itemsOf(today, 'waiting').map(itemRow),
  ]
}

/** How many of Waiting on you's rows show before "Show all" (PLAN-V41 T1-6), as elsewhere. */
export const WAITING_SHOWN = 5

/**
 * The rows Waiting on you shows: all of them, or the first 5 under "Show all 8" until it is opened,
 * so a long list doesn't leave a tall gap beside the tile next to it (PLAN-V41 choice 8). It never
 * hides just one. My own numbers (calls, deal steps, pre-reads) come first and are 4 at most, so
 * what folds away is always another project's item, never the first of them.
 */
export function waitingShown(rows: readonly TodayRow[], open: boolean): readonly TodayRow[] {
  return open || rows.length <= WAITING_SHOWN + 1 ? rows : rows.slice(0, WAITING_SHOWN)
}

/**
 * True when this person sees any part Waiting on you counts, or another project has something
 * waiting on them, or an item for Next up that its tile doesn't show (`onTile`, as in
 * `waitingRows`).
 */
export function seesWaiting(
  today: Pick<Today, 'parts' | 'items'>,
  onTile: readonly Pick<NextUpItem, 'row'>[] = [],
): boolean {
  return (
    sees(today, 'calls') ||
    sees(today, 'deals') ||
    sees(today, 'pre_reads') ||
    itemsOf(today, 'waiting').length > 0 ||
    itemsLeftOver(today, onTile).length > 0
  )
}

/**
 * Worth a call this month's rows (choice 21): the big moves first ("Jump on this now"), then my
 * picks, each company once. A company with more than one move has one row: its newest move (the
 * server sends the newest first), with the others under `also`. A pick whose company has a move is
 * left out: the move says why it is worth a call now.
 */
export function worthRows(today: Pick<Today, 'moves'>, picks: readonly AccountPick[]): TodayRow[] {
  const byCompany = new Map<string, { move: TodayMove; also: TodayMove[] }>()
  for (const move of movesOf(today)) {
    // A lead that isn't in HubSpot is known by its card, else by its name.
    const key = move.hubspot_id ? `hubspot:${move.hubspot_id}` : `lead:${move.link ?? move.name}`
    const seen = byCompany.get(key)
    if (seen) seen.also.push(move)
    else byCompany.set(key, { move, also: [] })
  }
  const moved = new Set(
    movesOf(today).flatMap((move) => (move.hubspot_id ? [move.hubspot_id] : [])),
  )
  return [
    ...[...byCompany.values()].map(({ move, also }): TodayRow => ({
      kind: 'move',
      id: moveRowId(move),
      move,
      ...(also.length > 0 ? { also } : {}),
    })),
    ...picks
      .filter((pick) => !moved.has(pick.hubspot_id))
      .map((pick): TodayRow => ({ kind: 'pick', id: pickRowId(pick), pick })),
  ]
}

/**
 * Next up's own row id, whatever its item: the same task can show in the Tasks tile too, and after
 * Done or Not now Next up stays the active row, on its next item.
 */
export const NEXT_UP_ROW = 'next-up'

/** True for Next up's row: Enter does its main button (choice 22), not the tile row's. */
export function isNextUpRow(id: string): boolean {
  return id === NEXT_UP_ROW
}

export interface RowsOptions {
  /** Next up's item, or none. */
  next: NextUpItem | null
  /**
   * "Then:" under it. With `next`, it is what Next up's tile shows, so Waiting on you's rows leave
   * those items out (`waitingRows`). Left out: none.
   */
  then?: readonly NextUpItem[]
  /** Tomorrow's meetings are unfolded under Your day. They show on their own under one or two. */
  tomorrowOpen: boolean
  /** All of Waiting on you shows, not only its first rows (`waitingShown`). Left out: all. */
  waitingOpen?: boolean
  /** My companies worth a call this month, best first. */
  picks?: readonly AccountPick[]
  /** How many of the Tasks tile's tasks are rows: none on a phone, where it is a number. */
  tasksShown?: number
  /** On a phone, Your day comes after the small number tiles (choice 26, TBC). */
  phone?: boolean
  /** Today in Melbourne, for the first calls: another day's are never rows. Left out: now. */
  day?: string
}

/**
 * Every row on screen, in the tiles' order (choice 21): what J and K move through. Next up's item
 * first, Your day's meetings (tomorrow's while they show), the Tasks tile's, Waiting on you's
 * rows (the first 5 until "Show all"), this morning's first calls (PLAN-V35 T5-3), then Worth a call this month's companies.
 * On a phone, Your day comes after the small tiles, as it shows there.
 */
export function rowsOf(
  today: Today,
  {
    next,
    then = [],
    tomorrowOpen,
    waitingOpen = true,
    picks = [],
    tasksShown = TASKS_SHOWN,
    phone = false,
    day: onDay,
  }: RowsOptions,
): TodayRow[] {
  const meetings = dayMeetings(today)
  const tomorrowShown = tomorrowOpen || showsTomorrow(meetings.today.length)
  const day: TodayRow[] = [...meetings.today, ...(tomorrowShown ? meetings.tomorrow : [])].map(
    (meeting) => ({ kind: 'meeting', id: meetingRowId(meeting), meeting }),
  )
  const tasks: TodayRow[] = tasksForToday(today)
    .slice(0, tasksShown)
    .map((task) => ({ kind: 'task', id: taskRowId(task), task }))
  const small = [...tasks, ...waitingShown(waitingRows(today, onTileOf(next, then)), waitingOpen)]
  return [
    ...(next ? [{ ...next.row, id: NEXT_UP_ROW }] : []),
    ...(phone ? [...small, ...day] : [...day, ...small]),
    ...firstCallRows(today, onDay),
    ...worthRows(today, picks),
  ]
}

// --- Next up (PLAN-V33 T4-2, choice 22) ------------------------------------------------------

/**
 * What an item of Next up's list is, in choice 22's order: an overdue task, a meeting that starts
 * within 2 hours, an Off track deal step, then a task due today, calls to confirm, a pre-read sent
 * to me, and the first company worth a call. `item`: what another project added (PLAN-V35 T1-4).
 */
export type NextUpKind =
  | 'overdue_task'
  | 'meeting'
  | 'off_track_step'
  | 'today_task'
  | 'calls'
  | 'pre_read'
  | 'company'
  | 'item'

/**
 * An item's main button (choice 22): Log a call (a task or a company), Open the pre-read (a meeting
 * with one, or a pre-read sent to me), Draft the pre-read (a meeting with none), Open the deal (a
 * deal step) or Confirm (the calls to confirm). The screen still checks the person may take it, as
 * Today's own buttons do. Another project's item opens its own page, with its own word
 * (`open_item`, PLAN-V35 T1-4).
 */
export type NextUpAction =
  'log_call' | 'open_pre_read' | 'draft_pre_read' | 'open_deal' | 'confirm' | 'open_item'

/**
 * What comes after the main button: Done (a task) or Not now (a meeting, a deal step or another
 * project's item).
 */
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
  /**
   * How many things it stands for: one for each call to confirm, another project's item's own
   * count, and one for the rest.
   */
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

/**
 * True for another project's item that is late or due within 2 hours (PLAN-V35 T1-4): as urgent
 * as a meeting that starts soon, as the server says it (`DUE_SOON`). One with no due time never is.
 */
export function itemDueSoon(item: Pick<TodayItem, 'due_at'>, now: Date): boolean {
  const due = timeOf(item.due_at)
  return due !== null && due - now.getTime() <= MEETING_SOON_MS
}

/** True for an item whose due time has passed: its due words are Ochre, with the clock. */
export function itemLate(item: Pick<TodayItem, 'due_at'>, now: Date): boolean {
  const due = timeOf(item.due_at)
  return due !== null && due < now.getTime()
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

/** Another project's item as an item of Next up's list: its own page, then Not now. */
function nextUpItemOf(item: TodayItem): ItemOf {
  const row = itemRow(item)
  return {
    id: row.id,
    kind: 'item',
    row,
    action: 'open_item',
    then: 'not_now',
    count: itemCount(item),
  }
}

/**
 * The projects' items as Next up's items, in the server's order (Next up's first, then Waiting on
 * you's): Home's "Needs you today" for someone who can't open Today (PLAN-V35 T1-4), who has no
 * Waiting on you to see the second kind in.
 */
export function itemsAsNextUp(items: readonly TodayItem[]): NextUpItem[] {
  return items.map((item) => ({ ...nextUpItemOf(item), notNow: false }))
}

/**
 * Next up's list (choice 22), from Today's answer, with no AI: what Today's Next up shows first,
 * then "Then:", Home's "Needs you today" and the phone Home's big number. Only the parts this
 * person sees (`parts`), and the companies only for whoever reads the picks (the Research tick).
 *
 * 1. Overdue tasks, the most overdue first.
 * 2. Meetings that start within 2 hours (`startsSoon`), the soonest first. Another project's item
 *    that is late or due within 2 hours (`itemDueSoon`) is as urgent: it takes its place among
 *    them by its due time, after a meeting at the same minute.
 * 3. Off track deal steps (two flags or more), as the server orders them.
 * 4. Then (TBC at the look): tasks due today, the other projects' items that aren't due soon (in
 *    the server's order: the soonest due, then the heaviest), the calls to confirm (one item that
 *    counts each call), the pre-reads sent to me, and the first company worth a call.
 *
 * Only an item for Next up (`place`) is on the list (PLAN-V35 T1-4, TBC at the look); one that
 * waits on me is in Waiting on you. With no items, the list is what it was before them. Next up's
 * tile shows the list's first 3 (`nextUpOf`). An item of another project further down has no
 * other tile, so it is a row in Waiting on you until it comes up (`itemsLeftOver`, T1-5).
 *
 * An item put off with Not now goes to the end, after the rest, in the order it was put off. Undo
 * takes it off that list, so it is back in its place. Built from the fields Today's answer has now:
 * a new kind of Contour's own joins by adding its step here, in its place in the order.
 */
export function nextUpList(today: Today, options: NextUpOptions = {}): NextUpItem[] {
  const { picks = [], notNow = [], now = new Date() } = options
  const items: ItemOf[] = []
  const tasks = sees(today, 'tasks') ? today.tasks : []

  const overdue = tasks.filter((task) => task.group === 'overdue')
  for (const task of byTime(overdue, (one) => timeOf(one.due_at))) {
    items.push(taskItem(task, 'overdue_task'))
  }
  const added = itemsOf(today, 'next_up')
  const soon: { at: string | null; item: ItemOf }[] = []
  if (sees(today, 'meetings')) {
    for (const meeting of today.meetings.filter((one) => startsSoon(one, now))) {
      const id = meetingRowId(meeting)
      soon.push({
        at: meeting.starts_at,
        item: {
          id,
          kind: 'meeting',
          row: { kind: 'meeting', id, meeting },
          action: meeting.form ? 'open_pre_read' : 'draft_pre_read',
          then: 'not_now',
          count: 1,
        },
      })
    }
  }
  // The meetings first, so one at the same minute as an item stays ahead of it.
  for (const item of added.filter((one) => itemDueSoon(one, now))) {
    soon.push({ at: item.due_at, item: nextUpItemOf(item) })
  }
  for (const { item } of byTime(soon, (one) => timeOf(one.at))) items.push(item)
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
  for (const item of added.filter((one) => !itemDueSoon(one, now))) {
    items.push(nextUpItemOf(item))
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
 * items without the company worth a call, each call to confirm counted, and another project's
 * item by its own count (4 claims to approve are 4 things).
 */
export function needsYouCount(items: readonly NextUpItem[]): number {
  return items.reduce((sum, item) => (item.kind === 'company' ? sum : sum + item.count), 0)
}

/** What Next up's tile shows: its item, and "Then:" under it. */
export function onTileOf(next: NextUpItem | null, then: readonly NextUpItem[]): NextUpItem[] {
  return next ? [next, ...then] : []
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
 * couldn't, the day isn't known to be empty, and the parts say why. A deal to nudge (`deals`)
 * doesn't count: Today no longer shows them (PLAN-V33 T4-3), only the deal steps. Another
 * project's item counts, in either place (PLAN-V35 T1-4).
 */
export function nothingToday(today: Today): boolean {
  const tasksKnown = today.tasks_state === 'ok' && today.tasks_sentence === null
  return (
    (!sees(today, 'tasks') || (tasksKnown && today.tasks.length === 0)) &&
    (!sees(today, 'meetings') || today.meetings.length === 0) &&
    (!sees(today, 'pre_reads') || preReadsOf(today).length === 0) &&
    (!sees(today, 'calls') || today.calls.to_confirm + today.calls.needs_look === 0) &&
    (!sees(today, 'deals') || dealStepsOf(today).length === 0) &&
    itemsOf(today).length === 0
  )
}

/**
 * What Next up's list says when it is empty, on Today and on Home alike, so the two never disagree
 * (PLAN-V33 T4-2): "Nothing needs you today." on a clear day (`nothingToday`), else "Nothing needs
 * you right now." (TBC at the look), as a meeting at 3 pm or a task due next week is still to come.
 */
export function quietWordsOf(today: Today): string {
  return nothingToday(today) ? NOTHING_NEEDS_YOU : NOTHING_RIGHT_NOW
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
    case 'first_call':
      return row.call.company
    case 'calls':
    case 'count':
    case 'item':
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
