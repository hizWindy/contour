/**
 * Today (PLAN-V22 T2-2; PLAN-V33 Part 4, choices 21 to 28), at /assistant: the Assistant's first
 * page, as a bento like Home's. It makes no Claude request, so it is free (choice 5).
 *
 * - **The header:** "Today", a greeting by first name, and Since yesterday under it (`since.tsx`):
 *   what changed since the last working day began, each count a link. Then "See all tasks", "Add
 *   task" and "Email the team" (the review card, empty: no AI reads anything) and Sync, which
 *   reads the HubSpot tasks again (at most once a minute), with "Checked 8:12 am" under it.
 * - **My week first** (`my-week.tsx`; Al-khair's ask of 20 Dec 2026, waiting for his look): on a
 *   laptop and a tablet, a slim strip the whole width, above every tile, so the week's numbers are
 *   read first. On a phone it comes under Next up (his second ask that day), below.
 * - **The tiles, in order on a laptop** (choice 21): Next up (`next-up.tsx`) wide and first, Your
 *   day (`your-day.tsx`) tall beside it, then Tasks (`tasks-tile.tsx`), Waiting on you
 *   (`waiting.tsx`), and Worth a call this month (`worth-a-call.tsx`) wide and last. They are laid
 *   out by the room the page has (a container query), so the side menu open or shut changes
 *   nothing: one column, two from 576px, and the bento from 896px.
 * - **On a phone** (choice 26, TBC at the look): one column, Next up first, then the number tiles
 *   (My week the whole width, as a tile with its title on top, then Tasks and Waiting on you side
 *   by side), Your day, and Worth a call. The Assistant's pages are tabs at the top
 *   (`../tabs.tsx`), a task opens as a sheet, and "Speak" is pinned at the bottom (`speak-bar.tsx`).
 * - **A phone's header keeps its words** (TBC at the look): "Add task" and "Email the team", then
 *   the Checked line with Sync, come under Next up (`PhoneTools`), and "See all tasks" is left to
 *   the Tasks tab and tile. With Next up's title in 2 lines at most and its buttons before its
 *   context, its main button shows above Speak on a 375 by 667 phone (`scripts/today-page.js`).
 * - **Other projects' items** (PLAN-V35 T1-4, choice 7): what Finance, Ops, Calendar and the AI
 *   helpers add shows in Next up (and "Then:") or in Waiting on you, by the item's place and
 *   `nextUpList`'s fixed order. Each has its own words and one button to its own page. With no
 *   items, the page is what it was before them.
 * - **Empty tiles** shrink to one quiet line, or go (Worth a call, and My week with no numbers).
 *   A clear day says "Nothing needs you today." (choice 27).
 * - **Colour only for urgency** (choice 28): an overdue task's Ochre, always with its clock and its
 *   words, and an Off track step's mark, with its icon and words. Next up's main button is the
 *   page's one Navy button; the other tiles' buttons are quiet.
 * - **A task opens Part 3's panel** (`../tasks/panel.tsx`): a side panel on a laptop, where the
 *   page stays usable beside it, and a sheet on a phone.
 * - **Keys** (choice 6): J and K move through the rows in the tiles' order (`rowsOf`), Enter does
 *   the row's main button (Next up's is choice 22's), D ticks a task done, and L logs a call with
 *   the row's company. V on a row that names no company uses the row's company (`showOnScreen`).
 *   The rows are plain rows, never a list box or a menu, so V works here.
 * - **After L,** as the Log call panel closes, the focus goes back to the row it came from
 *   (PLAN-V23 T4-3). After Done or Not now on Next up, the focus stays on Next up, on its next
 *   item.
 * - **Every state:** a still skeleton of the tiles after 200ms, the tasks' sentence when they
 *   can't show (the rest still shows), and Today's failure in plain words with Try again.
 */
