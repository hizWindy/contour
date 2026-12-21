/**
 * "What goes out" (PLAN-V38 choice 27, the prototype's Minutes frame): the four groups the one
 * button sends, each with one tick for the group and "Show" to tick single parts.
 *
 * - **Tasks in HubSpot**, **Changes to deals and tasks**, **A note on each deal discussed** and
 *   **An email to each person**, in that order, each with its line ("6 of 6 · one per action, on
 *   each owner's Tasks page").
 * - **A part says where it stands** with an icon and a word: sent, didn't go (with why, and Try
 *   again), or why it can't go (no HubSpot user, not a Contour address), unticked. A group whose
 *   parts all went shows the sent mark in place of its tick box, and its line says so.
 * - **A part that didn't go shows without a click:** its group's line counts it ("1 of 1 ·
 *   Northwind fit-out · 1 didn't go"), and the group opens by itself, so its why and Try again are
 *   there. It stays open once the part goes, so the focus on Try again's row is never lost.
 * - **An action ticked done already** (on Actions, before the minutes went) still gets its task:
 *   the send makes it, then ticks it done, and its row says so.
 * - **HubSpot down:** its words at the top, and the parts that need HubSpot unticked. The emails
 *   can still go.
 * - **A reader** (the Join tick alone, or a Viewer) sees the same parts, with no ticks and no
 *   buttons.
 * - **On a phone** the card is folded under its title, with what it holds in one line.
 */
import { CircleAlert, CircleCheck, CloudOff, Info } from 'lucide-react'
import { m } from 'motion/react'
import { useId, useState, type ReactNode } from 'react'
import { SmoothHeight } from '@/components/motion/smooth-height'
import { springs } from '@/components/motion/springs'
import { useTransition } from '@/components/motion/use-still'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { melbourneDate, pluralise } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ICONS, MARK_ICONS } from '../kit/icons'
import { dayWords, initialsOf } from '../kit/words'
import { ProjectName } from '../projects/panel-host'
import { allSent, canTick, GROUPS, tally, type GroupKey, type Part } from './parts'
import type { Minutes } from './queries'
import { RetrySend } from './send'
import type { MinutesSend } from './use-send'
import {
  alsoFailed,
  alsoSent,
  changeWords,
  DIDNT_GO,
  DONE_ALREADY,
  DONE_ALREADY_SENT,
  GROUP_THINGS,
  GROUP_TICKS,
  GROUP_TITLES,
  groupLine,
  groupSentWords,
  HIDE,
  joinAnd,
  NOTHING_IN_GROUP,
  PREVIEW,
  READER_LINE,
  sendsWords,
  SENT,
  SHOW,
  showWords,
  taskLine,
  TRY_AGAIN,
  UNTICK_LINE,
  WHAT_GOES_OUT,
} from './words'

export interface GoesOutProps {
  minutes: Minutes
  parts: readonly Part[]
  /** The parts ticked now. */
  ticked: readonly Part[]
  ctl: MinutesSend
  /** The Run tick, once the meeting ended: ticks and buttons. */
  canSend: boolean
  /** Opens one person's email. */
  onPreview: (person: string) => void
  /** Folded under its title (a phone). */
  folded?: boolean
}

