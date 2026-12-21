/**
 * Made-up actions for Actions' tests and its browser check (`scripts/strategy-actions.js`), never
 * the app: no page imports this file. A small stand-in for the server, written the way the backend
 * words things (`apps/strategy_meeting/action_rules.py`), so a tick, its Undo, a close, Not yet and
 * several at once each change what the next read says. Made-up names only.
 *
 * Today is Thu 17 Dec 2026: the week runs to Sun 20 Dec, tomorrow is Fri 18 Dec, and the last two
 * meetings were on 9 and 16 Dec.
 *
 * Three actions have a head start (T6-5, AI task 9), as `head_start_view.py` words them: Sam's
 * late call has call prep, Jo's layout option an email, and Alex's site walk three free times,
 * which only Alex can send. Send the invite books, then ticks, as `invite.py` does.
 */
import type { Schemas } from '@/api/types'
import type { Action, ActionsPage, ActionTab, ActionView, TasksChecked } from './queries'

type Changed = Schemas['StrategyActionChangeOut']
type ManyChanged = Schemas['StrategyActionsChangeOut']
type Invited = Schemas['StrategyInviteOut']
type HeadStart = NonNullable<Action['head_start']>
export type Person = NonNullable<Action['owner']>

export const TODAY = '2026-12-17'
export const TOMORROW = '2026-12-18'
const SINCE = '2026-12-09'
const MEETING_9 = '0a9c0000-0000-4000-8000-000000000009'
const MEETING_16 = '0a9c0000-0000-4000-8000-000000000016'

export const SAM: Person = { id: '5a3e0000-0000-4000-8000-000000000001', name: 'Sam Sample' }
export const JO: Person = { id: '5a3e0000-0000-4000-8000-000000000002', name: 'Jo Sample' }
export const ALEX: Person = { id: '5a3e0000-0000-4000-8000-000000000003', name: 'Alex Sample' }

export const PAGE_WORDS =
  'Everything agreed in strategy meetings. Each one is a HubSpot task, so ticking it here also ticks it on Tasks.'
export const NO_TASK_WORDS =
  'Its HubSpot task is made when the minutes are sent. Until then, a tick stays in Contour HQ.'
export const GONE_WORDS =
  "Its HubSpot task isn't there any more: it may have been deleted in HubSpot. A tick stays in Contour HQ."
/**
 * The server's line for a done action with no task yet (`NO_TASK_DONE` in `actions.py`): the
 * minutes' send makes it, then ticks it done.
 */
export const NO_TASK_DONE_WORDS =
  'When the minutes are sent, its HubSpot task is made and ticked done.'
export const GONE_DONE_WORDS = 'Done in Contour HQ only: its HubSpot task was deleted in HubSpot.'
export const GONE_CLOSED_WORDS =
  'Closed in Contour HQ only: its HubSpot task was deleted in HubSpot.'
/** A done action of mine whose task the minutes haven't made yet: they make it, then tick it. */
export const DONE_BEFORE_MINUTES = 'Book the furniture showroom visit'

/**
 * The server's line for its task (`task_words` in `actions.py`), before its minutes went: a closed
 * action with no task has none, as the minutes never make one for it.
 */
function taskWordsOf(task: Action['task'], status: Action['status']): string | null {
  if (task === 'none') {
    return { open: NO_TASK_WORDS, done: NO_TASK_DONE_WORDS, closed: null }[status]
  }
  if (task === 'gone') {
    return { open: GONE_WORDS, done: GONE_DONE_WORDS, closed: GONE_CLOSED_WORDS }[status]
  }
  return null
}
export const NOT_YET_ANSWER = 'OK. It stays open, and Looks done comes back only with newer proof.'

/** Who the head start's invite goes to, at Contoso. */
export const INVITE_TO = 'Kim Sample'
export const NEEDS_TICK =
  'Sending an invite needs the Book meetings in Outlook tick. An admin can give it in Admin, People.'
/** The call prep's link: Companies' own address for Fabrikam, with call prep open. */
export const PREP_LINK = '/companies/90301?prep=1'