import { ArrowRight, ListPlus, ListTodo, Mail } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useMe } from '@/api/hooks'
import { useAccountPicks } from '@/api/hooks/accounts'
import { todayKey, useToday } from '@/api/hooks/assistant'
import { useCallNoteOptions } from '@/api/hooks/call-note-counts'
import { useStartMeetingForm } from '@/api/hooks/meetings'
import type {
  AccountPick,
  Today,
  TodayCompany,
  TodayItem,
  TodayMeeting,
  TodayTask,
} from '@/api/types'
import type { LogTarget } from '@/apps/companies/call-logs/log-call'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { preReadHref } from '@/apps/companies/meetings/params'
import { SyncButton, SyncLine } from '@/apps/companies/meetings/sync'
import type { MeetingsSync } from '@/apps/companies/meetings/use-sync'
import { LOG_A_CALL } from '@/apps/companies/words'
import { ACCOUNTS_HREF, TODAY_PICKS } from '@/apps/research/params'
import { useCan, useCanWrite, useIsViewer } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { ErrorState } from '@/components/error-state'
import { prepHref } from '@/components/next-step/steps'
import { PageHeader } from '@/components/page-header'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { useListKeyboard } from '@/hooks/useListKeyboard'
import { melbourneDate } from '@/lib/format'
import { toastProblem } from '@/lib/problems'
import { safeHref } from '@/lib/safe-href'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { useMinute } from '@/lib/use-minute'
import { cn } from '@/lib/utils'
import { firstName, greetingWord } from '@/shell/home-words'
import { openCard } from '../card/store'
import { TASKS_PATH } from '../paths'
import { TaskPanel } from '../tasks/panel'
import { OPEN_THE_COMPANY } from '../tasks/words'
import { showOnScreen } from '../voice/on-screen'
import { useVKeyOn } from '../voice/v-switch'
import { ADD_TASK, EMAIL_THE_TEAM, SEE_ALL_TASKS, TODAY } from '../words'
import { nextUpSays } from './context'
import { FirstCallsTile } from './first-calls'
import { MyWeekTile } from './my-week'
import { NEXT_UP_QUIET, NextUpTile } from './next-up'
import { bringBackToday, putOffToday, useNotNowToday } from './not-now-today'
import type { RowAct, RowBase } from './row-shell'
import {
  companyHref,
  companyOf,
  dayMeetings,
  dealHref,
  firstCallRows,
  firstCallsOf,
  isNextUpRow,
  itemHref,
  moveHref,
  nextRowId,
  nextUpList,
  nextUpOf,
  onTileOf,
  NEXT_UP_ROW,
  nothingToday,
  quietWordsOf,
  onPageOfRow,
  rowsOf,
  sees,
  seesWaiting,
  tasksForToday,
  TASKS_SHOWN,
  waitingRows,
  worthRows,
  type NextUpItem,
  type TodayRow,
} from './rows'
import { SinceLine } from './since'
import { SpeakBar } from './speak-bar'
import { TasksTile } from './tasks-tile'
import { useTaskDone } from './use-done'
import { useTodaySync } from './use-sync'
import { WaitingTile } from './waiting'
import {
  CONFIRM,
  DRAFT_PRE_READ,
  greetingLine,
  LOADING_TODAY,
  NOTHING_DUE_CALL,
  NOTHING_DUE_CALL_TOUCH,
  NOTHING_DUE_NEXT,
  NOTHING_DUE_NEXT_TOUCH,
  OPEN,
  OPEN_IN_HUBSPOT,
  OPEN_THE_DEAL,
  OPEN_THE_PRE_READ,
  OPEN_THE_TASK,
  PREP_A_CALL,
  putOffWords,
  SYNC_TASKS_NOTE,
  TODAY_FAILED,
  UNDO,
} from './words'
import { WORTH_ID, WorthTile } from './worth-a-call'
import { YourDayTile } from './your-day'

const TodayLogCall = lazy(() => import('./log-call'))

const NO_PICKS: readonly AccountPick[] = []

/**
 * Another project's item's one button (PLAN-V35 T1-4): its own word, else Open, to its own page.
 * None for a link that isn't a page of this app.
 */
function itemAct(item: TodayItem): RowAct | null {
  const to = itemHref(item)
  return to ? { label: item.button?.trim() || OPEN, to } : null
}

function rowSelector(id: string): string {
  return `[data-row="${CSS.escape(id)}"]`
}

/** A row on screen, never one that is leaving (it is inert while it fades). */
function rowElement(id: string | null): HTMLElement | null {
  if (!id) return null
  for (const row of document.querySelectorAll<HTMLElement>(rowSelector(id))) {
    if (!row.closest('[inert]')) return row
  }
  return null
}

function focusRow(id: string): boolean {
  const row = rowElement(id)
  if (!row) return false
  row.focus({ preventScroll: true })
  row.scrollIntoView({ block: 'nearest' })
  return true
}

/**
 * Where each tile sits, by the tiles there are (written out whole, so Tailwind finds each class).
 * Two columns from 576px of room, and the bento's six from 896px: Next up four wide with Your day
 * two wide beside it; the small tiles two a row under Next up; First calls, when the morning's
 * picks are there, then Worth a call, wide and last. A tile that isn't there leaves no hole: with
 * no First calls, every tile sits exactly where it did before.
 */
