/**
 * One action on the list (PLAN-V38 choice 29 and "Screen sizes"). The list's box decides its
 * shape, not the screen (`@container/actions` on the page), so it follows the side menu:
 *
 * - **A card** (a box under 36rem, like a phone): the tick, with a 44px target, then the action,
 *   where it is from, its owner and date mark, and the lines under them.
 * - **Two lines** (from 36rem, like a tablet): the action and its date mark, then where it is from
 *   and its owner.
 * - **One row** (from 44rem, a laptop): the tick, the action with where it is from, the owner
 *   (Everyone only) and the date mark, each in its own column.
 *
 * Under the action, its lines, each an icon and words: a newer action replaces it, with "Close
 * this one" (Everyone only, as the prototype has it); AI's proof that it looks done, with "Mark
 * done" and "Not yet" and AI's mark (only while AI task 5 is on); its head start ("Email drafted",
 * "Call prep ready", "3 free times to book"; only while AI task 9 is on, T6-5), which opens its
 * pop-up (`head-start.tsx`); and its HubSpot task, when it isn't made yet or was deleted in
 * HubSpot, in the server's words (`task_words`: a done one's is made and ticked done when the
 * minutes are sent, and a closed one never gets one, so it has no line). With none of them, there
 * is no line and no gap.
 *
 * Where it is from starts with its project's name. On the Actions page the name is a link that
 * opens the project's panel in place (PLAN-V40 choice 43, `nameOpens`); in the panel's own Actions
 * tab it is plain words.
 *
 * The tick is only on a row I may change (`can_change`): my own, or anyone's with the Run tick,
 * and never a Viewer's. A done or closed row (the Done tab) has its mark instead, and Undo only
 * when it was ticked or closed in this visit, as the prototype has it.
 */
import type { LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { AiMadeMark } from '@/components/ai-working'
import type { BadgeVariant } from '@/components/badge-meta'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import { ICONS, MARK_ICONS } from '../kit/icons'
import { ProjectName } from '../projects/panel-host'
import { firstName, initialsOf } from '../kit/words'
import { ACTION_ICONS } from './icons'
import type { Action, ActionMarkKind, ActionView } from './queries'
import {
  CLOSE_THIS_ONE,
  doneWhen,
  LOOKS_DONE_LEAD,
  MARK_DONE,
  NO_OWNER,
  NOT_YET,
  tickLabel,
  UNDO,
  withWhat,
} from './words'

/**
 * Each date mark's colour and icon: late is a problem, today and tomorrow want a look, and a day
 * further on is a quiet outline. Every badge has an icon and a word (DESIGN.md "Accessibility").
 */
const MARKS: Record<ActionMarkKind, { variant: BadgeVariant; icon: LucideIcon }> = {
  late: { variant: 'destructive', icon: MARK_ICONS.datePassed },
  today: { variant: 'review', icon: ACTION_ICONS.soon },
  tomorrow: { variant: 'review', icon: ACTION_ICONS.soon },
  this_week: { variant: 'outline', icon: ACTION_ICONS.due },
  later: { variant: 'outline', icon: ACTION_ICONS.due },
  done: { variant: 'pass', icon: ACTION_ICONS.done },
  closed: { variant: 'outline', icon: ACTION_ICONS.replaced },
}

/** A badge whose words wrap in a narrow column instead of being cut. */
const WRAP = 'h-auto min-h-6 max-w-full justify-start whitespace-normal py-0.5 text-left'

/** The action's date mark, in its badge: "Late · due Fri 5 Dec", "Tomorrow", "Done · in HubSpot". */
function DateMark({ action }: { action: Action }) {
  const { variant, icon: Icon } = MARKS[action.mark.kind]
  return (
    <Badge variant={variant} className={WRAP} data-mark={action.mark.kind}>
      <Icon aria-hidden="true" />
      {action.mark.words}
    </Badge>
  )
}

/** Who does it: the initials on the quiet Stone tile, and the first name. */
function Owner({ action }: { action: Action }) {
  const name = action.owner?.name ?? null
  if (!name) return <span className="text-muted-foreground">{NO_OWNER}</span>
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-caption font-semibold text-secondary-foreground"
      >
        {initialsOf(name)}
      </span>
      <span aria-hidden="true" className="min-w-0 break-words">
        {firstName(name)}
      </span>
      <span className="sr-only">{name}</span>
    </span>
  )
}

