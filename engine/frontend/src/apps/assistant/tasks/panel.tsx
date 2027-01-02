/**
 * One task's panel (PLAN-V33 T3-4, choice 18): a side panel from the right on a laptop (576px, as
 * call prep's), and a sheet from the bottom on a phone (`BottomSheet`). The Tasks page opens it on
 * the task picked; Today can open one too (Part 4): give it a task's id, and what the page already
 * shows of it (`start`), which it draws at once while its facts load.
 *
 * Top to bottom, the action first (DESIGN.md "A deal's page starts with the action"):
 * - **A teammate's task is read-only:** "Only Jo Sample can change this task." It has no Done, no
 *   Move it to and no main button of its own.
 * - **One main button by type,** the panel's one Navy button: Log a call (a call task: as L does on
 *   Today, the page opens Call logs' panel), Write the email (an email task: the task in HubSpot,
 *   as Contour sends no email itself, TBC at the look), or Open the company (a to-do: its page).
 *   A task that can't take its own falls back to Open the company, then Open in HubSpot.
 * - **Done** (D), or **Open again** for a task in Done lately; then **Move it to:** Tomorrow, Next
 *   Monday, or Pick a day, from a calendar. Each shows at once with Undo (`use-changes.ts`), then
 *   the panel closes and the page moves its focus on (`onChanged`).
 * - **The facts:** when it is due, the company, its last contact, the deal (name, stage and
 *   amount), the owner, and who made it when Contour knows. Then the task's note, read from
 *   HubSpot for this task only, as plain text with no email address or phone number.
 *
 * - **On a laptop the list stays usable beside it:** it doesn't block the page, so a click on
 *   another task, or Enter on another row, shows that one. J and K move on the list from in it
 *   too, when the page gives `onListKey` (Tasks does): the focus goes to the new row, and the
 *   panel stays on its task until Enter there. Esc or Close shuts it, and the page puts the focus
 *   back on the row. V works over it, and a command that names no company uses the task's
 *   company. D, L, J and K work in it, outside a box.
 * - **On a phone it holds the screen:** Back, Esc, a tap outside and Close shut it, and the focus
 *   goes back to the row. J and K do nothing in it, as the list is out of sight.
 * - **Every state:** the start's words at once, the facts as a still skeleton after 200ms, and the
 *   facts' failure in plain words, with Try again. The buttons work through all of it.
 */
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  CalendarDays,
  ExternalLink,
  ListTodo,
  Lock,
  Mail,
  NotebookPen,
  Phone,
  type LucideIcon,
} from 'lucide-react'
import { lazy, Suspense, useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { taskPanelKey, useTaskPanel } from '@/api/hooks/assistant'
import type {
  AssistantTaskItem,
  AssistantTaskPanel,
  TaskDeal,
  TaskGroup,
  TaskKind,
  TodayCompany,
} from '@/api/types'
import { closeVoiceBar, isVoiceBarOpen } from '@/apps/assistant/voice/store'
import { agoWords } from '@/apps/companies/dates'
import { dayText } from '@/apps/companies/meetings/words'
import { useCan, useIsViewer } from '@/auth/can'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { BottomSheet } from '@/components/bottom-sheet'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { isTyping } from '@/lib/is-typing'
import { Skeleton } from '@/components/ui/skeleton'
import { melbourneDate } from '@/lib/format'
import { safeHref } from '@/lib/safe-href'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { companyHref, dealHref } from '../today/rows'
import { DONE, KIND_WORDS, NEW_TAB, OPEN_IN_HUBSPOT } from '../today/words'
import { listedTask } from './cache'
import { DueLine } from './due-line'
import { calendarDate, calendarDay, groupOn, nextMondayOf, tomorrowOf } from './rows'
import { useTaskChanges } from './use-changes'
import {
  COMPANY,
  DEAL,
  DUE,
  dueText,
  LAST_CONTACT,
  lastContactWords,
  LOADING_TASK,
  LOG_A_CALL,
  MADE,
  madeWords,
  MOVE_IT_TO,
  NEXT_MONDAY,
  NO_CONTACT,
  NO_NOTE,
  NO_OWNER,
  NO_OWNER_READ_ONLY,
  NOTE,
  onlyOwnerWords,
  OPEN_AGAIN,
  OPEN_THE_COMPANY,
  OWNER,
  PICK_A_DAY,
  PICK_A_DAY_LABEL,
  TASK_FACTS_FAILED,
  TOMORROW,
  TYPE,
  WRITE_THE_EMAIL,
} from './words'

/**
 * The calendar (react-day-picker) loads only when "Pick a day" is near, as the review card's does:
 * never with the page.
 */
const loadCalendar = () =>
  import('@/components/ui/calendar').then((module) => ({ default: module.Calendar }))
const Calendar = lazy(loadCalendar)

/** 576px from a tablet up, as call prep's panel and Log call's (DESIGN.md "List and detail"). */
const SIDE_PANEL =
  'w-full max-w-full gap-0 p-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-open:duration-(--duration-smooth) data-open:ease-(--spring-smooth) data-closed:duration-(--duration-exit)'

const KIND_ICONS: Readonly<Record<TaskKind, LucideIcon>> = {
  call: Phone,
  email: Mail,
  todo: ListTodo,
}

/**
 * What a page knows of a task before its panel reads it: a Tasks row, or one of Today's tasks.
 * Who owns it, whether I may change it and whether it is done come with the panel's read when the
 * page doesn't know them.
 */
export type TaskStart = Pick<
  AssistantTaskItem,
  'id' | 'subject' | 'kind' | 'due' | 'due_at' | 'company' | 'hubspot_url'
> &
  Partial<Pick<AssistantTaskItem, 'owner' | 'can_change' | 'done_at'>>

export interface TaskPanelProps {
  /** The task to show, or null while the panel is shut. Keep the panel drawn while it is shut. */
  taskId: string | null
  /** What the page already shows of the task, drawn at once while its facts load. */
  start?: TaskStart | null
  /** It closes: Esc, Close, and on a phone Back and a tap outside. Set `taskId` to null. */
  onClose: () => void
  /**
   * Log a call with the task's company, as L does on Today: the page closes this panel and opens
   * Call logs' panel. Leave it out where calls can't be logged (no tick, or call notes off).
   */
  onLogCall?: ((company: TodayCompany) => void) | null
  /** The row it was opened from, if any: the Undo of a change made inside goes back to it. */
  row?: string | null
  /** A Done, Open again or Move it to made inside, just before it closes: the focus moves on. */
  onChanged?: (taskId: string) => void
  /** On a laptop, as it closes: the page puts the focus back on its row, and says if it could. */
  focusBack?: () => boolean
  /** On a phone: where the focus goes when the control that opened it has gone (its row left). */
  returnFocus?: () => HTMLElement | null
  /** On a laptop, J or K pressed in it, outside a box: the page moves on its list, as they do there. */
  onListKey?: ((key: 'j' | 'k') => void) | null
}

/** The task's group today: the server's, else worked out from its due day. */
function groupOf(task: TaskStart | AssistantTaskItem, today: string): TaskGroup {
  if ('group' in task && typeof task.group === 'string') return task.group
  if (task.done_at) return 'done'
  return groupOn(task.due, today)
}

/** The panel's main button, by the task's type (choice 18). */
type Main =
  | { label: string; run: () => void; shortcut?: string }
  | { label: string; to: string }
  | { label: string; href: string }

function MainButton({ main, navy, context }: { main: Main; navy: boolean; context: string }) {
  const variant = navy ? 'default' : 'outline'
  const heard = <span className="sr-only">{context}</span>
  if ('to' in main) {
    return (
      <Button asChild variant={variant} className="touch:h-11">
        <Link to={main.to}>
          {main.label}
          {heard}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    )
  }
  if ('href' in main) {
    return (
      <Button asChild variant={variant} className="touch:h-11">
        <a href={main.href} target="_blank" rel="noopener noreferrer nofollow">
          <ExternalLink aria-hidden="true" />
          {main.label}
          <span className="sr-only">
            {context} {NEW_TAB}
          </span>
        </a>
      </Button>
    )
  }
  return (
    <Button
      type="button"
      variant={variant}
      className="touch:h-11"
      aria-keyshortcuts={main.shortcut}
      onClick={main.run}
    >
      {main.label === LOG_A_CALL ? <NotebookPen aria-hidden="true" /> : null}
      {main.label}
      {heard}
      {main.shortcut ? (
        <Kbd aria-hidden="true" className="touch:hidden">
          {main.shortcut}
        </Kbd>
      ) : null}
    </Button>
  )
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 max-sm:grid-cols-1">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </div>
  )
}

