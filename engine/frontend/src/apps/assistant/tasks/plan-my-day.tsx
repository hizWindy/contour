/**
 * Plan my day, at the top of Tasks (PLAN-V41 T3-5, choice 37): today's tasks in the gaps between my
 * meetings, in the order AI picked, each with how long it takes and why it is there.
 *
 * - **Open the first time I see it that day,** and folded after (`plan-seen.ts`). Folded, its line
 *   says what comes next.
 * - **A task's row** is the Tasks page's own: its words open the panel, J, K, Enter, D and L work on
 *   it, and a Done or a Move shows at once with Undo. Its one button is "Log a call" on a call with
 *   a company, and Done once that call is logged from here (`calls-logged.ts`): a logged call
 *   leaves its task open. On any other task it is Done. It stays in the plan once it is done or
 *   moved on, and says so.
 * - **"Didn't fit today"** lists what had no room, each with "Move to tomorrow" (on a Friday,
 *   Monday).
 * - **Times are in my own time zone,** as Calendar's are. A busy time never says what it is.
 * - **A meeting opens on Calendar** (`meetingHref`), for a person who can open that page.
 * - **"Plan the rest of my day"** makes it again from now. Code's own order shows in a few seconds,
 *   and AI's takes its place. Nothing in HubSpot changes. The button goes meanwhile, and the focus
 *   stays here: it goes to the title.
 * - **The server's plain lines** say what is missing: AI switched off, HubSpot not answering (with
 *   Try again), or a calendar that couldn't be read.
 * - With no plan, and none to make (a weekend, no HubSpot user), the section isn't there.
 *
 * It asks nothing by itself: `index.tsx` gives it the plan, as the page's keys need its rows too.
 */