/** Alex's three free times (Melbourne's summer time is UTC+11). */
export const FREE_TIMES = [
  {
    starts_at: '2026-12-18T00:00:00Z',
    ends_at: '2026-12-18T01:00:00Z',
    label: 'Fri 18 Dec, 11:00 am',
  },
  {
    starts_at: '2026-12-21T03:00:00Z',
    ends_at: '2026-12-21T04:00:00Z',
    label: 'Mon 21 Dec, 2:00 pm',
  },
  {
    starts_at: '2026-12-22T23:00:00Z',
    ends_at: '2026-12-23T00:00:00Z',
    label: 'Wed 23 Dec, 10:00 am',
  },
]

const CALL_HEAD: HeadStart = {
  kind: 'call',
  label: 'Call prep ready',
  kind_words: 'Call prep by AI',
  made_at: '2026-12-16T20:00:00Z',
  note: 'From the 9 Dec meeting and the last call note.',
  call: {
    open_with: 'Last time you said the board would pick a lease option before Christmas.',
    ask: 'Which of the three options does the board favour, and who signs it off?',
    have_ready: 'The cost of each option, and the move dates from the 9 Dec meeting.',
    prep_link: PREP_LINK,
  },
  email: null,
  times: null,
}

const EMAIL_HEAD: HeadStart = {
  kind: 'email',
  label: 'Email drafted',
  kind_words: 'Email drafted by AI',
  made_at: '2026-12-16T20:00:00Z',
  note: null,
  email: {
    to: 'Lee Sample',
    subject: 'The second layout option',
    body: 'Hi Lee,\n\nAs agreed on 16 Dec, the second layout option is attached. It keeps the open plan on level 3 and moves the meeting rooms to the core.\n\nKind regards,',
  },
  call: null,
  times: null,
}

/** As Alex sees it: their own Outlook. `seen` words it for anyone else. */
const TIMES_HEAD: HeadStart = {
  kind: 'times',
  label: '3 free times to book',
  kind_words: 'Free times found by AI',
  made_at: '2026-12-16T20:00:00Z',
  note: null,
  times: {
    legend: 'Free in your Outlook',
    slots: FREE_TIMES,
    minutes: 60,
    title: 'Contoso and Contour: Site walk',
    invite_words: `The invite goes to their COO, ${INVITE_TO}: a 1-hour site walk at their Melbourne office. Sending it marks the action done.`,
    then_words: 'The meeting is logged in HubSpot too.',
    can_send: true,
    why_not: null,
    booked: null,
  },
  call: null,
  email: null,
}

/** An action's id, by its number: `actionId(1)`. */
export function actionId(n: number): string {
  return `ac700000-0000-4000-8000-${String(n).padStart(12, '0')}`
}