function layoutOf(yourDay: boolean, small: number, worth: boolean, calls = false) {
  const next = yourDay
    ? '@xl/today:col-span-2 @4xl/today:col-span-4'
    : '@xl/today:col-span-2 @4xl/today:col-span-6'
  const day = !yourDay
    ? ''
    : small === 0
      ? '@xl/today:col-span-2 @4xl/today:col-span-2'
      : small === 1
        ? '@4xl/today:col-span-2 @4xl/today:row-span-2'
        : small === 2
          ? '@xl/today:row-span-2 @4xl/today:col-span-2'
          : '@xl/today:row-span-3 @4xl/today:col-span-2 @4xl/today:row-span-2'
  const smallAt = (index: number): string => {
    if (yourDay) {
      if (small === 1) return '@4xl/today:col-span-4'
      // The third sits beside First calls or Worth a call, or takes the row when there is neither.
      if (index === 2 && !worth && !calls) return '@4xl/today:col-span-4'
      return '@4xl/today:col-span-2'
    }
    const odd = small % 2 === 1 && index === small - 1 ? '@xl/today:col-span-2' : ''
    const six =
      small === 3
        ? '@4xl/today:col-span-2'
        : small === 2
          ? '@4xl/today:col-span-3'
          : '@4xl/today:col-span-6'
    return cn(odd, six)
  }
  const whole = '@xl/today:col-span-2 @4xl/today:col-span-6'
  // The tile right after the small ones: beside the third of them, else the whole row.
  const after = yourDay && small === 3 ? '@xl/today:col-span-2 @4xl/today:col-span-4' : whole
  // First calls (PLAN-V35 T5-3) takes that place when it is there, and Worth a call the next row.
  return { next, day, smallAt, calls: after, worth: calls ? whole : after }
}

const GRID = 'grid grid-cols-1 gap-6 @xl/today:grid-cols-2 @4xl/today:grid-cols-6'

/** A tile the whole width of the grid, as My week's strip is, first on a laptop's page. */
const WHOLE = '@xl/today:col-span-2 @4xl/today:col-span-6'

/**
 * The page's shape while Today loads: its tiles, still, after 200ms, in the order they come, so
 * nothing jumps when Today answers (DESIGN.md "Check before showing any screen" 10).
 */
function TodayPending({ phone, canSend }: { phone: boolean; canSend: boolean }) {
  const layout = layoutOf(true, 2, true)
  const tile = (count: number, name: string, className?: string) => (
    <div
      data-slot="today-pending"
      data-tile={name}
      className={cn('rounded-lg border bg-card p-6', className)}
    >
      <SkeletonLines count={count} />
    </div>
  )
  if (phone) {
    // A phone's order (`TodayTiles`): Next up, the room of the header's buttons and of the Checked
    // line with Sync (`PhoneTools`), My week the whole width, the small tiles two by two, then
    // Your day.
    return (
      <Pending label={LOADING_TODAY}>
        <div className="flex flex-col gap-4">
          {tile(5, 'next-up')}
          <div data-slot="today-pending" data-tile="tools" className="flex flex-col gap-3">
            {canSend ? (
              <div className="flex gap-2">
                <Skeleton className="h-11 w-28" />
                <Skeleton className="h-11 w-36" />
              </div>
            ) : null}
            <div className="flex items-center gap-3">
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-11 w-20 shrink-0" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {tile(4, 'my-week', 'col-span-2')}
            {tile(3, 'tasks')}
            {tile(3, 'waiting')}
          </div>
          {tile(7, 'your-day')}
        </div>
      </Pending>
    )
  }
  return (
    <Pending label={LOADING_TODAY}>
      <div className="@container/today">
        <div className={GRID}>
          {tile(1, 'my-week', cn(WHOLE, 'p-4'))}
          {tile(5, 'next-up', layout.next)}
          {tile(7, 'your-day', layout.day)}
          {tile(3, 'tasks', layout.smallAt(0))}
          {tile(3, 'waiting', layout.smallAt(1))}
        </div>
      </div>
    </Pending>
  )
}

/** How to speak on a clear day (choice 27), or nothing for a Viewer, who sends nothing. */
function ClearHint({ noUser }: { noUser: boolean }) {
  const viewer = useIsViewer()
  const vOn = useVKeyOn()
  if (viewer) return null
  // No HubSpot user (PLAN-V23 choice 16): no tasks of their own, so the next step is a call.
  const next = noUser ? NOTHING_DUE_CALL : NOTHING_DUE_NEXT
  const touch = noUser ? NOTHING_DUE_CALL_TOUCH : NOTHING_DUE_NEXT_TOUCH
  // "Use V to speak" off (PLAN-V23 T4-1): the words name the Speak button instead.
  if (!vOn) return <>{touch}</>
  return (
    <>
      <span className="touch:hidden">{next}</span>
      <span className="hidden touch:inline">{touch}</span>
    </>
  )
}

