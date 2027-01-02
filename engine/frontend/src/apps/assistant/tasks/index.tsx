/**
 * Tasks (PLAN-V33 T3-4, choices 15 to 18 and 20), at /assistant/tasks, between Today and Meetings:
 * all my open HubSpot tasks of any date, with or without a due date, then the ones I finished
 * lately. Today stays the short "do now" list, with "See all tasks" to here. Opening it asks
 * Claude nothing, so it is free.
 *
 * - **First, Plan my day** (Mine only, PLAN-V41 T3-5, `plan-my-day.tsx`): today's tasks in the gaps
 *   between my meetings, folded once I've seen it. Its rows take part in J and K, before the
 *   groups' rows. The plan is read again after the list is, and after a Done or a Move, as only
 *   Tasks' own copy knows what has happened to a task since. As the page opens the two come in
 *   together, or the plan's place is held, so the list never moves under it (`plan-place.ts`).
 * - **At the top, the filters:** whose tasks (Mine, the default; My team; Assigned by me), then
 *   the types (Calls, Emails, To-dos: none picked is every type), and the search, by subject or
 *   company, which filters as you type, on the page: typing never waits on HubSpot. Each is in the
 *   address, so Back and a link keep them; the search goes there once typing stops (250ms) or the
 *   box is left. Assigned by me says what it can't show: "Tasks you gave through Contour. Tasks
 *   made in HubSpot itself don't show here."
 * - **Then the five groups:** Overdue, Today, This week (to Sunday, Melbourne time), Later and No
 *   date, soonest due first. A group with no task is left out. At the cap, "Showing the first 500
 *   tasks." goes over them, as the tasks left out are the oldest overdue ones. Then "Done lately"
 *   (Mine only), my tasks done in the last 14 days, folded until opened (TBC), each with Open
 *   again.
 * - **A task's row** opens its panel (`panel.tsx`): a side panel on a laptop, a sheet on a phone,
 *   with its main button by type, Done and Move it to. Done is on my own open task's row too.
 *   A teammate's task is read-only. Done, Open again and Move it to show at once, with Undo
 *   (`use-changes.ts`), and the focus moves on to the next row. With no row left, it goes to
 *   Done lately's button, else the empty line, never the page's body (`landingPlace`).
 * - **The keys,** as on Today (choice 20): J and K move, Enter opens the task's panel, D ticks it
 *   done, L logs a call with its company (Call logs' panel, as on Today), and V on a row that names
 *   no company uses the row's. None of them runs while a box has the focus.
 * - **Sync** reads the view from HubSpot again (`fresh=true`), and the line under the header says
 *   when it was read. When the tasks can't show, the server's sentence says why, with Try again
 *   where one more try may help.
 * - **Every state:** a still skeleton at the real size after 200ms, "No open tasks." in the serif
 *   voice, "No tasks match." with "Show all tasks" while a filter hides every open task, and the
 *   errors in plain words.
 * - **No read before the page opens** (TBC): the Assistant warms its other pages' first reads, but
 *   this page's first read can ask HubSpot for up to 500 tasks, so it waits to be opened.
 */