function row(n: number, over: Partial<Action> & Pick<Action, 'what' | 'company'>): Action {
  const meetingOn = over.meeting_on ?? '2026-12-09'
  return {
    id: actionId(n),
    can_change: true,
    done_at: null,
    done_by: null,
    due_on: TOMORROW,
    from_words: `${over.company ?? ''} · from the ${meetingOn === '2026-12-16' ? '16' : '9'} Dec meeting`,
    group: 'this_week',
    head_start: null,
    hubspot_deal_id: `90${String(n)}`,
    looks_done: null,
    mark: { kind: 'tomorrow', words: 'Tomorrow' },
    meeting_id: meetingOn === '2026-12-16' ? MEETING_16 : MEETING_9,
    meeting_on: meetingOn,
    mine: false,
    on_time: null,
    owner: SAM,
    project: 'New head office',
    project_id: `0b1e0000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    replaced_by: null,
    status: 'open',
    task: 'sent',
    task_words: null,
    ...over,
  }
}

/** Every action, as the server holds them. */
export function allActions(): Action[] {
  return [
    row(1, {
      what: 'Send the revised fit-out budget',
      company: 'Northwind',
      owner: JO,
      due_on: '2026-12-11',
      group: 'late',
      mark: { kind: 'late', words: 'Late · due Fri 11 Dec' },
      replaced_by: {
        id: actionId(6),
        meeting_on: '2026-12-16',
        what: 'Send the second layout option',
        words: 'A newer action from 16 Dec replaces this: Send the second layout option.',
      },
    }),
    row(2, {
      what: 'Book the site walk with the landlord',
      company: 'Contoso',
      owner: JO,
      due_on: '2026-12-14',
      group: 'late',
      mark: { kind: 'late', words: 'Late · due Mon 14 Dec' },
      replaced_by: {
        id: actionId(7),
        meeting_on: '2026-12-16',
        what: 'Book the site walk for January',
        words: 'A newer action from 16 Dec replaces this: Book the site walk for January.',
      },
    }),
    row(3, {
      what: 'Call the CFO about the lease options',
      company: 'Fabrikam',
      owner: SAM,
      due_on: '2026-12-15',
      group: 'late',
      mark: { kind: 'late', words: 'Late · due Tue 15 Dec' },
      head_start: CALL_HEAD,
    }),
    row(4, {
      what: 'Send the engagement letter',
      company: 'Northwind',
      owner: SAM,
      looks_done: {
        proof:
          'Sam Sample\'s call note from Wed 16 Dec, 11:40 am says "the letter went out this morning".',
        found_at: '2026-12-16T20:00:00Z',
      },
    }),
    row(5, {
      what: 'Share the workplace survey results',
      company: 'Tailspin',
      owner: JO,
      looks_done: {
        proof: 'A HubSpot email to Tailspin on Tue 15 Dec has the survey results attached.',
        found_at: '2026-12-16T20:00:00Z',
      },
    }),
    row(6, {
      what: 'Send the second layout option',
      company: 'Northwind',
      owner: JO,
      meeting_on: '2026-12-16',
      due_on: '2026-12-19',
      mark: { kind: 'this_week', words: 'Sat 19 Dec' },
      head_start: EMAIL_HEAD,
    }),
    row(7, {
      what: 'Book the site walk for January',
      company: 'Contoso',
      owner: ALEX,
      meeting_on: '2026-12-16',
      due_on: '2026-12-20',
      mark: { kind: 'this_week', words: 'Sun 20 Dec' },
      head_start: TIMES_HEAD,
    }),
    row(8, {
      what: 'Send the cost plan before the review',
      company: 'Wingtip',
      owner: SAM,
      meeting_on: '2026-12-16',
      due_on: '2027-01-08',
      group: 'later',
      mark: { kind: 'later', words: 'Fri 8 Jan' },
      task: 'none',
      task_words: NO_TASK_WORDS,
    }),
    row(9, {
      what: 'Book the pricing review',
      company: 'Fabrikam',
      owner: JO,
      meeting_on: '2026-12-16',
      due_on: '2027-01-12',
      group: 'later',
      mark: { kind: 'later', words: 'Tue 12 Jan' },
      task: 'gone',
      task_words: GONE_WORDS,
    }),
    row(10, {
      what: 'Send the meeting notes to the landlord',
      company: 'Contoso',
      owner: SAM,
      due_on: '2026-12-16',
      group: 'done',
      status: 'done',
      on_time: true,
      done_at: '2026-12-15T23:00:00Z',
      done_by: SAM,
      mark: { kind: 'done', words: 'Done · in HubSpot' },
    }),
    row(11, {
      what: 'Confirm the brief with the CEO',
      company: 'Tailspin',
      owner: JO,
      due_on: '2026-12-11',
      group: 'done',
      status: 'done',
      on_time: true,
      done_at: '2026-12-10T22:00:00Z',
      done_by: JO,
      mark: { kind: 'done', words: 'Done · in HubSpot' },
    }),
    // Ticked before the 16 Dec minutes went: when they go, its task is made, then ticked done.
    row(12, {
      what: DONE_BEFORE_MINUTES,
      company: 'Wingtip',
      owner: SAM,
      meeting_on: '2026-12-16',
      due_on: '2026-12-18',
      group: 'done',
      status: 'done',
      on_time: true,
      done_at: '2026-12-16T23:30:00Z',
      done_by: SAM,
      mark: { kind: 'done', words: 'Done' },
      task: 'none',
      task_words: NO_TASK_DONE_WORDS,
    }),
  ]
}

/** What the made-up server holds: the actions, who is signed in, and the switches. */
export interface ActionsState {
  rows: Action[]
  /** The person signed in. */
  me: string
  canRun: boolean
  viewer: boolean
  aiOn: boolean
  /** AI task 9 is on: the head starts show. */
  headStartsOn: boolean
  /** The person signed in has the Book meetings in Outlook tick. */
  books: boolean
  /** Each open action as it was, for an Open again. */
  opened: ReadonlyMap<string, Action>
}

export function actionsState(over: Partial<Omit<ActionsState, 'opened'>> = {}): ActionsState {
  const rows = over.rows ?? allActions()
  return {
    rows,
    me: SAM.id,
    canRun: false,
    viewer: false,
    aiOn: true,
    headStartsOn: true,
    books: true,
    ...over,
    opened: new Map(rows.filter((one) => one.status === 'open').map((one) => [one.id, one])),
  }
}

const plural = (count: number, one: string): string =>
  `${String(count)} ${count === 1 ? one : `${one}s`}`

function joinAnd(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`
}

function shortDay(day: string): string {
  const [, month, date] = day.split('-').map(Number)
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ]
  return `${String(date)} ${months[(month ?? 1) - 1] ?? ''}`
}