function TodayTiles({
  today,
  day,
  picks,
  canResearch,
  onRetryTasks,
  tools,
}: {
  today: Today
  day: string
  /** My top 5 worth a call this month (PLAN-V29 T4-2): none without the Research tick. */
  picks: readonly AccountPick[]
  canResearch: boolean
  onRetryTasks: () => void
  /** On a phone, the header's buttons, Sync and the Checked line: under Next up (`PhoneTools`). */
  tools: ReactNode
}) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const viewer = useIsViewer()
  const phone = useMediaQuery(PHONE)
  const now = useMinute()
  const canCompanies = useCan('companies.companies')
  const canDraft = useCanWrite('companies.meetings')
  // Call prep opens for the Call prep tick, and not for a Viewer (as the server checks it).
  const canPrep = useCanWrite('companies.call_prep')
  const canLogCalls = useCanWrite('companies.call_logs')
  const callsOn = useCallNoteOptions(canLogCalls).data?.enabled === true
  const logOn = canLogCalls && callsOn
  const done = useTaskDone()
  const notNow = useNotNowToday()
  const startForm = useStartMeetingForm()
  const draftingId = startForm.isPending ? (startForm.variables.meeting_id ?? null) : null

  const [tomorrowOpen, setTomorrowOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [logging, setLogging] = useState<LogTarget | null>(null)
  const [logAsked, setLogAsked] = useState(false)
  // The task the panel shows: kept while it slides shut, so its words stay.
  const [panelTask, setPanelTask] = useState<TodayTask | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  // The row the panel was opened from: the focus goes on from it after a change made inside.
  const [panelFrom, setPanelFrom] = useState<string | null>(null)
  // The row Log call was opened from: the focus goes back to it as the panel closes.
  const [logFrom, setLogFrom] = useState<string | null>(null)

  const list = nextUpList(today, { picks, notNow, now })
  const { next, then } = nextUpOf(list)
  // What Next up's tile shows: another project's item beyond it is a row in Waiting on you.
  const onTile = onTileOf(next, then)
  const nextId = next ? NEXT_UP_ROW : null
  const rows = rowsOf(today, {
    next,
    then,
    tomorrowOpen,
    picks,
    tasksShown: phone ? 0 : TASKS_SHOWN,
    phone,
    day,
  })
  const ids = rows.map((row) => row.id)
  const active = rows.find((row) => row.id === activeId)

  // V on the active row, naming no company, uses its company (choice 8).
  const shownPage = onPageOfRow(active)
  const shownName = companyOf(active)?.name ?? null
  const companyKey = shownPage?.company_key ?? null
  const meetingId = shownPage?.meeting_id ?? null
  const formId = shownPage?.form_id ?? null
  useEffect(() => {
    if (!companyKey) return undefined
    showOnScreen({
      onPage: {
        company_key: companyKey,
        ...(meetingId ? { meeting_id: meetingId } : {}),
        ...(formId ? { form_id: formId } : {}),
      },
      names: shownName ? [shownName] : [],
    })
    return () => {
      showOnScreen(null)
    }
  }, [companyKey, meetingId, formId, shownName])

  const logWith = (company: TodayCompany, rowId: string | null): void => {
    setLogFrom(rowId)
    setPanelOpen(false)
    setLogAsked(true)
    setLogging({ companyKey: company.key, companyName: company.name })
  }

  /** As Log call closes: back to its row, if the row is still there (PLAN-V23 T4-3). */
  const backToRow = (): boolean => {
    const id = logFrom
    setLogFrom(null)
    if (!id || !rowElement(id)) return false
    setActiveId(id)
    return focusRow(id)
  }

  const openTask = (task: TodayTask, rowId: string | null): void => {
    if (rowId) setActiveId(rowId)
    setPanelFrom(rowId)
    setPanelTask(task)
    setPanelOpen(true)
  }

  /** As the panel closes on a laptop: back to the active row, unless Log call takes the focus. */
  const panelBack = (): boolean => {
    if (logFrom !== null) return true
    return activeId !== null && focusRow(activeId)
  }

  const draft = (meeting: TodayMeeting): void => {
    if (!meeting.id) return
    startForm.mutate(
      { meeting_id: meeting.id, where: 'unknown' },
      {
        onSuccess: (form) => {
          // The meeting has its pre-read now: Today shows it so on the way back.
          void client.invalidateQueries({ queryKey: todayKey() })
          void navigate(preReadHref(form.id))
        },
        onError: toastProblem,
      },
    )
  }

  // Next up's quiet line takes the focus once it has drawn, when Next up's last item left with the
  // focus and no row was left to take it. Only a focus lost with the article: never one moved on.
  const focusQuiet = useRef(false)
  useLayoutEffect(() => {
    if (!focusQuiet.current) return
    const quietLine = document.querySelector<HTMLElement>(NEXT_UP_QUIET)
    if (!quietLine) return
    focusQuiet.current = false
    if (document.activeElement === null || document.activeElement === document.body) {
      quietLine.focus({ preventScroll: true })
    }
  })

  /**
   * The focus doesn't leave with a row: it moves on to the next one. Next up stays while it has a
   * next item: its item changes under it, so the focus goes to Next up itself, not to a button that
   * may go. When its last item leaves (`leaves`: Done, or moved to another day; not Not now), its
   * article goes too. Then the focus moves on to the next row (never the same task's row in the
   * Tasks tile, which leaves as well), or with none, to Next up's quiet line once it has drawn.
   */
  const moveOnFrom = (id: string, leaves = true): void => {
    const focused = document.activeElement?.closest(rowSelector(id))
    if (activeId !== id && !focused) return
    if (isNextUpRow(id) && (!leaves || then.length > 0)) {
      focusRow(id)
      return
    }
    const same = isNextUpRow(id) ? next?.row.id : undefined
    const following = nextRowId(
      ids.filter((one) => one !== same),
      id,
    )
    setActiveId(following)
    if (following) focusRow(following)
    else if (isNextUpRow(id)) focusQuiet.current = true
  }

  const tickDone = (task: TodayTask, rowId: string): void => {
    moveOnFrom(rowId)
    done(task)
  }

  /** Not now (choice 22): the end of Next up's list for the rest of the day, with Undo. */
  const putOff = (item: NextUpItem): void => {
    // The item stays on the list, at its end: Next up always has one to show.
    moveOnFrom(NEXT_UP_ROW, false)
    putOffToday(item.id)
    toast(putOffWords(nextUpSays(item, day, now).title), {
      action: {
        label: UNDO,
        onClick: () => {
          bringBackToday(item.id)
        },
      },
    })
  }

  /** Next up's main button, by kind (choice 22). */
  const nextMainOf = (item: NextUpItem): RowAct | null => {
    const { row } = item
    const id = NEXT_UP_ROW
    switch (item.action) {
      case 'log_call': {
        const company = companyOf(row)
        if (company && logOn) {
          return {
            label: LOG_A_CALL,
            run: () => {
              logWith(company, id)
            },
            shortcut: 'L',
          }
        }
        if (row.kind === 'task') {
          return {
            label: OPEN_THE_TASK,
            run: () => {
              openTask(row.task, id)
            },
          }
        }
        if (company && canCompanies)
          return { label: OPEN_THE_COMPANY, to: companyHref(company.key) }
        return null
      }
      case 'open_pre_read':
        if (row.kind === 'meeting' && row.meeting.form) {
          return { label: OPEN_THE_PRE_READ, to: preReadHref(row.meeting.form.id) }
        }
        if (row.kind === 'pre_read') {
          return { label: OPEN_THE_PRE_READ, to: preReadHref(row.preRead.form_id) }
        }
        return null
      case 'draft_pre_read': {
        if (row.kind !== 'meeting' || !row.meeting.id || !canDraft) return null
        const { meeting } = row
        return {
          label: DRAFT_PRE_READ,
          run: () => {
            draft(meeting)
          },
          busy: draftingId === meeting.id,
        }
      }
      case 'open_deal':
        return row.kind === 'step' ? { label: OPEN_THE_DEAL, to: dealHref(row.step.id) } : null
      case 'confirm':
        return { label: CONFIRM, to: callLogsHref('to_confirm') }
      case 'open_item':
        return row.kind === 'item' ? itemAct(row.item) : null
    }
  }

  /** A tile row's main button: what Enter does, and Your day's one quiet button. */
  const mainOf = (row: TodayRow): RowAct | null => {
    switch (row.kind) {
      case 'meeting': {
        const { meeting } = row
        if (meeting.form) return { label: OPEN_THE_PRE_READ, to: preReadHref(meeting.form.id) }
        if (meeting.id && canDraft) {
          return {
            label: DRAFT_PRE_READ,
            run: () => {
              draft(meeting)
            },
            busy: draftingId === meeting.id,
          }
        }
        return null
      }
      case 'task':
        return {
          label: OPEN_THE_TASK,
          run: () => {
            openTask(row.task, row.id)
          },
        }
      case 'calls':
        return { label: OPEN, to: callLogsHref(row.tab) }
      case 'count':
        return { label: OPEN, to: row.to }
      case 'pre_read':
        return { label: OPEN_THE_PRE_READ, to: preReadHref(row.preRead.form_id) }
      case 'step':
        return { label: OPEN_THE_DEAL, to: dealHref(row.step.id) }
      case 'deal':
        if (canCompanies) return { label: OPEN, to: companyHref(row.deal.company.key) }
        return row.deal.hubspot_url ? { label: OPEN_IN_HUBSPOT, href: row.deal.hubspot_url } : null
      case 'pick':
        return canCompanies ? { label: OPEN, to: companyHref(row.pick.hubspot_id) } : null
      case 'move': {
        const href = moveHref(row.move)
        if (!href || (row.move.hubspot_id && !canCompanies)) return null
        return { label: OPEN, to: href }
      }
      case 'item':
        return itemAct(row.item)
      case 'first_call': {
        // The company's call prep, for whoever may prep a call; else its page.
        if (!canCompanies) return null
        const { key } = row.call.company
        return canPrep
          ? { label: PREP_A_CALL, to: prepHref(key) }
          : { label: OPEN, to: companyHref(key) }
      }
    }
  }

  const actOf = (row: TodayRow): RowAct | null =>
    next && row.id === nextId ? nextMainOf(next) : mainOf(row)

  const enter = (row: TodayRow): void => {
    const main = actOf(row)
    if (!main) return
    if ('to' in main) void navigate(main.to)
    else if ('href' in main) {
      // The same guard as the link button: only a plain web address opens.
      const safe = safeHref(main.href)
      if (safe) window.open(safe, '_blank', 'noopener,noreferrer')
    } else if (!main.busy) main.run()
  }

  const rowById = (id: string): TodayRow | undefined => rows.find((row) => row.id === id)

  useListKeyboard({
    enabled: ids.length > 0,
    ids,
    activeId,
    onActiveChange: (id) => {
      setActiveId(id)
      focusRow(id)
    },
    onOpen: (id) => {
      const row = rowById(id)
      if (row) enter(row)
    },
    letters: {
      d: (id) => {
        const row = rowById(id)
        if (row?.kind === 'task' && !viewer) tickDone(row.task, id)
      },
      l: (id) => {
        const company = companyOf(rowById(id))
        if (company && logOn) logWith(company, id)
      },
    },
  })

  const rowProps = (row: TodayRow): RowBase => ({
    id: row.id,
    active: row.id === activeId,
    onActivate: (id: string) => {
      if (activeId !== id) setActiveId(id)
    },
    main: mainOf(row),
    onEnter: () => {
      enter(row)
    },
  })

  const meetings = dayMeetings(today)
  const tasks = tasksForToday(today)
  const waiting = waitingRows(today, onTile)
  const worth = worthRows(today, picks)
  // Who to call today (PLAN-V35 T5-3): null, and no tile at all, when none were picked.
  const firstCalls = firstCallsOf(today, day)
  const callRows = firstCallRows(today, day)
  const week = today.my_week ?? null
  const clearDay = nothingToday(today)

  const showDay = sees(today, 'meetings')
  const showTasks = sees(today, 'tasks')
  const showWaiting = seesWaiting(today, onTile)
  // My week is never one of the small tiles: a strip first on a laptop, or a tile the whole width
  // on a phone (20 Dec 2026). So it changes nothing in the bento's places.
  const smallCount = [showTasks, showWaiting].filter(Boolean).length
  const layout = layoutOf(showDay, smallCount, worth.length > 0, callRows.length > 0)
  // Next up's task, for Done (choice 22): never for a Viewer, who can't change HubSpot.
  const nextTask = next?.then === 'done' && next.row.kind === 'task' ? next.row.task : null

  const nextUp = (
    <div className={phone ? undefined : layout.next}>
      <NextUpTile
        next={next}
        then={then}
        rowId={nextId}
        active={nextId !== null && activeId === nextId}
        onActivate={(id) => {
          if (activeId !== id) setActiveId(id)
        }}
        main={next ? nextMainOf(next) : null}
        onEnter={
          next
            ? () => {
                enter({ ...next.row, id: NEXT_UP_ROW })
              }
            : null
        }
        onDone={
          nextTask && nextId && !viewer
            ? () => {
                tickDone(nextTask, nextId)
              }
            : null
        }
        onNotNow={
          next?.then === 'not_now'
            ? () => {
                putOff(next)
              }
            : null
        }
        compact={phone}
        clearDay={clearDay}
        quiet={quietWordsOf(today)}
        hint={<ClearHint noUser={today.tasks_state === 'none'} />}
        day={day}
        now={now}
        canCompanies={canCompanies}
        onOpenTask={(task) => {
          openTask(task, null)
        }}
        onShowRow={(id) => {
          setActiveId(id)
          focusRow(id)
        }}
      />
    </div>
  )

  const yourDay = showDay ? (
    <YourDayTile
      className={phone ? undefined : layout.day}
      meetings={meetings.today}
      tomorrow={meetings.tomorrow}
      tomorrowOpen={tomorrowOpen}
      onTomorrowOpen={setTomorrowOpen}
      now={now}
      draftingId={draftingId}
      rowProps={rowProps}
    />
  ) : null

  const small: { key: string; node: (className: string | undefined) => ReactNode }[] = []
  if (showTasks) {
    small.push({
      key: 'tasks',
      node: (className) => (
        <TasksTile
          className={className}
          today={today}
          tasks={tasks}
          shown={TASKS_SHOWN}
          day={day}
          compact={phone}
          rowProps={rowProps}
          onDone={
            viewer
              ? null
              : (task) => {
                  tickDone(task, `task:${task.id}`)
                }
          }
          onOpen={(task) => {
            openTask(task, `task:${task.id}`)
          }}
          onRetry={onRetryTasks}
        />
      ),
    })
  }
  if (showWaiting) {
    small.push({
      key: 'waiting',
      node: (className) => (
        <WaitingTile className={className} rows={waiting} rowProps={rowProps} day={day} now={now} />
      ),
    })
  }
  // On a laptop, a strip first on the page, the whole width of the bento (Al-khair's ask, 20 Dec
  // 2026). On a phone, a tile the whole width of the number tiles, under Next up (his second ask).
  const weekTile = week ? (
    <MyWeekTile week={week} strip={!phone} className={phone ? 'col-span-2' : WHOLE} />
  ) : null

  const logOf = (row: TodayRow): (() => void) | null => {
    const company = companyOf(row)
    return company && logOn
      ? () => {
          logWith(company, row.id)
        }
      : null
  }

  const firstCallsTile = firstCalls ? (
    <FirstCallsTile
      className={phone ? undefined : layout.calls}
      calls={firstCalls}
      rows={callRows}
      rowProps={rowProps}
      logOf={logOf}
    />
  ) : null

  const worthTile = (
    <WorthTile
      className={phone ? undefined : layout.worth}
      rows={worth}
      rowProps={rowProps}
      logOf={logOf}
      seeAll={canResearch ? ACCOUNTS_HREF : null}
    />
  )

  return (
    <>
      {phone ? (
        <div data-slot="today-tiles" className="flex flex-col gap-4">
          {nextUp}
          {tools}
          {weekTile || small.length > 0 ? (
            // The number tiles, close together: My week, then Tasks and Waiting on you.
            <div className="grid grid-cols-2 gap-3">
              {weekTile}
              {small.map(({ key, node }, index) => (
                <div
                  key={key}
                  className={cn(
                    'flex min-w-0 *:flex-1',
                    small.length % 2 === 1 && index === small.length - 1 && 'col-span-2',
                  )}
                >
                  {node(undefined)}
                </div>
              ))}
            </div>
          ) : null}
          {yourDay}
          {firstCallsTile}
          {worthTile}
        </div>
      ) : (
        <div className="@container/today">
          <div data-slot="today-tiles" className={GRID}>
            {weekTile}
            {nextUp}
            {yourDay}
            {small.map(({ key, node }, index) => (
              <div key={key} className={cn('flex min-w-0 *:flex-1', layout.smallAt(index))}>
                {node(undefined)}
              </div>
            ))}
            {firstCallsTile}
            {worthTile}
          </div>
        </div>
      )}
      <TaskPanel
        taskId={panelOpen && panelTask ? panelTask.id : null}
        // Today's tasks are my own: whether I may change one is the panel's read's to say.
        start={panelTask ? { ...panelTask, can_change: true } : null}
        onClose={() => {
          setPanelOpen(false)
        }}
        onLogCall={
          logOn
            ? (company) => {
                logWith(company, panelFrom)
              }
            : null
        }
        onChanged={() => {
          if (panelFrom) moveOnFrom(panelFrom)
        }}
        focusBack={panelBack}
        returnFocus={() => rowElement(activeId)}
      />
      {logAsked ? (
        <Suspense fallback={null}>
          <TodayLogCall
            target={logging}
            onClose={() => {
              setLogging(null)
            }}
            focusBack={backToRow}
          />
        </Suspense>
      ) : null}
    </>
  )
}