/** A link inside the facts: underlined, as a link in running text. */
const FACT_LINK =
  'rounded-sm underline decoration-input underline-offset-4 transition-colors hover:decoration-current'

function DealFact({ deal, canDeals }: { deal: TaskDeal; canDeals: boolean }) {
  const opens = useOpensHubSpot()
  const hubspot = opens ? safeHref(deal.hubspot_url) : null
  const name = canDeals ? (
    <Link to={dealHref(deal.id)} className={FACT_LINK}>
      {deal.name}
    </Link>
  ) : hubspot ? (
    <a href={hubspot} target="_blank" rel="noopener noreferrer nofollow" className={FACT_LINK}>
      {deal.name}
      <span className="sr-only"> {NEW_TAB}</span>
    </a>
  ) : (
    deal.name
  )
  const more = [deal.stage, deal.amount_aud].filter((part) => part !== null)
  return (
    <>
      {name}
      {more.length > 0 ? (
        <span className="block text-muted-foreground">
          {deal.stage}
          {deal.stage && deal.amount_aud ? ', ' : null}
          {deal.amount_aud ? <Money value={deal.amount_aud} currency="AUD" decimals={0} /> : null}
        </span>
      ) : null}
    </>
  )
}

/** The facts and the note, from the panel's read. */
function Facts({
  task,
  panel,
  today,
}: {
  task: TaskStart | AssistantTaskItem
  panel: AssistantTaskPanel | undefined
  today: string
}) {
  const canCompanies = useCan('companies.companies')
  const canDeals = useCan('companies.deals')
  const owner = panel?.task.owner ?? task.owner
  const company = task.company
  return (
    <>
      <dl data-slot="task-facts" className="flex flex-col gap-2 text-ui">
        <Fact term={TYPE}>{KIND_WORDS[task.kind]}</Fact>
        <Fact term={DUE}>
          <DueLine
            group={groupOf(task, today)}
            due={task.due}
            doneAt={task.done_at ?? null}
            today={today}
          />
        </Fact>
        {company ? (
          <Fact term={COMPANY}>
            {canCompanies ? (
              <Link to={companyHref(company.key)} className={FACT_LINK}>
                {company.name}
              </Link>
            ) : (
              company.name
            )}
          </Fact>
        ) : null}
        {panel && company ? (
          <Fact term={LAST_CONTACT}>
            {panel.last_contact
              ? lastContactWords(agoWords(panel.last_contact, today))
              : NO_CONTACT}
          </Fact>
        ) : null}
        {panel?.deal ? (
          <Fact term={DEAL}>
            <DealFact deal={panel.deal} canDeals={canDeals} />
          </Fact>
        ) : null}
        {owner !== undefined ? <Fact term={OWNER}>{owner?.name ?? NO_OWNER}</Fact> : null}
        {panel?.made_by ? (
          <Fact term={MADE}>
            {madeWords(
              panel.made_by,
              panel.made_at ? dayText(melbourneDate(panel.made_at), today) : null,
            )}
          </Fact>
        ) : null}
      </dl>
      {panel ? (
        <section aria-label={NOTE} className="flex flex-col gap-1 text-ui">
          <h3 className="text-caption font-semibold text-muted-foreground">{NOTE}</h3>
          {panel.note?.trim() ? (
            <p className="max-w-prose break-words whitespace-pre-line text-foreground">
              {panel.note}
            </p>
          ) : (
            <p className="text-muted-foreground">{NO_NOTE}</p>
          )}
        </section>
      ) : null}
    </>
  )
}