function firstOfName(person: Person | null): string {
  return (person?.name ?? '').split(' ')[0] ?? ''
}

/**
 * The head start as the person signed in sees it: none while AI task 9 is off or on a closed
 * action, and free times that only their owner, with the Book tick, can send.
 */
function headStartSeen(state: ActionsState, action: Action): HeadStart | null {
  const head = action.head_start
  if (!head || !state.headStartsOn || action.status !== 'open') return null
  if (!head.times || head.times.booked) return head
  const mine = action.owner?.id === state.me
  const first = firstOfName(action.owner)
  let whyNot: string | null = null
  if (!mine) whyNot = `Only ${first} can send it, from their own Outlook.`
  else if (!state.books || state.viewer) whyNot = NEEDS_TICK
  return {
    ...head,
    times: {
      ...head.times,
      legend: mine ? 'Free in your Outlook' : `Free in ${first}'s Outlook`,
      can_send: whyNot === null,
      why_not: whyNot,
    },
  }
}

/** Each row as the person signed in sees it: theirs, and whether they may change it. */
function seen(state: ActionsState, action: Action): Action {
  const mine = action.owner?.id === state.me
  return {
    ...action,
    mine,
    can_change: !state.viewer && (mine || state.canRun),
    looks_done: state.aiOn && action.status === 'open' ? action.looks_done : null,
    head_start: headStartSeen(state, action),
  }
}

/** Whether every word of a search is in the action's words, its project, its company or its owner. */
function found(action: Action, words: readonly string[]): boolean {
  const text = [action.what, action.project, action.company, action.owner?.name]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return words.every((word) => text.includes(word))
}

/**
 * One read: a view and a tab, with the view's tiles and counts. With a search (`q`), the tab's
 * rows are the ones it finds, as the server's are: `total` counts them, `tab_total` every row of
 * the tab, and each tab says how many it finds. The tiles and the counts keep counting every row.
 */