/**
 * "Add task" and "Email the team" (PLAN-V23 T4-3): the review card, empty, for the rep to fill in.
 * Not for a Viewer, who sends nothing.
 */
function CardButtons() {
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="touch:h-11"
        onClick={() => {
          openCard({ kind: 'empty', action: 'task' })
        }}
      >
        <ListPlus aria-hidden="true" />
        {ADD_TASK}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="touch:h-11"
        onClick={() => {
          openCard({ kind: 'empty', action: 'email' })
        }}
      >
        <Mail aria-hidden="true" />
        {EMAIL_THE_TEAM}
      </Button>
    </>
  )
}

/**
 * On a phone (TBC at the look): "Add task" and "Email the team", then the Checked line with Sync
 * beside it, under Next up. In the header they pushed Next up's main button under Speak on a small
 * phone (375 by 667). "See all tasks" is left to the Tasks tab and the Tasks tile there.
 */
function PhoneTools({ canSend, sync }: { canSend: boolean; sync: MeetingsSync | null }) {
  if (!canSend && !sync) return null
  return (
    <div data-slot="today-tools" className="flex flex-col gap-3">
      {canSend ? (
        <div className="flex flex-wrap items-center gap-2">
          <CardButtons />
        </div>
      ) : null}
      {sync ? (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <SyncLine line={sync.line} />
          </div>
          <SyncButton sync={sync} note={SYNC_TASKS_NOTE} className="shrink-0" />
        </div>
      ) : null}
    </div>
  )
}