import {
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  Cpu,
  ListTodo,
  Mail,
  Phone,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import { useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { MyDayPlan, PlannedItem, PlannedTask, TaskKind } from '@/api/types'
import { meetingHref, readMeetingKey } from '@/apps/calendar/address'
import { safeZone, timeWords, wallTime } from '@/apps/calendar/time'
import { AiWorking, aiTask } from '@/components/ai-working'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Skeleton } from '@/components/ui/skeleton'
import { weekdayOf } from '@/lib/due-date'
import { useHandOnFocus } from '@/lib/focus'
import { formatShortDate } from '@/lib/format'
import { useMinute } from '@/lib/use-minute'
import { cn } from '@/lib/utils'
import { useOpenable } from '@/shell/can-open'
import { KeyButton, RowShell } from '../today/row-shell'
import { DONE, KIND_WORDS, TRY_AGAIN } from '../today/words'
import { leftToDo, linesOf, moveDay, nextOf, planRowId } from './plan'
import type { PlanPlace } from './plan-place'
import {
  BUSY,
  countWords,
  DID_NOT_FIT,
  FREE,
  LOADING_PLAN,
  LOG_A_CALL,
  longDayWords,
  minutesWords,
  moreTasksWords,
  moveToWords,
  nextWords,
  NOT_PLANNED,
  PLAN_FAILED,
  PLAN_MY_DAY,
  PLAN_READY,
  PLAN_THE_REST,
  plannedAtWords,
  PLANNED_DONE,
  PLANNED_MOVED,
  planMeetingWords,
  untilWords,
} from './words'

const KIND_ICONS: Readonly<Record<TaskKind, LucideIcon>> = {
  call: Phone,
  email: Mail,
  todo: ListTodo,
}

/** What a row's buttons do: the Tasks page's own actions. */
export interface PlanActions {
  /** Opens the task's panel. */
  open: (task: PlannedTask, rowId: string) => void
  /** Ticks it done. Null: a Viewer, who only reads. */
  done: ((task: PlannedTask, rowId: string) => void) | null
  /** Moves it to the plan's next working day. Null: a Viewer. */
  move: ((task: PlannedTask, rowId: string) => void) | null
  /** Opens Log call with its company. Null: this person can't log calls. */
  log: ((task: PlannedTask, rowId: string) => void) | null
  /** The tasks whose call was logged from here: what is left to do is Done. */
  logged: ReadonlySet<string>
}

export interface PlanMyDayProps {
  plan: MyDayPlan
  /** One line that today isn't planned yet, with the button, instead of a plan. */
  asking: boolean
  today: string
  open: boolean
  onOpenChange: (open: boolean) => void
  activeId: string | null
  onActivate: (rowId: string) => void
  actions: PlanActions
  /** "Plan the rest of my day". Null: this person can't press it. */
  onPlan: (() => void) | null
  /** The press is on its way to the server. */
  asked: boolean
}

/** "9:00 am", in the person's own time zone. */
function clock(moment: string, zone: string): string {
  const wall = wallTime(moment, zone)
  return wall ? timeWords(wall.minutes) : ''
}

/** One line of the day: its time, then its words. The time's place is kept when it has none. */
function Line({ time, children }: { time: string | null; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="w-16 shrink-0 text-ui text-muted-foreground tabular-nums">{time}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/** A task: its type's icon, its subject, its company and length, and why it is here. */
function TaskLine({
  task,
  time,
  button,
  active,
  actions,
  onActivate,
}: {
  task: PlannedTask
  time: string | null
  /** The row's one button, while the task is open. */
  button: ReactNode
  active: boolean
  actions: PlanActions
  onActivate: (rowId: string) => void
}) {
  const subjectId = useId()
  const lineId = useId()
  const rowId = planRowId(task)
  const Icon = task.state === 'done' ? Check : KIND_ICONS[task.kind]
  const over = task.state !== 'open'
  const open = (): void => {
    actions.open(task, rowId)
  }
  return (
    <RowShell
      id={rowId}
      active={active}
      onActivate={onActivate}
      onEnter={open}
      labelledBy={subjectId}
      oneButton
      words={
        <Line time={time}>
          <button
            type="button"
            data-slot="open-task"
            aria-labelledby={subjectId}
            aria-describedby={lineId}
            onClick={open}
            className="group/open flex w-full min-w-0 items-start gap-3 rounded-sm text-left touch:min-h-11"
          >
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            {/* The words' column is a fixed width, so each row's reason starts at the same place. */}
            <span className="grid min-w-0 flex-1 gap-x-6 gap-y-0.5 @3xl:grid-cols-[--spacing(68)_minmax(0,1fr)] @4xl:grid-cols-[--spacing(96)_minmax(0,1fr)]">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span
                  id={subjectId}
                  className={cn(
                    'break-words decoration-input underline-offset-4 group-hover/open:underline',
                    over ? 'text-muted-foreground' : 'font-semibold text-foreground',
                  )}
                >
                  <span className="sr-only">{`${KIND_WORDS[task.kind]}:`}</span> {task.subject}
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
                  {task.company_name ? (
                    <span className="break-words">{task.company_name}</span>
                  ) : null}
                  <span>{minutesWords(task.minutes)}</span>
                </span>
              </span>
              <span
                id={lineId}
                className="min-w-0 text-caption text-pretty text-muted-foreground @3xl:pt-0.5"
              >
                {task.state === 'done'
                  ? PLANNED_DONE
                  : task.state === 'moved'
                    ? PLANNED_MOVED
                    : task.reason}
              </span>
            </span>
          </button>
        </Line>
      }
      buttons={over ? null : button}
    />
  )
}

/** A meeting, which opens on Calendar. A busy time, and a free one (in a plan with no task), don't. */
function TimeLine({ item, zone }: { item: PlannedItem; zone: string }) {
  const openable = useOpenable()
  const Icon = item.kind === 'meeting' ? CalendarDays : CalendarClock
  const meeting = item.kind === 'meeting'
  const key = meeting ? readMeetingKey(item.meeting?.key) : null
  const href = key ? openable(meetingHref(key.key)) : null
  const words = meeting
    ? planMeetingWords(item.meeting?.company_name)
    : item.kind === 'busy'
      ? BUSY
      : FREE
  return (
    <div data-slot="plan-time" className="px-4 py-3 text-ui sm:px-6">
      <Line time={clock(item.starts_at, zone)}>
        <div className="flex min-w-0 items-start gap-3">
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            {href ? (
              <Link
                to={href}
                className="rounded-sm break-words text-foreground underline decoration-input underline-offset-4 hover:decoration-current touch:-my-3 touch:inline-flex touch:min-h-11 touch:items-center"
              >
                {words}
              </Link>
            ) : (
              <span
                className={cn('break-words', meeting ? 'text-foreground' : 'text-muted-foreground')}
              >
                {words}
              </span>
            )}
            <span className="text-caption text-muted-foreground">
              {untilWords(clock(item.ends_at, zone))}
            </span>
          </p>
        </div>
      </Line>
    </div>
  )
}

const CARD = '@container flex flex-col divide-y overflow-hidden rounded-lg border bg-card'

/**
 * "Plan the rest of my day", or Try again. It goes while the plan is made: `onGone` says that the
 * focus went with it.
 */
function PlanButton({
  onPlan,
  asked,
  onGone,
  children,
}: {
  onPlan: () => void
  asked: boolean
  onGone: () => void
  children: ReactNode
}) {
  const own = useRef<HTMLButtonElement>(null)
  useHandOnFocus(own, onGone)
  return (
    <Button
      ref={own}
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-11 aria-disabled:opacity-50"
      // Marked off, not turned off, so the focus stays on it while the press is on its way.
      aria-disabled={asked || undefined}
      onClick={() => {
        if (!asked) onPlan()
      }}
    >
      {children}
    </Button>
  )
}

export function PlanMyDay({
  plan,
  asking,
  today,
  open,
  onOpenChange,
  activeId,
  onActivate,
  actions,
  onPlan,
  asked,
}: PlanMyDayProps) {
  const headingId = useId()
  const fitId = useId()
  const now = useMinute()
  const zone = safeZone(plan.time_zone)
  const making = plan.state === 'making'
  // A plan that was being made and is ready now: said once, as AiWorking's own line has gone.
  const [was, setWas] = useState(plan.state)
  const [said, setSaid] = useState('')
  if (was !== plan.state) {
    setWas(plan.state)
    setSaid(was === 'making' && plan.state === 'ready' ? PLAN_READY : '')
  }

  const title = useRef<HTMLButtonElement>(null)
  const press = (label: string, icon?: ReactNode): ReactNode =>
    onPlan && !making ? (
      <PlanButton
        onPlan={onPlan}
        asked={asked}
        onGone={() => {
          // Once it is drawn: before today's first plan, the title wasn't a button yet.
          queueMicrotask(() => {
            title.current?.focus({ preventScroll: true })
          })
        }}
      >
        {icon}
        {label}
      </PlanButton>
    ) : null

  if (asking) {
    return (
      <section
        data-slot="day-plan"
        aria-labelledby={headingId}
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-3 sm:px-6"
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={headingId} className="text-ui font-semibold text-foreground">
            {PLAN_MY_DAY}
          </h2>
          {/* A first try that went wrong says why, in the server's words. */}
          <p className="text-caption text-pretty text-muted-foreground">
            {plan.notes.length > 0 ? plan.notes.join(' ') : NOT_PLANNED}
          </p>
        </div>
        {press(PLAN_THE_REST)}
      </section>
    )
  }

  const lines = linesOf(plan)
  const left = leftToDo(plan)
  const next = open ? null : nextOf(plan, now)
  const written = plan.written_at ? clock(plan.written_at, zone) : ''
  const moveWords = moveToWords(moveDay(plan.move_to, today))

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} asChild>
      <section data-slot="day-plan" aria-labelledby={headingId} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 id={headingId} className="text-ui font-semibold text-foreground">
            {/* Its padding sits outside the column, so the chevron lines up with the page's edge. */}
            <CollapsibleTrigger asChild>
              <Button
                ref={title}
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-3 touch:h-11"
              >
                <ChevronRight
                  aria-hidden="true"
                  className={cn('transition-transform duration-150', open && 'rotate-90')}
                />
                {PLAN_MY_DAY}
                {/* With its tasks missing, nobody knows how many there are. */}
                {plan.tasks_missing ? null : (
                  <>
                    <span
                      aria-hidden="true"
                      className="font-normal text-muted-foreground tabular-nums"
                    >
                      {left}
                    </span>
                    <span className="sr-only">{`, ${countWords(left)}`}</span>
                  </>
                )}
              </Button>
            </CollapsibleTrigger>
          </h2>
          {written ? (
            <p className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
              {plan.ai_written ? <Cpu aria-hidden="true" className="size-3.5 shrink-0" /> : null}
              {plannedAtWords(plan.ai_written, written)}
            </p>
          ) : null}
          {/* A plan with its tasks missing has "Try again" under it: the same press. */}
          {plan.tasks_missing ? null : (
            <div className="ml-auto flex items-center max-sm:ml-0">{press(PLAN_THE_REST)}</div>
          )}
        </div>
        {next?.task ? (
          <p data-slot="plan-next" className="truncate text-ui text-muted-foreground">
            {nextWords(clock(next.starts_at, zone), next.task.subject)}
          </p>
        ) : null}
        {making ? (
          <div className="rounded-lg border bg-card p-4 sm:px-6">
            <AiWorking
              {...aiTask(
                'day_plan',
                longDayWords(weekdayOf(plan.day), formatShortDate(plan.day, plan.day)),
              )}
              state="working"
              stage={plan.stage}
            />
          </div>
        ) : null}
        {(plan.notes.length > 0 && open) || plan.tasks_missing ? (
          // Folded, only what is missing shows.
          <div data-slot="plan-notes" className="flex flex-col items-start gap-2">
            {plan.notes.map((note) => (
              <p key={note} className="text-ui text-pretty text-foreground">
                {note}
              </p>
            ))}
            {plan.tasks_missing ? press(TRY_AGAIN, <RotateCcw aria-hidden="true" />) : null}
          </div>
        ) : null}
        <CollapsibleContent>
          <div className="flex flex-col gap-4">
            {lines.length > 0 ? (
              <ul aria-labelledby={headingId} className={CARD}>
                {lines.map((item) => (
                  <li key={item.task?.id ?? `${item.kind} ${item.starts_at}`}>
                    {item.task ? (
                      <TaskLine
                        task={item.task}
                        time={clock(item.starts_at, zone)}
                        active={activeId === planRowId(item.task)}
                        actions={actions}
                        onActivate={onActivate}
                        button={<MainButton task={item.task} actions={actions} />}
                      />
                    ) : (
                      <TimeLine item={item} zone={zone} />
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            {plan.did_not_fit.length > 0 ? (
              <div className="flex flex-col gap-2">
                <h3 id={fitId} className="text-ui font-semibold text-foreground">
                  {DID_NOT_FIT}
                </h3>
                <ul aria-labelledby={fitId} className={CARD}>
                  {plan.did_not_fit.map((task) => (
                    <li key={task.id}>
                      <TaskLine
                        task={task}
                        time={null}
                        active={activeId === planRowId(task)}
                        actions={actions}
                        onActivate={onActivate}
                        button={<MoveButton task={task} words={moveWords} actions={actions} />}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {plan.more_tasks > 0 ? (
              <p data-slot="plan-more" className="text-caption text-muted-foreground">
                {moreTasksWords(plan.more_tasks)}
              </p>
            ) : null}
            {onPlan === null && plan.why_not ? (
              <p
                data-slot="plan-why-not"
                className="text-caption text-pretty text-muted-foreground"
              >
                {plan.why_not}
              </p>
            ) : null}
          </div>
        </CollapsibleContent>
        <p aria-live="polite" className="sr-only">
          {said}
        </p>
      </section>
    </Collapsible>
  )
}

/**
 * How tall the plan is folded, with what comes next under its title: two lines on a laptop, and a
 * third on a phone, where its button has its own.
 */
const ONE_LINE = 'min-h-30 sm:min-h-15 sm:touch:min-h-18'

/** At least as tall as the place held for it (`plan-place.ts`). */
function sized(size: PlanPlace['size']): { style?: CSSProperties; className?: string } {
  return size === 'line' ? { className: ONE_LINE } : { style: { minHeight: size } }
}

/** The plan is on its way: its place, in grey after 200 ms. A line for each row it had last time. */
export function PlanPending({ size }: { size: PlanPlace['size'] }) {
  const { style, className } = sized(size)
  const rows = size === 'line' ? 0 : Math.min(Math.floor(size / 72), 8)
  return (
    <Pending label={LOADING_PLAN}>
      <div data-slot="plan-pending" style={style} className={cn('flex flex-col gap-2', className)}>
        <div className="flex h-8 items-center touch:h-11">
          <Skeleton className="h-4 w-32" />
        </div>
        {rows > 1 ? (
          <div className="flex flex-1 flex-col rounded-lg border bg-card p-4 sm:px-6">
            <SkeletonLines count={rows} className="flex-1 justify-between" />
          </div>
        ) : (
          <SkeletonLines count={1} className="max-w-96" />
        )}
      </div>
    </Pending>
  )
}

/**
 * The plan's box. `hold`: the plan came after the list showed, so it stays within the place held
 * for it, and the list stays where it is. Null once the person folds or opens the plan.
 */
export function PlanBox({
  hold,
  measure,
  children,
}: {
  hold: PlanPlace['size'] | null
  measure: PlanPlace['measure']
  children: ReactNode
}) {
  return (
    <div ref={measure} data-slot="plan-box" {...(hold === null ? {} : sized(hold))}>
      {children}
    </div>
  )
}

/** The plan couldn't be read. The list under it has its own words for its own trouble. */
export function PlanFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      data-slot="day-plan-failed"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-3 sm:px-6"
    >
      <p className="text-ui text-foreground">{PLAN_FAILED}</p>
      <Button type="button" variant="outline" size="sm" className="touch:h-11" onClick={onRetry}>
        <RotateCcw aria-hidden="true" />
        {TRY_AGAIN}
      </Button>
    </div>
  )
}

/**
 * A planned task's one button: Log a call (L) on a call with a company that isn't logged yet, else
 * Done (D).
 */
function MainButton({ task, actions }: { task: PlannedTask; actions: PlanActions }) {
  const { done, log, logged } = actions
  const rowId = planRowId(task)
  const context = `: ${task.subject}`
  if (log && task.kind === 'call' && task.company_key && !logged.has(task.id)) {
    return (
      <KeyButton
        label={LOG_A_CALL}
        shortcut="L"
        context={context}
        onPress={() => {
          log(task, rowId)
        }}
      />
    )
  }
  if (!done) return null
  return (
    <KeyButton
      label={DONE}
      shortcut="D"
      context={context}
      onPress={() => {
        done(task, rowId)
      }}
    />
  )
}

/** "Move to tomorrow", on a task that didn't fit. */
function MoveButton({
  task,
  words,
  actions,
}: {
  task: PlannedTask
  words: string
  actions: PlanActions
}) {
  const { move } = actions
  if (!move) return null
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-11"
      onClick={() => {
        move(task, planRowId(task))
      }}
    >
      {words}
      <span className="sr-only">{`: ${task.subject}`}</span>
    </Button>
  )
}