import { useQueryClient } from '@tanstack/react-query'
import { ChevronRight, ClipboardList, Info, RotateCcw, Search } from 'lucide-react'
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { NavigationType, useLocation, useNavigationType, useSearchParams } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import { dayPlanKey, planRestOfDay, useDayPlan, useTasks } from '@/api/hooks/assistant'
import { useCallNoteOptions } from '@/api/hooks/call-note-counts'
import type {
  AssistantTaskItem,
  AssistantTasks,
  PlannedTask,
  TaskKind,
  TasksView,
  TodayCompany,
} from '@/api/types'
import type { LogTarget } from '@/apps/companies/call-logs/log-call'
import { SyncButton, SyncLine } from '@/apps/companies/meetings/sync'
import { useCanWrite, useIsViewer } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { ChipGroup, ListExit, ListExitItem, Segmented } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { useDebounced } from '@/hooks/useDebounced'
import { useListKeyboard } from '@/hooks/useListKeyboard'
import { melbourneDate } from '@/lib/format'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { MAIN_ID } from '@/shell/in-frame'
import { SYNC_TASKS_NOTE, TRY_AGAIN } from '../today/words'
import { showOnScreen } from '../voice/on-screen'
import { TASKS, TASKS_PURPOSE } from '../words'
import { callsLogged, keepCallLogged } from './calls-logged'
import { TaskPanel, type TaskStart } from './panel'
import { readTasks, searchOf, writeTasks, type TasksAddress } from './params'
import { isPlanRow, mayHavePlan, plannedTasks, planRowId, shapeOf, taskOf } from './plan'
import { PlanBox, PlanFailed, PlanMyDay, PlanPending } from './plan-my-day'
import { usePlanPlace } from './plan-place'
import { isPlanSeen, markPlanSeen } from './plan-seen'
import { TaskRow } from './row'
import {
  doneRowId,
  filtering,
  groupsOf,
  KINDS,
  matches,
  nextRowId,
  rowIdsOf,
  taskIdOfRow,
  taskRowId,
  type TaskFilter,
  type TaskSection,
} from './rows'
import { useTaskChanges, type TaskRef } from './use-changes'
import { useTasksSync } from './use-sync'
import {
  ASSIGNED_NOTE,
  capWords,
  countWords,
  doneLatelyWords,
  EMPTY_NEXT,
  GROUP_WORDS,
  KIND_FILTER_WORDS,
  KINDS_LABEL,
  LOADING_TASKS,
  NO_HUBSPOT_USER_NEXT,
  NO_HUBSPOT_USER_TITLE,
  NO_MATCH_NEXT,
  NO_OPEN_TASKS,
  NO_TASKS_MATCH,
  SEARCH_TASKS,
  SHOW_ALL_TASKS,
  TASKS_FAILED,
  VIEW_WORDS,
  WHOSE_LABEL,
} from './words'

const TodayLogCall = lazy(() => import('../today/log-call'))

const VIEW_OPTIONS = (['mine', 'team', 'assigned'] as const).map((value) => ({
  value,
  label: VIEW_WORDS[value],
}))

const KIND_OPTIONS = KINDS.map((value) => ({ value, label: KIND_FILTER_WORDS[value] }))

const CARD = '@container flex flex-col divide-y overflow-hidden rounded-lg border bg-card'

function rowSelector(id: string): string {
  return `[data-row="${CSS.escape(id)}"]`
}

/** The first element on screen for `selector`, never one that is leaving (inert while it fades). */
function live(selector: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (!element.closest('[inert]')) return element
  }
  return null
}

function rowElement(id: string | null): HTMLElement | null {
  return id ? live(rowSelector(id)) : null
}

function focusOn(element: HTMLElement | null): boolean {
  if (!element) return false
  element.focus({ preventScroll: true })
  element.scrollIntoView({ block: 'nearest' })
  return true
}

function focusRow(id: string): boolean {
  return focusOn(rowElement(id))
}

/**
 * Where the focus goes when a change leaves no row to move on to (WCAG 2.4.3), never the page's
 * body, where J and K do nothing (the PLAN-V33 T3-5 check): the task itself while it is still
 * listed (moved to another day, or opened again), else Done lately's button, else the empty line,
 * else the page.
 */
function landingPlace(rowId: string): HTMLElement | null {
  const task = { id: taskIdOfRow(rowId) }
  return (
    rowElement(taskRowId(task)) ??
    rowElement(doneRowId(task)) ??
    live('[data-done-lately]') ??
    live('[data-slot="tasks-empty"]') ??
    document.getElementById(MAIN_ID)
  )
}