export function pageOf(state: ActionsState, view: ActionView, tab: ActionTab, q = ''): ActionsPage {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const searching = words.length > 0
  const keep = (list: readonly Action[]): Action[] =>
    searching ? list.filter((action) => found(action, words)) : [...list]
  const all = state.rows.map((action) => seen(state, action))
  const rows = view === 'mine' ? all.filter((action) => action.mine) : all
  const open = rows.filter((action) => action.status === 'open')
  const late = open.filter((action) => action.group === 'late')
  const week = open.filter((action) => action.group === 'this_week')
  const later = open.filter((action) => action.group === 'later')
  const done = rows.filter((action) => action.status !== 'open')
  const closable = late.filter((action) => action.replaced_by && action.can_change)
  const looks = open.filter((action) => action.looks_done)
  const markable = looks.filter((action) => action.can_change)
  const owners = [...new Set(late.map((action) => (action.owner?.name ?? '').split(' ')[0] ?? ''))]
  const replaced = late.filter((action) => action.replaced_by).length
  let lateWords =
    late.length === 0
      ? view === 'mine'
        ? 'All your actions are on time.'
        : 'Every action is on time.'
      : `${view === 'mine' ? '' : `${joinAnd(owners)}: `}${String(late.length)} from ${joinAnd([
          ...new Set(late.map((action) => shortDay(action.meeting_on))),
        ])}.`
  if (replaced === 1) lateWords += ' A newer action replaces one.'
  if (replaced === 2) lateWords += ' Newer actions replace both.'
  if (replaced > 2) lateWords += ' Newer actions replace them.'
  const tomorrow = week.filter((action) => action.due_on === TOMORROW).length
  const heads = week.filter((action) => action.head_start).length
  const weekWords = tomorrow
    ? `${String(tomorrow)} due tomorrow, Fri 18 Dec.`
    : 'Nothing due tomorrow.'
  const inTab = { now: [...late, ...week], later, done: [...done].reverse() }
  const items = keep(inTab[tab])
  return {
    q: searching ? words.join(' ') : null,
    tab_total: inTab[tab].length,
    can_run: state.canRun && !state.viewer,
    done_since: state.rows.length > 0 ? SINCE : null,
    everyone: all.filter((action) => action.status === 'open').length,
    mine: all.filter((action) => action.mine && action.status === 'open').length,
    items,
    limit: 200,
    offset: 0,
    tab,
    view,
    today: TODAY,
    total: items.length,
    words: PAGE_WORDS,
    tabs: [
      {
        tab: 'now',
        found: searching ? keep(inTab.now).length : null,
        count: late.length + week.length,
        late: late.length,
        words: `${String(late.length + week.length)} open · ${late.length ? `${String(late.length)} late` : 'none late'}`,
      },
      {
        tab: 'later',
        found: searching ? keep(inTab.later).length : null,
        count: later.length,
        late: 0,
        words: `${String(later.length)} open · after this week`,
      },
      {
        tab: 'done',
        found: searching ? keep(inTab.done).length : null,
        count: done.length,
        late: 0,
        words: state.rows.length > 0 ? `${String(done.length)} since 9 Dec` : 'None yet',
      },
    ],
    tiles: {
      late: {
        count: late.length,
        replaced,
        close_ids: closable.map((action) => action.id),
        button:
          closable.length === 0
            ? null
            : closable.length === 1
              ? 'Close it'
              : closable.length === 2
                ? 'Close both'
                : `Close all ${String(closable.length)}`,
        words: lateWords,
      },
      due_this_week: {
        count: week.length,
        due_tomorrow: tomorrow,
        head_starts: heads,
        tomorrow_on: TOMORROW,
        words: heads ? `${weekWords} AI has a head start on ${String(heads)}.` : weekWords,
      },
      looks_done: {
        ai_on: state.aiOn,
        count: looks.length,
        count_words: looks.length === 0 ? 'None' : plural(looks.length, 'action'),
        mark_ids: markable.map((action) => action.id),
        button:
          markable.length === 0
            ? null
            : markable.length === 1
              ? 'Mark it done'
              : `Mark ${String(markable.length)} done`,
        words:
          looks.length === 0
            ? 'Nothing to check right now.'
            : `${joinAnd([...new Set(looks.map((action) => action.company ?? ''))])}: AI found proof in a call note or HubSpot.`,
      },
      done_on_time: {
        since: state.rows.length > 0 ? '2026-11-11' : null,
        since_first: { on_time: 26, of: 32 },
        last_meeting: { on_time: 5, of: 7 },
        last_meeting_on: '2026-12-09',
        words:
          state.rows.length > 0
            ? 'Since 11 Nov. From the last meeting: 5 of 7.'
            : 'No actions from a meeting yet.',
      },
    },
  }
}

/** No meeting has agreed an action yet. */
export function noActionsState(): ActionsState {
  return actionsState({ rows: [] })
}