/** One of the lines under the action: an icon and its words, and its buttons after them. */
function Line({
  icon: Icon,
  tone = 'muted',
  slot,
  children,
  buttons,
}: {
  icon: LucideIcon
  tone?: 'muted' | 'review' | 'plain'
  slot: string
  children: ReactNode
  buttons?: ReactNode
}) {
  return (
    <div data-slot={slot} className="flex min-w-0 flex-col items-start gap-2">
      <p
        className={cn(
          'flex min-w-0 items-start gap-2 text-caption text-pretty',
          tone === 'muted' && 'text-muted-foreground',
          tone === 'review' && 'text-review-ink',
          tone === 'plain' && 'text-foreground',
        )}
      >
        <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <span className="min-w-0 break-words">{children}</span>
      </p>
      {buttons ? <div className="flex flex-wrap items-center gap-2 pl-5.5">{buttons}</div> : null}
    </div>
  )
}

/**
 * The tick. It shows ticked at once and stays ticked while its row leaves (the leaving row keeps
 * the action it had). A row that comes back (a refusal, or Undo) is a fresh copy of its action
 * (`cache.ts`), so its tick shows open again.
 */
function Tick({ action, onTick }: { action: Action; onTick: (action: Action) => void }) {
  const [ticked, setTicked] = useState<Action | null>(null)
  const checked = ticked === action
  return (
    <Checkbox
      data-action-tick=""
      aria-label={tickLabel(action.what)}
      checked={checked}
      onCheckedChange={() => {
        if (checked) return
        setTicked(action)
        onTick(action)
      }}
      // 20px, as the prototype's. What you can hit grows from inside its 1px edge (18px): to 34px
      // with a mouse, and to 44px on touch and on a phone.
      className="size-5 after:-inset-2 touch:after:-inset-3.25"
    />
  )
}

/** What its HubSpot task line says, or null for none: the server's words, when it isn't sent. */
function taskWordsOf(action: Action): string | null {
  return action.task === 'sent' ? null : action.task_words
}

/**
 * Its head start (AI task 9, T6-5), in the server's words: one press opens it. An invite booked
 * from here while the action isn't ticked yet is a plain line that says so ("Booked for Thu 18
 * Dec, 10:00 am. The action isn't ticked yet."): the action's own tick finishes it.
 */
function HeadStartLine({
  action,
  head,
  onOpen,
}: {
  action: Action
  head: NonNullable<Action['head_start']>
  onOpen: (action: Action) => void
}) {
  const booked = head.times?.booked
  if (booked) {
    return (
      <Line slot="head-start-booked" icon={ACTION_ICONS.booked} tone="plain">
        {booked}
      </Line>
    )
  }
  const Icon = ACTION_ICONS[head.kind]
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-slot="head-start-line"
      data-kind={head.kind}
      className="-ml-2 self-start"
      aria-haspopup="dialog"
      aria-label={withWhat(head.label, action.what)}
      onClick={() => {
        onOpen(action)
      }}
    >
      <Icon aria-hidden="true" />
      {head.label}
    </Button>
  )
}

/** Its HubSpot task, when it isn't plainly there: not made yet, or deleted in HubSpot. */
export function TaskLine({ action }: { action: Action }) {
  const words = taskWordsOf(action)
  if (!words) return null
  const gone = action.task === 'gone'
  return (
    <Line
      slot={gone ? 'task-gone' : 'task-not-made'}
      icon={gone ? ACTION_ICONS.taskGone : ACTION_ICONS.noTask}
      tone={gone ? 'review' : 'muted'}
    >
      {words}
    </Line>
  )
}

export interface RowHandlers {
  onTick: (action: Action) => void
  onMarkDone: (action: Action) => void
  onNotYet: (action: Action) => void
  onClose: (action: Action) => void
  onUndo: (action: Action) => void
  /** Opens the head start's pop-up. */
  onHeadStart: (action: Action) => void
}

export interface ActionRowProps extends RowHandlers {
  action: Action
  view: ActionView
  /** The Done tab's day, for "Ticked 16 Dec". */
  today: string
  /** AI task 5 is on: its proof shows. With it off, no line and no gap. */
  aiOn: boolean
  /** The list has a tick column: someone here may change a row. */
  tickColumn: boolean
  /** Ticked or closed in this visit: Undo, on the Done tab. */
  recent: boolean
  /** The project's name opens its panel: on the Actions page, not in the panel itself. */
  nameOpens?: boolean
}