/** True when the focus went with a change: to the page's body, or still on the leaving row. */
function focusLost(rowId: string): boolean {
  const focused = document.activeElement
  return (
    focused === null ||
    focused === document.body ||
    focused.closest(`[inert], ${rowSelector(rowId)}`) !== null
  )
}

/**
 * A change that left no row to move on to: the focus lands once the page has drawn it, as the
 * leaving row is still there before that.
 */
interface Landing {
  /** The row the change was made on. */
  row: string
  /** The tasks before the change: once the page draws others, the change is drawn. */
  before: AssistantTasks | undefined
  /** Made in the task's panel: the focus lands as the panel closes, not before. */
  inPanel: boolean
}

/**
 * The address follows the search box this long after the last key, as Meetings' does (DESIGN.md
 * "Speed"). The list doesn't wait: it follows the box at once.
 */
const ADDRESS_SETTLE_MS = 250

/** The mark on the page's own changes to its address. */
const OWN_WRITE = { tasksPage: true } as const

/**
 * True when the page's address changed because the page wrote it: a replace with its mark. Back,
 * Forward and a link are someone else's, even to an address the page once wrote.
 */
function ownWrite(state: unknown, type: NavigationType): boolean {
  return (
    type === NavigationType.Replace &&
    typeof state === 'object' &&
    state !== null &&
    'tasksPage' in state
  )
}

/** The search box: it filters at once, as you type (choice 17). */
function SearchBox({
  value,
  onChange,
  onBlur,
}: {
  value: string
  onChange: (q: string) => void
  onBlur: () => void
}) {
  return (
    <div className="relative w-72 max-sm:w-full">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={SEARCH_TASKS}
        placeholder={SEARCH_TASKS}
        // 16px text on a touch screen or a phone, so an iPhone doesn't zoom in on focus.
        className="pl-8 touch:pl-9 touch:text-body max-sm:text-body"
        value={value}
        maxLength={200}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        onBlur={onBlur}
      />
    </div>
  )
}

/** Why the tasks can't show, or show from an earlier read: the server's sentence. */
function TasksSentence({ tasks, onRetry }: { tasks: AssistantTasks; onRetry: () => void }) {
  const sentence = tasks.sentence?.trim()
  if (!sentence) return null
  // A read that failed, or a key that can't read tasks: one more try may help. The rest can't.
  const retry = tasks.state === 'failed' || tasks.state === 'no_access'
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border bg-card p-4">
      <p role="status" data-slot="tasks-sentence" className="text-ui text-foreground">
        {sentence}
      </p>
      {retry ? (
        <Button type="button" variant="outline" size="sm" className="touch:h-11" onClick={onRetry}>
          <RotateCcw aria-hidden="true" />
          {TRY_AGAIN}
        </Button>
      ) : null}
    </div>
  )
}

/** The page's shape while the tasks load: two groups of rows, still, after 200ms. */
function TasksPending() {
  return (
    <Pending label={LOADING_TASKS}>
      <div className="flex flex-col gap-6">
        {[3, 4].map((count) => (
          <div key={count} className="flex flex-col gap-2">
            <SkeletonLines count={1} className="w-32" />
            <div className="rounded-lg border bg-card p-4">
              <SkeletonLines count={count} />
            </div>
          </div>
        ))}
      </div>
    </Pending>
  )
}

type RowOf = (task: AssistantTaskItem, rowId: string) => ReactNode

/** A group's title and count, then its rows in one card. Not a landmark each. */
function Group({ section, row }: { section: TaskSection; row: RowOf }) {
  const headingId = useId()
  const count = section.tasks.length
  return (
    <div data-slot="task-group" className="flex flex-col gap-2">
      <h2
        id={headingId}
        className="flex items-baseline gap-2 text-ui font-semibold text-foreground"
      >
        {GROUP_WORDS[section.group]}
        <span aria-hidden="true" className="font-normal text-muted-foreground tabular-nums">
          {count}
        </span>
        <span className="sr-only">{`, ${countWords(count)}`}</span>
      </h2>
      <ListExit aria-labelledby={headingId} className={CARD}>
        {section.tasks.map((task) => (
          <ListExitItem key={task.id}>{row(task, taskRowId(task))}</ListExitItem>
        ))}
      </ListExit>
    </div>
  )
}