const FIRST: Record<'done' | 'close' | 'reopen', [string, string]> = {
  done: ['Done, and its HubSpot task too.', 'Done in Contour HQ only.'],
  close: ['Closed, and its HubSpot task too.', 'Closed in Contour HQ only.'],
  reopen: ['Open again, and its HubSpot task too.', 'Open again in Contour HQ only.'],
}
const WHY = {
  none: 'Its HubSpot task is made when the minutes are sent.',
  gone: "Its HubSpot task isn't there any more: it may have been deleted in HubSpot.",
}

/** A refusal, as the server words it. */
export interface Refusal {
  status: number
  code: string
  title: string
  detail: string
}

export function notYours(): Refusal {
  return {
    status: 403,
    code: 'not_your_action',
    title: 'Not your action',
    detail: 'Only the person this action is for, or someone who runs the meeting, can change it.',
  }
}

export function writingOff(what = "the action wasn't ticked"): Refusal {
  return {
    status: 409,
    code: 'hubspot_writing_off',
    title: 'Sending to HubSpot is off',
    detail: `Sending to HubSpot is off for now, so ${what}. An admin can switch it on.`,
  }
}

/** One action's change on the made-up server: its answer, or why not. */
export function changeOn(
  state: ActionsState,
  id: string,
  change: 'done' | 'close' | 'reopen' | 'not-yet',
): Changed | Refusal {
  const before = state.rows.find((one) => one.id === id)
  if (!before) {
    return {
      status: 404,
      code: 'action_not_found',
      title: 'No such action',
      detail: "There's no such action.",
    }
  }
  if (!seen(state, before).can_change) return notYours()
  let after: Action = before
  let where: Changed['where'] = before.task === 'sent' ? 'hubspot' : 'here_only'
  let words: string
  if (change === 'not-yet') {
    after = { ...before, looks_done: null }
    where = 'nothing'
    words = NOT_YET_ANSWER
  } else if (change === 'reopen') {
    if (before.status === 'open') {
      where = 'nothing'
      words = "It's open already."
    } else {
      after = { ...(state.opened.get(id) ?? before), looks_done: null }
      words = firstWords(change, before.task)
    }
  } else if (before.status !== 'open') {
    where = 'nothing'
    words = change === 'done' ? "It's done already." : "It's closed already."
  } else {
    after = {
      ...before,
      status: change === 'done' ? 'done' : 'closed',
      group: 'done',
      done_at: '2026-12-17T01:00:00Z',
      done_by: { id: state.me, name: SAM.name },
      looks_done: null,
      on_time: change === 'done' ? true : null,
      mark:
        change === 'done'
          ? { kind: 'done', words: before.task === 'sent' ? 'Done · in HubSpot' : 'Done' }
          : { kind: 'closed', words: 'Closed' },
    }
    words = firstWords(change, before.task)
  }
  // Its task's line follows its status, as the server's does.
  after = { ...after, task_words: taskWordsOf(after.task, after.status) }
  state.rows = state.rows.map((one) => (one.id === id ? after : one))
  return { action: seen(state, after), where, words }
}

/**
 * Before its minutes went, a change to an action with no task gets the whole answer the server
 * gives (`BEFORE_MINUTES` in `action_changes.py`): a done one's task is made and ticked done when
 * they go, and a closed one never gets one.
 */
const BEFORE_MINUTES = {
  done: 'Done. When the minutes are sent, its HubSpot task is made and ticked done.',
  close: "Closed. It won't get a HubSpot task.",
  reopen: 'Open again. Its HubSpot task is made when the minutes are sent.',
}

function firstWords(change: 'done' | 'close' | 'reopen', task: Action['task']): string {
  const [hubspot, here] = FIRST[change]
  if (task === 'sent') return hubspot
  return task === 'none' ? BEFORE_MINUTES[change] : `${here} ${WHY[task]}`
}