/** Move it to: Tomorrow, Next Monday, or a day from the calendar (choice 19). */
function MoveTo({
  today,
  context,
  onMove,
}: {
  today: string
  context: string
  onMove: (day: string) => void
}) {
  const labelId = useId()
  const [picking, setPicking] = useState(false)
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-2">
      <p id={labelId} className="text-caption font-semibold text-muted-foreground">
        {MOVE_IT_TO}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          onClick={() => {
            onMove(tomorrowOf(today))
          }}
        >
          {TOMORROW}
          <span className="sr-only">{context}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          onClick={() => {
            onMove(nextMondayOf(today))
          }}
        >
          {NEXT_MONDAY}
          <span className="sr-only">{context}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          aria-expanded={picking}
          onPointerEnter={() => void loadCalendar()}
          onFocus={() => void loadCalendar()}
          onClick={() => {
            setPicking((now) => !now)
          }}
        >
          <CalendarDays aria-hidden="true" />
          {PICK_A_DAY}
          <span className="sr-only">{context}</span>
        </Button>
      </div>
      {picking ? (
        // The calendar's size while its code loads: 36px days, 44px on touch.
        <Suspense
          fallback={<Skeleton className="h-88 w-67.5 rounded-lg touch:h-102 touch:w-81.5" />}
        >
          <Calendar
            mode="single"
            aria-label={PICK_A_DAY_LABEL}
            today={calendarDate(today)}
            defaultMonth={calendarDate(today)}
            weekStartsOn={1}
            autoFocus
            disabled={{ before: calendarDate(today) }}
            onSelect={(date) => {
              if (date) onMove(calendarDay(date))
            }}
            className="rounded-lg border p-2 touch:[--cell-size:--spacing(11)]"
          />
        </Suspense>
      ) : null}
    </div>
  )
}