/** The project's name as `from_words` starts with it, or null when it doesn't. */
function nameOf(action: Action): string | null {
  const name = action.company ?? action.project
  return name && action.project_id && action.from_words.startsWith(`${name} · `) ? name : null
}

/**
 * The row's parts, placed by their areas. Its `li` is the list's (`ListExitItem`), so the motion
 * kit lets it leave: the page passes the grid's classes to it with `rowGrid`.
 */
export function ActionRowParts({
  action,
  view,
  today,
  aiOn,
  tickColumn,
  recent,
  onTick,
  onMarkDone,
  onNotYet,
  onClose,
  onUndo,
  onHeadStart,
  nameOpens = false,
}: ActionRowProps) {
  const { status } = action
  const open = status === 'open'
  const change = action.can_change
  const when = status === 'open' ? null : doneWhen(status, action.done_at, today)
  const from = when ? `${action.from_words} · ${when}` : action.from_words
  const name = nameOpens ? nameOf(action) : null
  const looks = open && aiOn ? action.looks_done : null
  // The server sends it only while AI task 9 is on, and only on an open action.
  const head = open ? action.head_start : null
  // The prototype keeps the replaced line to Everyone; a closed row keeps it as its history.
  const replaced = action.replaced_by && (open ? view === 'everyone' : true)

  return (
    <>
      {tickColumn ? (
        <div data-part="tick" className="flex h-5 items-center justify-center [grid-area:tick]">
          {open && change ? <Tick action={action} onTick={onTick} /> : null}
        </div>
      ) : null}

      <p
        data-part="what"
        className="min-w-0 font-semibold break-words text-foreground [grid-area:what]"
      >
        {action.what}
      </p>
      <p
        data-part="from"
        className="mt-0.5 min-w-0 text-caption break-words text-muted-foreground [grid-area:from]"
      >
        {name ? (
          <>
            <ProjectName id={action.project_id} name={name} />
            {from.slice(name.length)}
          </>
        ) : (
          from
        )}
      </p>

      {/* On a card the owner and the mark share a line; wider, each has its own area. */}
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 [grid-area:meta] @xl/actions:contents">
        {view === 'everyone' ? (
          <div
            data-part="owner"
            className="flex min-w-0 @xl/actions:mt-0.5 @xl/actions:justify-self-end @xl/actions:[grid-area:owner] @min-[44rem]/actions:mt-0 @min-[44rem]/actions:justify-self-start"
          >
            <Owner action={action} />
          </div>
        ) : null}
        <div
          data-part="mark"
          className="flex min-w-0 @xl/actions:justify-self-end @xl/actions:[grid-area:mark] @min-[44rem]/actions:justify-self-start"
        >
          <DateMark action={action} />
        </div>
      </div>

      {replaced || looks || head || taskWordsOf(action) || (recent && !open) ? (
        <div data-part="lines" className="mt-3 flex min-w-0 flex-col gap-3 [grid-area:lines]">
          {replaced && action.replaced_by ? (
            <Line
              slot="replaced"
              icon={ACTION_ICONS.replaced}
              buttons={
                open && change ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={withWhat(CLOSE_THIS_ONE, action.what)}
                    onClick={() => {
                      onClose(action)
                    }}
                  >
                    {CLOSE_THIS_ONE}
                  </Button>
                ) : null
              }
            >
              {action.replaced_by.words}
            </Line>
          ) : null}
          {looks ? (
            <Line
              slot="looks-done"
              icon={ACTION_ICONS.looksDone}
              tone="plain"
              buttons={
                <>
                  {change ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={withWhat(MARK_DONE, action.what)}
                        onClick={() => {
                          onMarkDone(action)
                        }}
                      >
                        {MARK_DONE}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={withWhat(NOT_YET, action.what)}
                        onClick={() => {
                          onNotYet(action)
                        }}
                      >
                        {NOT_YET}
                      </Button>
                    </>
                  ) : null}
                  <AiMadeMark brief />
                </>
              }
            >
              <span className="font-semibold">{LOOKS_DONE_LEAD}</span> {looks.proof}
            </Line>
          ) : null}
          {head ? <HeadStartLine action={action} head={head} onOpen={onHeadStart} /> : null}
          <TaskLine action={action} />
          {recent && !open && change ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 self-start"
              aria-label={withWhat(UNDO, action.what)}
              onClick={() => {
                onUndo(action)
              }}
            >
              <ICONS.undo aria-hidden="true" />
              {UNDO}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