export function GoesOut({
  minutes,
  parts,
  ticked,
  ctl,
  canSend,
  onPreview,
  folded = false,
}: GoesOutProps) {
  const titleId = useId()
  const bodyId = useId()
  const [open, setOpen] = useState(!folded)
  const turn = useTransition(springs.snappy)
  const hubspotDown = minutes.outgoing.hubspot_words !== null
  // Once all that can go has gone, the lines about ticking and sending would read as if nothing
  // went: the groups say what went, and the page's top says when.
  const done = allSent(parts)
  const counts = tally(parts)
  const holds = joinAnd(
    GROUPS.filter((group) => counts[group] > 0).map((group) =>
      pluralise(counts[group], GROUP_THINGS[group][0], GROUP_THINGS[group][1]),
    ),
  )

  const body = (
    <div id={bodyId} className="flex flex-col">
      {done ? null : (
        <p className="text-ui text-pretty text-muted-foreground">
          {canSend ? UNTICK_LINE : READER_LINE}
        </p>
      )}
      {minutes.outgoing.hubspot_words ? (
        <p
          data-slot="hubspot-down"
          className="mt-4 flex items-start gap-2 rounded-lg border border-review bg-review-soft px-3 py-2 text-ui text-review-ink"
        >
          <CloudOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 text-pretty">{minutes.outgoing.hubspot_words}</span>
        </p>
      ) : null}
      <div className="mt-2 flex flex-col divide-y">
        {GROUPS.map((group) => (
          <PartGroup
            key={group}
            group={group}
            minutes={minutes}
            parts={parts.filter((part) => part.group === group)}
            ctl={ctl}
            canSend={canSend}
            hubspotDown={hubspotDown}
            onPreview={onPreview}
          />
        ))}
      </div>
      {canSend && !done ? (
        <p className="border-t pt-4 text-caption text-pretty text-muted-foreground">
          {sendsWords(tally(ticked))}
        </p>
      ) : null}
    </div>
  )

  return (
    <section
      aria-labelledby={titleId}
      data-slot="goes-out"
      className="flex flex-col gap-2 rounded-lg border bg-card p-4 sm:p-6"
    >
      {folded ? (
        <h2 id={titleId}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? bodyId : undefined}
            onClick={() => {
              setOpen(!open)
            }}
            className="-m-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-muted"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-section font-semibold text-foreground">{WHAT_GOES_OUT}</span>{' '}
              <span className="text-caption text-pretty text-muted-foreground">{holds}</span>
            </span>
            <m.span
              aria-hidden="true"
              className="flex shrink-0 text-muted-foreground"
              initial={false}
              animate={{ rotate: open ? 0 : -90 }}
              transition={turn}
            >
              <MARK_ICONS.fold className="size-4" />
            </m.span>
          </button>
        </h2>
      ) : (
        <h2 id={titleId} className="text-section font-semibold text-balance text-foreground">
          {WHAT_GOES_OUT}
        </h2>
      )}
      {folded ? <SmoothHeight>{open ? body : null}</SmoothHeight> : body}
    </section>
  )
}