/** Several at once on the made-up server, one after the other, as the server does. */
export function changeManyOn(
  state: ActionsState,
  change: 'done' | 'close' | 'reopen',
  ids: readonly string[],
  refuse?: (id: string) => Refusal | null,
): ManyChanged {
  const items = ids.map((id) => {
    const refused = refuse?.(id) ?? null
    const answer = refused ?? changeOn(state, id, change)
    if ('status' in answer) {
      return { id, ok: false, where: null, words: answer.detail, action: null }
    }
    return { id, ok: true, where: answer.where, words: answer.words, action: answer.action }
  })
  const good = items.filter((item) => item.ok).length
  const verb = { done: 'Marked', close: 'Closed', reopen: 'Opened' }[change]
  const tail = { done: ' done', close: '', reopen: ' again' }[change]
  const failure = items.find((item) => !item.ok)?.words
  let words: string
  if (failure) words = `${verb} ${String(good)} of ${String(items.length)}${tail}. ${failure}`
  else if (change === 'close')
    words = items.length === 2 ? 'Closed both.' : `Closed all ${String(items.length)}.`
  else if (change === 'done')
    words = items.length === 1 ? 'Marked it done.' : `Marked ${String(good)} done.`
  else words = items.length === 1 ? 'Opened it again.' : `Opened ${String(good)} again.`
  return { changed: good, failed: items.length - good, items, words }
}

/** The task check: nothing new in HubSpot. */
export function checked(over: Partial<TasksChecked> = {}): TasksChecked {
  return {
    checked: true,
    checked_at: '2026-12-17T01:00:00Z',
    done: 0,
    gone: 0,
    words: null,
    ...over,
  }
}

/**
 * Send the invite on the made-up server, as `invite.py` does: only the owner, with the Book tick,
 * one of the times offered; booked, then ticked. `ticked` false: booked, but the tick was refused
 * (sending to HubSpot is off), so the row says it is booked.
 */
export function inviteOn(
  state: ActionsState,
  id: string,
  startsAt: string,
  ticked = true,
): Invited | Refusal {
  const before = state.rows.find((one) => one.id === id)
  if (!before) {
    return {
      status: 404,
      code: 'action_not_found',
      title: 'No such action',
      detail: "There's no such action.",
    }
  }
  if (before.owner?.id !== state.me) {
    return {
      status: 403,
      code: 'not_your_invite',
      title: 'Not your invite',
      detail: `Only ${firstOfName(before.owner)} can send this invite, from their own Outlook.`,
    }
  }
  if (!state.books) {
    return {
      status: 403,
      code: 'booking_not_allowed',
      title: "You can't book meetings",
      detail: NEEDS_TICK,
    }
  }
  if (before.status !== 'open') {
    return {
      status: 409,
      code: 'action_not_open',
      title: "This action isn't open",
      detail:
        "This action is done already, so there's nothing to book. Book a meeting in Calendar if you still need one.",
    }
  }
  const head = before.head_start
  const times = state.headStartsOn ? head?.times : null
  if (!head || !times || times.booked) {
    return {
      status: 409,
      code: 'no_free_times',
      title: 'No free times to book',
      detail: 'This action has no free times to book now. Book the meeting in Calendar instead.',
    }
  }
  const slot = times.slots.find((one) => one.starts_at === startsAt)
  if (!slot) {
    return {
      status: 422,
      code: 'time_not_offered',
      title: 'Not one of the free times',
      detail: "That time isn't one of the free times offered. Pick one of them.",
    }
  }
  const lead = `Booked for ${slot.label}, and the invite went to ${INVITE_TO}.`
  if (!ticked) {
    const booked: Action = {
      ...before,
      head_start: {
        ...head,
        label: 'Meeting booked',
        times: {
          ...times,
          slots: [],
          can_send: false,
          why_not: null,
          booked: `Booked for ${slot.label}. The action isn't ticked yet.`,
        },
      },
    }
    state.rows = state.rows.map((one) => (one.id === id ? booked : one))
    return {
      action: seen(state, booked),
      booked: true,
      where: null,
      words: `${lead} ${writingOff().detail}`,
    }
  }
  const changed = changeOn(state, id, 'done')
  if ('status' in changed) return changed
  return {
    action: changed.action,
    booked: true,
    where: changed.where,
    words: `${lead} ${changed.words}`,
  }
}