interface BodyProps {
  task: TaskStart | AssistantTaskItem
  panel: AssistantTaskPanel | undefined
  failed: unknown
  loading: boolean
  onRetry: () => void
  today: string
  main: Main | null
  canChange: boolean
  done: boolean
  readOnly: string | null
  onDone: () => void
  onOpenAgain: () => void
  onMove: (day: string) => void
}

function Body({
  task,
  panel,
  failed,
  loading,
  onRetry,
  today,
  main,
  canChange,
  done,
  readOnly,
  onDone,
  onOpenAgain,
  onMove,
}: BodyProps) {
  const opens = useOpensHubSpot()
  const context = `: ${task.subject}`
  const hubspot = opens ? safeHref(task.hubspot_url) : null
  return (
    <div className="flex flex-col gap-6">
      {readOnly ? (
        <p data-slot="read-only" className="flex items-start gap-2 text-ui text-muted-foreground">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {readOnly}
        </p>
      ) : null}
      {main || canChange ? (
        <div className="flex flex-wrap items-center gap-2">
          {main ? <MainButton main={main} navy={canChange && !done} context={context} /> : null}
          {canChange && !done ? (
            <Button
              type="button"
              variant="outline"
              className="touch:h-11"
              aria-keyshortcuts="D"
              onClick={onDone}
            >
              {DONE}
              <span className="sr-only">{context}</span>
              <Kbd aria-hidden="true" className="touch:hidden">
                D
              </Kbd>
            </Button>
          ) : null}
          {canChange && done ? (
            <Button type="button" variant="outline" className="touch:h-11" onClick={onOpenAgain}>
              {OPEN_AGAIN}
              <span className="sr-only">{context}</span>
            </Button>
          ) : null}
        </div>
      ) : null}
      {canChange && !done ? <MoveTo today={today} context={context} onMove={onMove} /> : null}
      <div className="flex flex-col gap-4">
        <Facts task={task} panel={panel} today={today} />
        {loading ? (
          <Pending label={LOADING_TASK}>
            <SkeletonLines count={4} />
          </Pending>
        ) : null}
        {failed && !panel ? (
          <ErrorState error={failed} context={TASK_FACTS_FAILED} onRetry={onRetry} />
        ) : null}
      </div>
      {hubspot && !(main && 'href' in main) ? (
        <div>
          <Button asChild variant="ghost" size="sm" className="touch:h-11">
            <a href={hubspot} target="_blank" rel="noopener noreferrer nofollow">
              <ExternalLink aria-hidden="true" />
              {OPEN_IN_HUBSPOT}
              <span className="sr-only">
                {context} {NEW_TAB}
              </span>
            </a>
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export function TaskPanel({
  taskId,
  start = null,
  onClose,
  onLogCall = null,
  row = null,
  onChanged,
  focusBack,
  returnFocus,
  onListKey = null,
}: TaskPanelProps) {
  const onPhone = useMediaQuery(PHONE)
  const client = useQueryClient()
  const viewer = useIsViewer()
  const opens = useOpensHubSpot()
  const canCompanies = useCan('companies.companies')
  const changes = useTaskChanges()
  const today = melbourneDate()

  // While it slides shut, it keeps showing the task it had.
  const [shownId, setShownId] = useState(taskId)
  if (taskId !== null && taskId !== shownId) setShownId(taskId)
  const read = useTaskPanel(taskId)
  const panel =
    read.data ??
    (shownId ? client.getQueryData<AssistantTaskPanel>(taskPanelKey(shownId)) : undefined)
  const task: TaskStart | AssistantTaskItem | null = shownId
    ? (panel?.task ?? listedTask(client, shownId) ?? (start?.id === shownId ? start : null))
    : null

  const open = taskId !== null
  const canChange = !viewer && (task?.can_change ?? false)
  const done = Boolean(task?.done_at)
  const owner = panel?.task.owner ?? task?.owner
  const readOnly =
    task && !viewer && owner !== undefined && !canChange
      ? owner
        ? onlyOwnerWords(owner.name)
        : NO_OWNER_READ_ONLY
      : null
  const company = task?.company ?? null
  const logCall =
    company && onLogCall
      ? () => {
          onLogCall(company)
        }
      : null

  /** The main button by type, for my own open task; a way to the company for any other. */
  const mainOf = (): Main | null => {
    if (!task) return null
    const hubspot = opens ? safeHref(task.hubspot_url) : null
    const toCompany =
      company && canCompanies ? { label: OPEN_THE_COMPANY, to: companyHref(company.key) } : null
    if (canChange && !done) {
      if (task.kind === 'call' && logCall) return { label: LOG_A_CALL, run: logCall, shortcut: 'L' }
      if (task.kind === 'email' && hubspot) return { label: WRITE_THE_EMAIL, href: hubspot }
    }
    return (
      toCompany ??
      (canChange && !done && hubspot ? { label: OPEN_IN_HUBSPOT, href: hubspot } : null)
    )
  }
  const main = mainOf()

  const changed = (): void => {
    if (shownId) onChanged?.(shownId)
    onClose()
  }
  const onDone = (): void => {
    if (!task || !canChange || done) return
    changes.done(task, row)
    changed()
  }
  const onOpenAgain = (): void => {
    if (!task || !canChange || !done) return
    changes.openAgain(task, row)
    changed()
  }
  const onMove = (day: string): void => {
    if (!task || !canChange || done) return
    changes.move(task, day, row)
    changed()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat) return
    if (isTyping(event.nativeEvent)) return
    const key = event.key.toLowerCase()
    if (key === 'd' && canChange && !done) {
      event.preventDefault()
      onDone()
    } else if (key === 'l' && logCall) {
      event.preventDefault()
      logCall()
    } else if ((key === 'j' || key === 'k') && onListKey) {
      // Only the first press: the focus is on the list after it, where a held key keeps moving.
      event.preventDefault()
      onListKey(key)
    }
  }

  const body = task ? (
    <Body
      // Another task starts afresh: its calendar folded.
      key={task.id}
      task={task}
      panel={panel}
      failed={read.error}
      loading={read.isPending && open && !panel}
      onRetry={() => void read.refetch()}
      today={today}
      main={main}
      canChange={canChange}
      done={done}
      readOnly={readOnly}
      onDone={onDone}
      onOpenAgain={onOpenAgain}
      onMove={onMove}
    />
  ) : null
  const kind = task?.kind ?? 'todo'
  const Icon = KIND_ICONS[kind]
  const group = task ? groupOf(task, today) : 'no_date'

  if (onPhone) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
        title={task?.subject ?? ''}
        description={task ? sheetSentence(group, task, today) : undefined}
        returnFocus={returnFocus}
      >
        <div className="pt-2 pb-4" data-slot="task-panel">
          {body}
        </div>
      </BottomSheet>
    )
  }

  return (
    <Sheet
      open={open}
      // On a laptop the list stays usable beside the panel.
      modal={false}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent
        side="right"
        data-slot="task-panel"
        className={SIDE_PANEL}
        // V works over it, and a command that names no company uses the task's (PLAN-V23 T4-1).
        data-voice-company={company?.key ?? ''}
        // A click on the list (another task, J, K) must not close it.
        onInteractOutside={(event) => {
          event.preventDefault()
        }}
        onEscapeKeyDown={(event) => {
          // The voice bar over the panel: Esc throws its words away, and the panel stays.
          if (isVoiceBarOpen()) {
            event.preventDefault()
            closeVoiceBar()
          }
        }}
        onKeyDown={onKeyDown}
        // The focus goes to the panel itself, so a stray Enter does nothing, and a screen reader
        // starts at the task's name.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (focusBack?.()) event.preventDefault()
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-start gap-3 border-b p-5 pr-14">
            <Icon aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-col gap-1">
              <SheetTitle className="break-words">
                <span className="sr-only">{`${KIND_WORDS[kind]}:`}</span> {task?.subject ?? ''}
              </SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-x-2">
                {task ? (
                  <DueLine
                    group={group}
                    due={task.due}
                    doneAt={task.done_at ?? null}
                    today={today}
                  />
                ) : null}
                {company ? <span className="break-words">{company.name}</span> : null}
              </SheetDescription>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">{body}</div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** The sheet's one sentence on a phone: when it is due, and its company. */
function sheetSentence(
  group: TaskGroup,
  task: TaskStart | AssistantTaskItem,
  today: string,
): string {
  const due = dueText(group, task.due, task.done_at ?? null, today)
  return task.company ? `${due}. ${task.company.name}` : due
}