function PartGroup({
  group,
  minutes,
  parts,
  ctl,
  canSend,
  hubspotDown,
  onPreview,
}: {
  group: GroupKey
  minutes: Minutes
  parts: readonly Part[]
  ctl: MinutesSend
  canSend: boolean
  hubspotDown: boolean
  onPreview: (person: string) => void
}) {
  const listId = useId()
  const failed = parts.filter((part) => part.state === 'failed').length
  // A part that didn't go opens its group, so its why and Try again show without a click: when the
  // page opens with one, and each time a send leaves more. Fewer (a Try again that went) close
  // nothing, so the focus stays where it was.
  const [open, setOpen] = useState(failed > 0)
  const [failedBefore, setFailedBefore] = useState(failed)
  if (failed !== failedBefore) {
    setFailedBefore(failed)
    if (failed > failedBefore) setOpen(true)
  }
  const turn = useTransition(springs.snappy)
  const tickable = parts.filter((part) => canTick(part, hubspotDown))
  const ticked = tickable.filter((part) => !ctl.unticked.has(part.key))
  const sent = parts.filter((part) => part.state === 'sent').length
  const all = tickable.length > 0 && ticked.length === tickable.length
  const some = ticked.length > 0 && !all
  /** Every part of it was sent: nothing is left to tick. */
  const allGone = parts.length > 0 && sent === parts.length
  const names = [...new Set(ticked.map((part) => part.deal).filter((deal) => deal !== null))]
  // What went and what didn't, after the count: " · 2 sent · 1 didn't go".
  const after = `${sent > 0 ? alsoSent(sent) : ''}${failed > 0 ? alsoFailed(failed) : ''}`
  const line =
    parts.length === 0
      ? NOTHING_IN_GROUP
      : tickable.length === 0 && sent > 0
        ? `${groupSentWords(group, sent)}${failed > 0 ? alsoFailed(failed) : ''}`
        : `${groupLine(group, canSend ? ticked.length : tickable.length, tickable.length, names)}${after}`

  return (
    <div data-group={group} className="flex flex-col gap-2 py-4 last:pb-2">
      <div className="flex items-start gap-3">
        {canSend && allGone ? (
          // Everything in it went: a sent mark, not an empty tick box that reads as "won't go".
          <CircleCheck aria-hidden="true" className="mt-1 size-4 shrink-0 text-pass-ink" />
        ) : canSend ? (
          <Checkbox
            checked={all ? true : some ? 'indeterminate' : false}
            disabled={tickable.length === 0 || ctl.busy}
            aria-label={GROUP_TICKS[group]}
            className="mt-1"
            onCheckedChange={(value) => {
              ctl.toggle(
                tickable.map((part) => part.key),
                value === true,
              )
            }}
          />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="text-body font-semibold text-balance text-foreground">
            {GROUP_TITLES[group]}
          </h3>
          <p className="text-caption text-pretty text-muted-foreground">{line}</p>
        </div>
        {parts.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-label={showWords(open, parts.length, GROUP_THINGS[group])}
            onClick={() => {
              setOpen(!open)
            }}
          >
            {open ? HIDE : SHOW}
            <m.span
              aria-hidden="true"
              className="flex"
              initial={false}
              animate={{ rotate: open ? 180 : 0 }}
              transition={turn}
            >
              <MARK_ICONS.fold className="size-4" />
            </m.span>
          </Button>
        ) : null}
      </div>
      <SmoothHeight>
        {open ? (
          <ul id={listId} className={cn('flex flex-col', canSend && 'sm:pl-7')}>
            {parts.map((part) => (
              <PartRow
                key={part.key}
                part={part}
                minutes={minutes}
                ctl={ctl}
                canSend={canSend}
                hubspotDown={hubspotDown}
                onPreview={onPreview}
              />
            ))}
          </ul>
        ) : null}
      </SmoothHeight>
    </div>
  )
}

/** What one part is: its title (what a screen reader hears for its tick) and its line. */
function partWords(part: Part, minutes: Minutes, today: string) {
  switch (part.group) {
    case 'tasks': {
      const task = minutes.outgoing.tasks.find((each) => each.key === part.key)
      if (!task) return null
      return {
        title: task.what,
        line: taskLine(
          task.deal_name ?? '',
          task.owner?.name ?? null,
          dayWords(task.due_on, today),
        ),
        more: task.tag,
        person: null,
        done: task.done ? (part.state === 'sent' ? DONE_ALREADY_SENT : DONE_ALREADY) : null,
        // Its line starts with its project: the name opens the project's panel (PLAN-V40 choice 43).
        project:
          task.project_id && task.deal_name ? { id: task.project_id, name: task.deal_name } : null,
      }
    }
    case 'changes': {
      const change = minutes.outgoing.changes.find((each) => each.key === part.key)
      if (!change) return null
      return {
        title: change.deal_name ?? change.field_label,
        line: changeWords(change.field_label, change.from_value, change.to_value ?? ''),
        more: null,
        person: null,
      }
    }
    case 'notes': {
      const note = minutes.outgoing.notes.find((each) => each.key === part.key)
      if (!note) return null
      return {
        title: note.deal_name,
        line: null,
        more: null,
        person: null,
        lines: note.lines.slice(1).filter((line) => line.trim() !== ''),
      }
    }
    case 'emails': {
      const email = minutes.outgoing.emails.find((each) => each.key === part.key)
      if (!email) return null
      return { title: email.person.name, line: email.words, more: null, person: email.person }
    }
  }
}

function PartRow({
  part,
  minutes,
  ctl,
  canSend,
  hubspotDown,
  onPreview,
}: {
  part: Part
  minutes: Minutes
  ctl: MinutesSend
  canSend: boolean
  hubspotDown: boolean
  onPreview: (person: string) => void
}) {
  const tickId = useId()
  const words = partWords(part, minutes, melbourneDate())
  if (!words) return null
  const tickable = canTick(part, hubspotDown)
  const hasTick = canSend && part.state !== 'sent'
  const titleClass = 'text-ui font-semibold text-pretty break-words text-foreground'
  const project = 'project' in words ? words.project : null

  return (
    <li
      data-part={part.key}
      data-state={part.state}
      className="flex items-start gap-3 border-t py-3 first:border-t-0 touch:min-h-11"
    >
      {hasTick ? (
        <Checkbox
          id={tickId}
          checked={tickable && !ctl.unticked.has(part.key)}
          disabled={!tickable || ctl.busy}
          className="mt-0.5"
          onCheckedChange={(value) => {
            ctl.toggle([part.key], value === true)
          }}
        />
      ) : canSend ? (
        <span aria-hidden="true" className="size-4 shrink-0" />
      ) : null}
      {words.person ? (
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-caption font-semibold text-foreground"
        >
          {initialsOf(words.person.name)}
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {hasTick ? (
          <label htmlFor={tickId} className={titleClass}>
            {words.title}
          </label>
        ) : (
          <span className={titleClass}>{words.title}</span>
        )}
        {words.line ? (
          <span className="text-caption text-pretty break-words text-muted-foreground">
            {project && words.line.startsWith(project.name) ? (
              <>
                <ProjectName id={project.id} name={project.name} />
                {words.line.slice(project.name.length)}
              </>
            ) : (
              words.line
            )}
          </span>
        ) : null}
        {'lines' in words && words.lines ? <NoteLines lines={words.lines} /> : null}
        {words.more ? (
          <span className="text-caption text-muted-foreground">{words.more}</span>
        ) : null}
        {'done' in words && words.done ? (
          <span
            data-slot="done-already"
            className="flex items-start gap-1.5 text-caption text-pretty text-muted-foreground"
          >
            <ICONS.actions aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0">{words.done}</span>
          </span>
        ) : null}
        {part.problem ? (
          <Said
            icon={<Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />}
            tone="review"
          >
            {part.problem}
          </Said>
        ) : null}
        {part.state === 'failed' ? (
          <Said
            icon={<CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />}
            tone="failed"
          >
            <span className="font-semibold">{DIDNT_GO}.</span> {part.error}
          </Said>
        ) : null}
        {part.state === 'sent' ? (
          <span className="inline-flex items-center gap-1.5 text-caption font-semibold text-pass-ink">
            <CircleCheck aria-hidden="true" className="size-3.5" />
            {SENT}
          </span>
        ) : null}
        {canSend && (part.state === 'failed' || words.person) ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {part.state === 'failed' && tickable ? (
              <RetrySend ctl={ctl} partKey={part.key} label={TRY_AGAIN} name={words.title} />
            ) : null}
            {words.person ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`${PREVIEW} ${words.person.name}'s email`}
                onClick={() => {
                  if (words.person) onPreview(words.person.id)
                }}
              >
                <ICONS.preview aria-hidden="true" />
                {PREVIEW}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  )
}

/** A line the server said about a part, with its mark. */
function Said({
  icon,
  tone,
  children,
}: {
  icon: ReactNode
  tone: 'review' | 'failed'
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'flex items-start gap-1.5 text-caption text-pretty',
        tone === 'review' ? 'text-review-ink' : 'text-destructive-ink',
      )}
    >
      {icon}
      <span className="min-w-0">{children}</span>
    </span>
  )
}

/** A deal note's lines: its heads ("Agreed:"), each over its points. */
function NoteLines({ lines }: { lines: readonly string[] }) {
  const blocks: { head: string | null; points: string[] }[] = []
  for (const line of lines) {
    const last = blocks.at(-1)
    if (line.startsWith('- ') && last) last.points.push(line.slice(2))
    else if (line.startsWith('- ')) blocks.push({ head: null, points: [line.slice(2)] })
    else blocks.push({ head: line, points: [] })
  }
  return (
    <span className="flex flex-col gap-1 pt-0.5 text-caption text-muted-foreground">
      {blocks.map((block, index) => (
        <span key={index} className="flex flex-col gap-0.5">
          {block.head ? <span className="font-semibold text-foreground">{block.head}</span> : null}
          {block.points.length > 0 ? (
            <ul className="list-disc pl-4">
              {block.points.map((point, at) => (
                <li key={at} className="text-pretty break-words">
                  {point}
                </li>
              ))}
            </ul>
          ) : null}
        </span>
      ))}
    </span>
  )
}