/** The greeting under the title, by first name, and Since yesterday under it. */
function Greeting({ today, worth }: { today: Today | undefined; worth: boolean }) {
  const me = useMe().data
  const name = me?.state === 'signed_in' ? firstName(me.user.name) : ''
  return (
    <>
      <span className="block">{greetingLine(greetingWord(new Date().getHours()), name)}</span>
      <SinceLine since={today?.since_yesterday} newsAnchor={worth ? `#${WORTH_ID}` : null} />
    </>
  )
}

/**
 * A read on its first try, never answered yet. One that failed once holds nothing up, even while it
 * retries. Answered once, it never holds the tiles again: a tile that mounts asks again for a read
 * that failed, and that new try must not hide the tiles that asked.
 */
function stillComing(read: { isFetched: boolean; failureCount: number }): boolean {
  return !read.isFetched && read.failureCount === 0
}

function TodayContent() {
  const today = useToday()
  const phone = useMediaQuery(PHONE)
  const day = melbourneDate()
  const sync = useTodaySync(today.data, day)
  // Whoever may send from the Assistant: the Call logs or Meetings tick, and not a Viewer.
  const canSend = useCanWrite('companies.call_logs', 'companies.meetings')
  // My top 5 worth a call this month (PLAN-V29 T4-2): read once here, only with the Research tick.
  const canResearch = useCan('companies.research')
  const picked = useAccountPicks(TODAY_PICKS, { enabled: canResearch })
  const picks: readonly AccountPick[] = canResearch ? (picked.data?.items ?? NO_PICKS) : NO_PICKS
  // Next up hangs on two more reads from our own database: the call notes' switches (its "Log a
  // call") and my picks (a company worth a call can be next, or in "Then:"). The tiles wait for
  // both, so Next up never changes under the pointer (DESIGN.md: nothing jumps while it loads).
  const canLogCalls = useCanWrite('companies.call_logs')
  const options = useCallNoteOptions(canLogCalls)
  const held = (canLogCalls && stillComing(options)) || (canResearch && stillComing(picked))
  // Sync reads HubSpot tasks: none for someone with no HubSpot user (PLAN-V23 choice 16).
  const syncs = today.data !== undefined && today.data.tasks_state !== 'none'
  const worth = today.data !== undefined && worthRows(today.data, picks).length > 0
  const failed = !today.data && today.error !== null
  // On a phone the header keeps its words only: its buttons come with the tiles, under Next up
  // (`PhoneTools`), and stay here only while there are no tiles to come (Today can't load).
  const actions = phone ? (
    failed && canSend ? (
      <CardButtons />
    ) : null
  ) : (
    <>
      {/* Whoever sees Today sees Tasks: the same ticks. */}
      <Button asChild variant="outline" className="touch:h-11">
        <Link to={TASKS_PATH}>
          {SEE_ALL_TASKS}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
      {canSend ? <CardButtons /> : null}
      {syncs ? <SyncButton sync={sync} note={SYNC_TASKS_NOTE} /> : null}
    </>
  )
  const header = (
    <PageHeader
      icon={ListTodo}
      tone="companies"
      title={TODAY}
      description={<Greeting today={today.data} worth={worth} />}
      actions={actions}
    />
  )
  if (!today.data || held) {
    return (
      <>
        {header}
        {failed ? (
          <ErrorState
            error={today.error}
            context={TODAY_FAILED}
            onRetry={() => void today.refetch()}
          />
        ) : (
          <>
            {/* The Checked line's room, so the tiles don't move when it comes. A phone's comes
                under Next up. */}
            {phone ? null : <div aria-hidden="true" className="min-h-5" />}
            <TodayPending phone={phone} canSend={canSend} />
          </>
        )}
      </>
    )
  }
  return (
    <>
      {header}
      {/* No Sync, no Checked line: an empty one would leave a gap. */}
      {syncs && !phone ? <SyncLine line={sync.line} /> : null}
      <TodayTiles
        today={today.data}
        day={day}
        picks={picks}
        canResearch={canResearch}
        onRetryTasks={sync.press}
        tools={phone ? <PhoneTools canSend={canSend} sync={syncs ? sync : null} /> : null}
      />
    </>
  )
}

export default function TodayPage() {
  return (
    <FeatureGuard feature={['companies.call_logs', 'companies.meetings']} page={TODAY}>
      <TodayContent />
      {/* From the first frame, while Today loads too: pinned late, it would hide the phone's Menu
          after the page had opened, and the top bar would jump (PLAN-V33 T5-4). */}
      <SpeakBar />
    </FeatureGuard>
  )
}
