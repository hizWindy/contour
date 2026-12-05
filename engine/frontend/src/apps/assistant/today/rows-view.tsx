/**
 * Today's rows (PLAN-V22 T2-2): a task, a meeting, a kind of call waiting, a deal's next step
 * (PLAN-V29 T5-6), a deal that needs a nudge, a company worth a call this month (PLAN-V29 T4-2),
 * and a big move Core Signal saw, "Jump on this now" (PLAN-V30 T2-3). Each row is the same shell:
 * its words, then its buttons under them, and one main button: Log a call, Draft the pre-read,
 * Open deal, or Open.
 *
 * - **The buttons go beside the words** only where the row's own card leaves the words room (a
 *   container query: each of Today's parts is a `@container`), and never on a phone. One short
 *   button needs a card of 20rem; two or three need 36rem. Every row of a card switches at once,
 *   so an action keeps one place down a list. Today's narrow column on a laptop is under 36rem,
 *   so its deal lines keep their buttons under the words. When rows went side by side at the
 *   screen's `sm` width, those words got 0px at 1024, 31px at 1280 and 95px at 1440 (the
 *   PLAN-V29 M1 browser check).
 * - **The active row** (J and K, a click, or the focus) has the selected tint and the Navy edge,
 *   as Call logs' cards do. Enter on it does its main button. The rows are plain rows, never a list
 *   box or a menu, so V still opens the voice bar on Today.
 * - **Each button's name ends with its row** (a screen reader hears many such buttons), and "Done"
 *   and "Log a call" show their key (D, L) on a laptop.
 * - **Every status has an icon and a word:** overdue, a pre-read's state, a deal's rating (the
 *   Deals tab's own mark), why a deal needs a nudge.
 */
import { Clock, ListTodo, Mail, Phone, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import type {
  AccountPick,
  TodayDeal,
  TodayDealStep,
  TodayMeeting,
  TodayMove,
  TodayTask,
} from '@/api/types'
import { StatusLine } from '@/apps/companies/meetings/row-parts'
import { RatingMark } from '@/apps/deals/rating'
import { dayText } from '@/apps/companies/meetings/words'
import { needsLookTail, toConfirmTail } from '@/apps/companies/words'
import { JumpBadge, ReasonLine } from '@/apps/research/reason'
import { Button } from '@/components/ui/button'
import { formatTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ActButton, HubSpotLink, KeyButton, RowShell, type RowAct } from './row-shell'
import { moveReason, type CallsTab } from './rows'
import { DONE, dueWords, KIND_WORDS, MAKE_TASK, NOT_NOW } from './words'

// The shell every row shares is in `row-shell.tsx` (PLAN-V33 T3-4: the Tasks page uses it too).
export {
  ActButton,
  HubSpotLink,
  KeyButton,
  RowShell,
  type RowAct,
  type ShellProps,
} from './row-shell'

const KIND_ICONS: Readonly<Record<TodayTask['kind'], LucideIcon>> = {
  call: Phone,
  email: Mail,
  todo: ListTodo,
}

// --- The kinds of row ------------------------------------------------------------------------------

export interface RowBase {
  id: string
  active: boolean
  onActivate: (id: string) => void
  /** The main button, or none. */
  main: RowAct | null
  /** Enter: the main button. */
  onEnter: (() => void) | null
}

export function TaskRow({
  task,
  today,
  onDone,
  ...base
}: RowBase & {
  task: TodayTask
  today: string
  /** Done (D), or null for a Viewer, who can't change HubSpot. */
  onDone: (() => void) | null
}) {
  const labelId = useId()
  const Icon = KIND_ICONS[task.kind]
  const due = dueWords(task, dayText(task.due, today))
  const context = `: ${task.subject}`
  return (
    <RowShell
      {...base}
      labelledBy={labelId}
      words={
        <div className="flex items-start gap-3">
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p id={labelId} className="font-semibold break-words text-foreground">
              <span className="sr-only">{`${KIND_WORDS[task.kind]}:`}</span> {task.subject}
            </p>
            <p className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
              {task.company ? <span className="break-words">{task.company.name}</span> : null}
              <span
                className={cn('inline-flex items-center gap-1', task.overdue && 'text-review-ink')}
              >
                {task.overdue ? <Clock aria-hidden="true" className="size-3.5 shrink-0" /> : null}
                {due}
              </span>
            </p>
          </div>
        </div>
      }
      buttons={
        <>
          {onDone ? (
            <KeyButton label={DONE} shortcut="D" context={context} onPress={onDone} />
          ) : null}
          {base.main ? <ActButton act={base.main} context={context} /> : null}
          {base.main && 'href' in base.main ? null : (
            <HubSpotLink href={task.hubspot_url} context={context} />
          )}
        </>
      }
    />
  )
}

export function MeetingRow({
  meeting,
  drafting,
  ...base
}: RowBase & { meeting: TodayMeeting; drafting: boolean }) {
  const labelId = useId()
  const timeId = useId()
  const time = formatTime(meeting.starts_at)
  const status = drafting ? 'drafting' : (meeting.form?.status ?? 'needs')
  const context = `: ${meeting.company.name}, ${time}`
  return (
    <RowShell
      {...base}
      oneButton
      labelledBy={`${timeId} ${labelId}`}
      words={
        <div className="flex min-w-0 flex-col gap-0.5">
          <p id={timeId} className="text-caption text-muted-foreground tabular-nums">
            {time}
          </p>
          <p id={labelId} className="font-semibold break-words text-foreground">
            {meeting.company.name}
          </p>
          {meeting.title.trim() ? (
            <p className="line-clamp-1 break-words text-foreground">{meeting.title}</p>
          ) : null}
          <StatusLine status={status} form={meeting.form} />
        </div>
      }
      buttons={base.main ? <ActButton act={base.main} context={context} /> : null}
    />
  )
}

export function CallsRow({ tab, count, ...base }: RowBase & { tab: CallsTab; count: number }) {
  const labelId = useId()
  const words = `${String(count)} ${tab === 'to_confirm' ? toConfirmTail(count) : needsLookTail(count)}`
  return (
    <RowShell
      {...base}
      oneButton
      labelledBy={labelId}
      words={
        <p id={labelId} className="flex items-center gap-2 font-semibold text-foreground">
          {tab === 'needs_look' ? (
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-review-ink" />
          ) : null}
          {words}
        </p>
      }
      buttons={base.main ? <ActButton act={base.main} context={`: ${words}`} /> : null}
    />
  )
}

export function DealRow({ deal, ...base }: RowBase & { deal: TodayDeal }) {
  const labelId = useId()
  const dealId = useId()
  const context = `: ${deal.company.name}, ${deal.name}`
  return (
    <RowShell
      {...base}
      labelledBy={`${labelId} ${dealId}`}
      words={
        <div className="flex min-w-0 flex-col gap-0.5">
          <p id={labelId} className="font-semibold break-words text-foreground">
            {deal.company.name}
          </p>
          <p className="break-words text-foreground">
            <span id={dealId}>{deal.name}</span>
            {deal.stage ? <span className="text-muted-foreground"> · {deal.stage}</span> : null}
          </p>
          <p className="flex items-center gap-1 text-caption text-review-ink">
            <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            {deal.why}
          </p>
        </div>
      }
      buttons={
        <>
          {base.main ? <ActButton act={base.main} context={context} /> : null}
          {base.main && 'href' in base.main ? null : (
            <HubSpotLink href={deal.hubspot_url} context={context} />
          )}
        </>
      }
    />
  )
}

/**
 * A deal's next step (PLAN-V29 T5-6, choice 37): its one action first, like "Call the CFO: not
 * contacted for 3 months", then the company and the deal, and its rating with its top check.
 * Make it a task, Open deal (the main button) and Not now.
 */
export function StepRow({
  step,
  onTask,
  onNotNow,
  ...base
}: RowBase & {
  step: TodayDealStep
  /** Make it a task, or null for a Viewer, who sends nothing. */
  onTask: (() => void) | null
  /** Not now, or null for a Viewer. */
  onNotNow: (() => void) | null
}) {
  const labelId = useId()
  const companyId = useId()
  const context = `: ${step.company.name}, ${step.name}`
  return (
    <RowShell
      {...base}
      labelledBy={`${labelId} ${companyId}`}
      words={
        <div className="flex min-w-0 flex-col gap-1">
          <p id={labelId} className="font-semibold break-words text-foreground">
            {step.action}
          </p>
          <p className="break-words text-foreground">
            <span id={companyId}>{step.company.name}</span>
            <span className="text-muted-foreground">
              {` · ${step.name}`}
              {step.stage ? ` · ${step.stage}` : null}
            </span>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
            <RatingMark rating={step.rating} />
            <span className="break-words">{step.words}</span>
          </p>
        </div>
      }
      buttons={
        <>
          {onTask ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="touch:h-11"
              // Today puts the focus back here as the task dialog closes.
              data-slot="make-task"
              onClick={onTask}
            >
              {MAKE_TASK}
              <span className="sr-only">{context}</span>
            </Button>
          ) : null}
          {base.main ? <ActButton act={base.main} context={context} /> : null}
          {onNotNow ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="touch:h-11"
              onClick={onNotNow}
            >
              {NOT_NOW}
              <span className="sr-only">{context}</span>
            </Button>
          ) : null}
        </>
      }
    />
  )
}