/** Done lately (Mine only): folded until opened (TBC), each task with Open again. */
function DoneLately({
  done,
  open,
  onOpenChange,
  row,
}: {
  done: AssistantTaskItem[]
  open: boolean
  onOpenChange: (open: boolean) => void
  row: RowOf
}) {
  const headingId = useId()
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-ui font-semibold text-foreground">
        {/* Its padding sits outside the column, so the chevron lines up with the group titles. */}
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-3 touch:h-11"
            // Where the focus goes when the last open task is done (`landingPlace`).
            data-done-lately
          >
            <ChevronRight
              aria-hidden="true"
              className={cn('transition-transform duration-150', open && 'rotate-90')}
            />
            {doneLatelyWords(done.length)}
          </Button>
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent>
        <ListExit aria-labelledby={headingId} className={CARD}>
          {done.map((task) => (
            <ListExitItem key={task.id}>{row(task, doneRowId(task))}</ListExitItem>
          ))}
        </ListExit>
      </CollapsibleContent>
    </Collapsible>
  )
}

function TasksContent() {
  const [params, setParams] = useSearchParams()
  const address = readTasks(params)
  const location = useLocation()
  const navigationType = useNavigationType()
  const signIn = useMe().data
  // Whose tasks needs a "me": with sign-in off there is none, so the choice is left out.
  const signedOff = signIn?.state === 'off'
  const view: TasksView = signedOff ? 'mine' : address.view
  const day = melbourneDate()
  const list = useTasks(view)
  const sync = useTasksSync(list.data, view, day)
  const viewer = useIsViewer()
  const canLogCalls = useCanWrite('companies.call_logs')
  const callsOn = useCallNoteOptions(canLogCalls).data?.enabled === true
  const logOn = canLogCalls && callsOn
  const changes = useTaskChanges()

  const data = list.data?.view === view ? list.data : undefined

  // Plan my day (Mine only). With sign-in off there is no "me", so nobody's day to plan.
  const client = useQueryClient()
  const person = signIn?.state === 'signed_in' ? signIn.user.id : null
  const planRead = useDayPlan(view === 'mine' && person !== null)
  const plan = view === 'mine' ? planRead.data : undefined
  const planShape = shapeOf(plan, !viewer)
  const [planSeen] = useState(() => person === null || isPlanSeen(person, day))
  const [planFold, setPlanFold] = useState<boolean | null>(null)
  // While the page loads, the plan and the list come in together, or its place is held.
  const planComing =
    view === 'mine' &&
    person !== null &&
    planRead.isPending &&
    mayHavePlan(day, data?.state ?? null)
  const place = usePlanPlace({
    who: person,
    seen: planSeen,
    coming: planComing,
    listHere: view === 'mine' && (data !== undefined || list.isError),
  })
  const planOpen = planFold ?? (!planSeen && !place.folded)
  const planShown = planShape === 'plan' && planOpen
  const planned = plan && planShown ? plannedTasks(plan) : []
  const planHold = place.late && planFold === null ? place.size : null
  const [planAsked, setPlanAsked] = useState(false)
  const planLooked = planShown && place.measured
  useEffect(() => {
    if (planLooked && person && plan?.state === 'ready') markPlanSeen(person, plan.day)
  }, [planLooked, person, plan])

  // The search box: the list follows what is typed at once, and the address follows once typing
  // stops (Back keeps it). When the address changes by itself (Back, a link), the box follows it.
  // The page's own writes never put words in the box: one that lands late would take the letters
  // typed since (the PLAN-V33 T3-5 check).
  const [typed, setTyped] = useState(address.q)
  const [seen, setSeen] = useState(address.q)
  if (address.q !== seen) {
    setSeen(address.q)
    if (!ownWrite(location.state, navigationType)) setTyped(address.q)
  }
  const filter: TaskFilter = { kinds: address.kinds, q: typed }

  const [doneOpen, setDoneOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  // The row whose task the panel shows, or null while it is shut.
  const [openRow, setOpenRow] = useState<string | null>(null)
  const [logging, setLogging] = useState<LogTarget | null>(null)
  const [logAsked, setLogAsked] = useState(false)
  const [logged, setLogged] = useState(callsLogged)
  // The row Log call was opened from: the focus goes back to it as Log call closes.
  const logRow = useRef<string | null>(null)

  /** Writes the address, with the box's words unless `next` says others, and the page's mark. */
  const change = (next: Partial<TasksAddress>): void => {
    setParams((current) => writeTasks(current, { q: typed, ...next }), {
      replace: true,
      preventScrollReset: true,
      state: OWN_WRITE,
    })
  }

  /** The box's words into the address, once typing stops or the box is left. */
  const writeSearch = (q: string): void => {
    if (searchOf(q) !== address.q) change({ q })
  }
  const settled = useDebounced(typed, ADDRESS_SETTLE_MS)
  const settle = useEffectEvent((q: string) => {
    writeSearch(q)
  })
  useEffect(() => {
    settle(settled)
  }, [settled])

  const open = data ? data.tasks.filter((task) => matches(task, filter)) : []
  const sections = groupsOf(open)
  const done = data && view === 'mine' ? data.done.filter((task) => matches(task, filter)) : []
  const ids = [...planned.map(planRowId), ...rowIdsOf(sections, doneOpen ? done : [])]
  const plannedBy = (rowId: string): PlannedTask | undefined =>
    isPlanRow(rowId) ? planned.find((task) => task.id === taskIdOfRow(rowId)) : undefined
  const byRow = (rowId: string): TaskStart | undefined => {
    const inPlan = plannedBy(rowId)
    if (inPlan) return taskOf(inPlan, day)
    const taskId = taskIdOfRow(rowId)
    const pool = rowId.startsWith('done:') ? done : open
    return pool.find((task) => task.id === taskId)
  }
  /** The row's task is mine and still to do, so D ticks it done. */
  const canTick = (rowId: string, task: TaskStart): boolean =>
    !viewer &&
    task.can_change === true &&
    !task.done_at &&
    (!isPlanRow(rowId) || plannedBy(rowId)?.state === 'open')
  const active = activeId ? byRow(activeId) : undefined
  const openId = openRow ? taskIdOfRow(openRow) : null
  const openTask = openRow ? (byRow(openRow) ?? null) : null

  // V on the active row, naming no company, uses its company (choice 20, as on Today).
  const companyKey = active?.company?.key ?? null
  const companyName = active?.company?.name ?? null
  useEffect(() => {
    if (!companyKey) return undefined
    showOnScreen({ onPage: { company_key: companyKey }, names: companyName ? [companyName] : [] })
    return () => {
      showOnScreen(null)
    }
  }, [companyKey, companyName])

  // Only the list knows what has happened to a planned task since: read after it, the plan says so.
  const checkedAt = view === 'mine' ? data?.checked_at : undefined
  useEffect(() => {
    if (checkedAt) void client.invalidateQueries({ queryKey: dayPlanKey() })
  }, [client, checkedAt])

  /** "Plan the rest of my day": the server answers at once, and the section shows the steps. */
  const planNow = (): void => {
    setPlanAsked(true)
    setPlanFold(true)
    planRestOfDay(client)
      .catch((error: unknown) => {
        toastProblem(error)
        void client.invalidateQueries({ queryKey: dayPlanKey() })
      })
      .finally(() => {
        setPlanAsked(false)
      })
  }

  // A change that left no row to move on to (see `Landing`).
  const landing = useRef<Landing | null>(null)
  useEffect(() => {
    const waiting = landing.current
    if (!waiting || waiting.inPanel || data === waiting.before) return
    landing.current = null
    if (focusLost(waiting.row)) focusOn(landingPlace(waiting.row))
  })

  /**
   * The focus doesn't leave with a row: it moves on to the next one (the one before, after the
   * last). With no row left to move on to, it lands where `landingPlace` says.
   */
  const moveOnFrom = (rowId: string, inPanel = false): void => {
    const next = nextRowId(ids, rowId)
    const focused = document.activeElement?.closest(rowSelector(rowId))
    if (activeId === rowId || focused) {
      setActiveId(next)
      if (next) focusRow(next)
      else landing.current = { row: rowId, before: data, inPanel }
    }
  }

  /**
   * As the panel closes after a change made in it left no row to move on to: where the focus
   * goes. The change is drawn by then: it shows at once, in the same click as the close.
   */
  const landFromPanel = (): HTMLElement | null => {
    const waiting = landing.current
    landing.current = null
    return waiting ? landingPlace(waiting.row) : null
  }

  const openPanel = (rowId: string): void => {
    landing.current = null
    setActiveId(rowId)
    setOpenRow(rowId)
  }

  const logWith = (company: TodayCompany, rowId: string | null): void => {
    logRow.current = rowId
    setOpenRow(null)
    setLogAsked(true)
    setLogging({ companyKey: company.key, companyName: company.name })
  }

  /** A call was saved: a planned task it was logged from has only its Done left. */
  const callSaved = (): void => {
    const rowId = logRow.current
    if (rowId && isPlanRow(rowId)) setLogged(keepCallLogged(taskIdOfRow(rowId)))
  }

  /** As Log call closes: back to its row, if the row is still there (as Today). */
  const backToRow = (): boolean => {
    const rowId = logRow.current
    logRow.current = null
    if (!rowId || !rowElement(rowId)) return false
    setActiveId(rowId)
    return focusRow(rowId)
  }

  /** As the panel closes on a laptop: back to the active row, unless Log call takes the focus. */
  const panelBack = (): boolean => {
    if (logRow.current !== null) return true
    if (landing.current?.inPanel) {
      focusOn(landFromPanel())
      return true
    }
    return activeId !== null && focusRow(activeId)
  }

  /** J and K pressed in the panel, on a laptop: they move on the list, as `useListKeyboard`'s do. */
  const moveFromPanel = (key: 'j' | 'k'): void => {
    const index = activeId ? ids.indexOf(activeId) : -1
    const to = key === 'j' ? index + 1 : Math.max(0, index - 1)
    const rowId = ids[Math.min(ids.length - 1, to)]
    if (rowId === undefined || rowId === activeId) return
    setActiveId(rowId)
    focusRow(rowId)
  }

  const tickDone = (task: TaskRef, rowId: string): void => {
    moveOnFrom(rowId)
    changes.done(task, rowId)
  }

  const reopen = (task: AssistantTaskItem, rowId: string): void => {
    moveOnFrom(rowId)
    changes.openAgain(task, rowId)
  }

  useListKeyboard({
    enabled: ids.length > 0 && !place.waiting,
    ids,
    activeId,
    onActiveChange: (rowId) => {
      setActiveId(rowId)
      focusRow(rowId)
    },
    onOpen: openPanel,
    letters: {
      d: (rowId) => {
        const task = byRow(rowId)
        if (task && canTick(rowId, task)) tickDone(task, rowId)
      },
      l: (rowId) => {
        const company = byRow(rowId)?.company
        if (company && logOn) logWith(company, rowId)
      },
    },
  })

  const row: RowOf = (task, rowId) => {
    const mine = task.can_change && !viewer
    return (
      <TaskRow
        task={task}
        rowId={rowId}
        active={rowId === activeId}
        onActivate={(id) => {
          if (activeId !== id) setActiveId(id)
        }}
        onOpen={() => {
          openPanel(rowId)
        }}
        today={day}
        showOwner={view !== 'mine'}
        onDone={
          mine && !task.done_at
            ? () => {
                tickDone(task, rowId)
              }
            : null
        }
        onOpenAgain={
          mine && task.done_at
            ? () => {
                reopen(task, rowId)
              }
            : null
        }
      />
    )
  }

  const clearFilters = (): void => {
    setTyped('')
    change({ kinds: [], q: '' })
  }

  let content: ReactNode
  if (place.waiting) {
    content = <TasksPending />
  } else if (list.error && !data) {
    content = (
      <ErrorState error={list.error} context={TASKS_FAILED} onRetry={() => void list.refetch()} />
    )
  } else if (!data) {
    content = <TasksPending />
  } else {
    // No HubSpot user (as Today, PLAN-V23 choice 16): no tasks of their own, and nothing to fix.
    const noUser = data.state === 'none' && view !== 'assigned'
    // The tasks were read, and there was someone to read them for (My team needs a team).
    const read = data.state === 'ok' && (view !== 'team' || data.team_state === 'ready')
    let empty: ReactNode = null
    if (noUser) {
      empty = (
        <EmptyState
          title={NO_HUBSPOT_USER_TITLE}
          description={NO_HUBSPOT_USER_NEXT}
          action={
            <Button
              type="button"
              variant="outline"
              className="touch:h-11"
              onClick={() => {
                change({ view: 'assigned' })
              }}
            >
              {VIEW_WORDS.assigned}
            </Button>
          }
        />
      )
    } else if (data.tasks.length === 0) {
      if (read) empty = <EmptyState title={NO_OPEN_TASKS} description={EMPTY_NEXT[view]} />
    } else if (open.length === 0 && filtering(filter)) {
      empty = (
        <EmptyState
          title={NO_TASKS_MATCH}
          description={NO_MATCH_NEXT}
          action={
            <Button type="button" variant="outline" className="touch:h-11" onClick={clearFilters}>
              {SHOW_ALL_TASKS}
            </Button>
          }
        />
      )
    }
    content = (
      <div className="flex flex-col gap-6">
        <TasksSentence tasks={data} onRetry={sync.press} />
        {data.more > 0 ? (
          <p data-slot="tasks-cap" className="text-caption text-muted-foreground">
            {capWords(data.cap)}
          </p>
        ) : null}
        {empty ? (
          // The focus can land here, when the last open task leaves (`landingPlace`).
          <div data-slot="tasks-empty" tabIndex={-1} className="outline-none">
            {empty}
          </div>
        ) : null}
        {/* A group leaves with its last task, fading as a row does, so nothing jumps. Not a list
            for a screen reader: each group is a list of its own, under its title. */}
        <ListExit role="none" className="flex flex-col gap-6">
          {sections.map((section) => (
            <ListExitItem key={section.group} role="none">
              <Group section={section} row={row} />
            </ListExitItem>
          ))}
          {done.length > 0 ? (
            <ListExitItem key="done" role="none">
              <DoneLately done={done} open={doneOpen} onOpenChange={setDoneOpen} row={row} />
            </ListExitItem>
          ) : null}
        </ListExit>
      </div>
    )
  }

  // Sync reads HubSpot's tasks: none for someone with no HubSpot user, but on Assigned by me.
  const syncs = data !== undefined && !(data.state === 'none' && view !== 'assigned')
  // Its button is there while the tasks load, so a phone's header doesn't grow when they come.
  const syncToCome = data === undefined && !list.isError

  return (
    <>
      <PageHeader
        icon={ClipboardList}
        tone="companies"
        title={TASKS}
        description={TASKS_PURPOSE}
        actions={
          syncs || syncToCome ? (
            <SyncButton
              sync={syncToCome ? { ...sync, disabled: true } : sync}
              note={SYNC_TASKS_NOTE}
            />
          ) : null
        }
      />
      {syncs ? (
        <SyncLine line={sync.line} />
      ) : data ? null : (
        // The Checked line's room while the tasks load, so the list doesn't move when it comes.
        <div aria-hidden="true" className="min-h-5" />
      )}
      {planComing ? (
        <PlanPending size={place.size} />
      ) : plan && planShape !== 'nothing' ? (
        <PlanBox measure={place.measure} hold={planHold}>
          <PlanMyDay
            plan={plan}
            asking={planShape === 'ask'}
            today={day}
            open={planOpen}
            onOpenChange={setPlanFold}
            activeId={activeId}
            onActivate={(id) => {
              if (activeId !== id) setActiveId(id)
            }}
            actions={{
              open: (_, rowId) => {
                openPanel(rowId)
              },
              done: viewer ? null : tickDone,
              move: viewer
                ? null
                : (task, rowId) => {
                    moveOnFrom(rowId)
                    changes.move(task, plan.move_to, rowId)
                  },
              log: logOn
                ? (task, rowId) => {
                    const company = taskOf(task, day).company
                    if (company) logWith(company, rowId)
                  }
                : null,
              logged,
            }}
            onPlan={!viewer && plan.can_plan ? planNow : null}
            asked={planAsked}
          />
        </PlanBox>
      ) : planRead.isError && !plan && view === 'mine' && data ? (
        // With the list down too, the list's own error is enough.
        <PlanBox measure={place.measure} hold={planHold}>
          <PlanFailed onRetry={() => void planRead.refetch()} />
        </PlanBox>
      ) : null}
      {/* As the page opens, the filters wait for their place: the plan above them settles it. */}
      <div
        data-slot="tasks-toolbar"
        className={cn('flex flex-wrap items-center gap-3', place.opening && 'invisible')}
      >
        {signedOff ? null : (
          <Segmented
            aria-label={WHOSE_LABEL}
            options={VIEW_OPTIONS}
            value={view}
            onChange={(next) => {
              // Another view lists other tasks: the panel and the active mark start afresh.
              setOpenRow(null)
              setActiveId(null)
              change({ view: next })
            }}
          />
        )}
        <ChipGroup<TaskKind>
          aria-label={KINDS_LABEL}
          options={KIND_OPTIONS}
          value={address.kinds}
          onChange={(kinds) => {
            change({ kinds })
          }}
        />
        <SearchBox
          value={typed}
          onChange={setTyped}
          // Leaving the box writes the address at once, so a page opened right after typing
          // comes back to this search.
          onBlur={() => {
            writeSearch(typed)
          }}
        />
      </div>
      {view === 'assigned' ? (
        <p
          data-slot="assigned-note"
          className="flex items-start gap-2 text-ui text-muted-foreground"
        >
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {ASSIGNED_NOTE}
        </p>
      ) : null}
      <div key={view} data-slot="tasks-view" className="animate-in duration-250 fade-in-0">
        {content}
      </div>
      <TaskPanel
        taskId={openId}
        start={openTask}
        onClose={() => {
          setOpenRow(null)
        }}
        onLogCall={
          logOn
            ? (company) => {
                logWith(company, openRow)
              }
            : null
        }
        row={openRow}
        onChanged={(taskId) => {
          if (openRow && taskIdOfRow(openRow) === taskId) moveOnFrom(openRow, true)
        }}
        focusBack={panelBack}
        returnFocus={() => (landing.current?.inPanel ? landFromPanel() : rowElement(activeId))}
        onListKey={moveFromPanel}
      />
      {logAsked ? (
        <Suspense fallback={null}>
          <TodayLogCall
            target={logging}
            onClose={() => {
              setLogging(null)
            }}
            onSaved={callSaved}
            focusBack={backToRow}
          />
        </Suspense>
      ) : null}
    </>
  )
}

export default function TasksPage() {
  return (
    <FeatureGuard feature={['companies.call_logs', 'companies.meetings']} page={TASKS}>
      <TasksContent />
    </FeatureGuard>
  )
}