/**
 * A company worth a call this month (PLAN-V29 T4-2): its name, "Jump on this now" when it is one,
 * and its strongest reason, with where it came from. The rest of its reasons are in My accounts.
 */
export function PickRow({ pick, ...base }: RowBase & { pick: AccountPick }) {
  const labelId = useId()
  const top = pick.reasons[0]
  return (
    <RowShell
      {...base}
      oneButton
      labelledBy={labelId}
      words={
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span id={labelId} className="font-semibold break-words text-foreground">
              {pick.company}
            </span>
            {pick.jump ? <JumpBadge /> : null}
          </p>
          {top ? <ReasonLine reason={top} /> : null}
        </div>
      }
      buttons={base.main ? <ActButton act={base.main} context={`: ${pick.company}`} /> : null}
    />
  )
}

/**
 * A big move Core Signal saw at one of my companies (PLAN-V30 T2-3): the company, then the move
 * as My accounts says it ("A new COO", Core Signal and its day). The part's title is "Jump on this
 * now", so the line doesn't say it again. Open goes to the company, or to the lead's card.
 */
export function MoveRow({ move, ...base }: RowBase & { move: TodayMove }) {
  const labelId = useId()
  const whatId = useId()
  const reason = moveReason(move)
  return (
    <RowShell
      {...base}
      oneButton
      labelledBy={`${labelId} ${whatId}`}
      words={
        <div className="flex min-w-0 flex-col gap-1">
          <p id={labelId} className="font-semibold break-words text-foreground">
            {move.name}
          </p>
          <div id={whatId}>
            <ReasonLine reason={reason} />
          </div>
        </div>
      }
      buttons={base.main ? <ActButton act={base.main} context={`: ${move.name}`} /> : null}
    />
  )
}
