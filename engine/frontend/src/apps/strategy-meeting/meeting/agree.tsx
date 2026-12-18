/**
 * "What did we agree?" (PLAN-V38 choices 24 and 25, the prototype's card under the project).
 *
 * - **Talk, or type** ("For example: Jo sends the layout by Friday"). Each note is saved as it is
 *   made (`./outbox.ts`): with the network down it waits here ("Saved here. It will send when
 *   you're back online.") and goes with the same key once it is back.
 * - **Then "AI heard:"** and the words, and under them each proposal: an action (who, and by when),
 *   a HubSpot change (the field, from and to), or "Already open: … So no new action." Add (or Add
 *   both) takes them all, with the chair's picks; Not now leaves them, and its toast's Undo shows
 *   them again, as new, with the focus back in the box to type in.
 * - **An unsure owner** asks "Who owns this?", with the team to pick from. The card never guesses:
 *   Add without someone says so at the box.
 * - **With AI off** a note is kept as it is, and the chair adds the action by hand on the same
 *   card. AI's words carry the AI-made mark.
 * - **Agreed for the project:** what was added, with Take back until the minutes go.
 *
 * Nothing here goes to HubSpot: the minutes send it, after the chair checks them.
 */
import { useQueryClient } from '@tanstack/react-query'
import { CloudOff, TriangleAlert } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { toast } from 'sonner'
import { toApiProblem, type ApiProblem } from '@/api/client'
import { AiMadeMark, AiWorking } from '@/components/ai-working'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { addDays } from '@/lib/due-date'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { ICONS } from '../kit'
import { dayWords, firstName } from '../kit/words'
import {
  addAction,
  addPicks,
  keepMeeting,
  leavePicks,
  removeAction,
  removeChange,
  undoLeave,
  type Meeting,
  type MeetingItem,
  type MeetingNote,
  type Person,
  type Pick,
} from './api'
import { isOpenNote } from './items'
import type { OutNote } from './outbox'
import { TalkButton, TalkLive } from './talk'
import type { Talk } from './use-talk'
import {
  ACTION,
  ADD,
  ADD_ACTION,
  addWords,
  AGREE,
  AGREE_LINE,
  AGREE_LINE_OFF,
  AGREE_LINE_TYPED,
  agreedForWords,
  AI_HEARD,
  BY_HAND,
  BY_WHEN,
  changeWords,
  heardNameWords,
  HUBSPOT_CHANGE,
  KEPT_IN_CONTOUR,
  leftOutWords,
  NOT_NOW,
  notAddedWords,
  NOTHING_NEW,
  OK,
  OR,
  ownerDayWords,
  PICK_A_DAY,
  PICK_SOMEONE,
  PICK_SOMEONE_LINE,
  quoted,
  readyWords,
  REMOVE,
  replacesWords,
  SAVED_HERE,
  SAVING_NOTE,
  SAY_WHAT,
  TAKE_BACK,
  THE_NOTE,
  TYPE_HINT,
  TYPE_LABEL,
  UNDO,
  WHAT,
  WHO_DOES_IT,
  WHO_OWNS,
} from './words'

/** 16px in a box on a touch screen, so a phone doesn't zoom in (DESIGN.md "Touch"). */
const TOUCH_TEXT = 'touch:text-body max-sm:text-body'
/**
 * A busy button keeps the focus (DESIGN.md "A busy button keeps the focus"): while its press is
 * on its way it is dimmed and marked off with `aria-disabled`, never `disabled`, and a second
 * press sends nothing. `disabled` is kept for the meeting ending (`locked`), which no press here
 * starts: the focus is on End meeting then.
 */
const WAITS = 'aria-disabled:opacity-50'
/** The longest note and the longest action the server takes. */
export const NOTE_MAX = 4000
const ACTION_MAX = 500

/** What went wrong, in the server's words: its title, then what to do. */
function ProblemLine({ problem }: { problem: { title: string; detail?: string | null } }) {
  return (
    <p role="alert" className="flex items-start gap-2 text-ui text-pretty text-destructive-ink">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{[problem.title, problem.detail].filter(Boolean).join(' ')}</span>
    </p>
  )
}

function Field({
  id,
  label,
  error,
  children,
  className,
}: {
  id: string
  label: string
  error?: string | undefined
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-caption text-destructive-ink">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function OwnerSelect({
  id,
  label,
  team,
  value,
  error,
  disabled,
  onChange,
}: {
  id: string
  label: string
  team: readonly Person[]
  value: string
  error?: string | undefined
  disabled?: boolean
  onChange: (personId: string) => void
}) {
  return (
    <Field id={id} label={label} error={error} className="flex-[1_1_12rem]">
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn('w-full', TOUCH_TEXT)}
        >
          <SelectValue placeholder={PICK_SOMEONE} />
        </SelectTrigger>
        <SelectContent>
          {team.map((person) => (
            <SelectItem key={person.id} value={person.id}>
              {person.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

function DayInput({
  id,
  value,
  today,
  error,
  disabled,
  onChange,
}: {
  id: string
  value: string
  today: string
  error?: string | undefined
  disabled?: boolean
  onChange: (day: string) => void
}) {
  return (
    <Field id={id} label={BY_WHEN} error={error} className="flex-[0_1_11rem]">
      <Input
        id={id}
        type="date"
        min={today}
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        className={TOUCH_TEXT}
      />
    </Field>
  )
}

function focusById(id: string): void {
  document.getElementById(id)?.focus()
}

/** A box for one note, under the words it was made from. */
function NoteBox({ body, children }: { body: string | null; children: ReactNode }) {
  return (
    <div
      data-slot="meeting-note"
      className="flex flex-col gap-3 rounded-lg border bg-background p-4"
    >
      {body ? <p className="text-ui text-pretty text-muted-foreground">{quoted(body)}</p> : null}
      {children}
    </div>
  )
}

interface NoteProps {
  meetingId: string
  note: MeetingNote
  team: readonly Person[]
  today: string
  /** The project on screen. */
  projectId: string | null
  meetingOn: string
  locked: boolean
  onDismiss: (noteId: string) => void
  /** The note is handled: the focus goes back to the box to type in. */
  onDone: () => void
}

/** What AI heard in a note: each proposal, to add with the chair's picks, or leave. */
function HeardNote({ meetingId, note, team, today, locked, onDone }: NoteProps) {
  const client = useQueryClient()
  const base = useId()
  const actions = note.actions.filter((action) => action.state === 'new')
  const changes = note.changes.filter((change) => change.state === 'new')
  const open = note.already_open.filter((one) => one.state === 'new')
  const [owners, setOwners] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      note.actions.map((action) => [action.key, action.ask_owner ? '' : (action.owner?.id ?? '')]),
    ),
  )
  const [days, setDays] = useState<Record<string, string>>(() =>
    Object.fromEntries(note.actions.map((action) => [action.key, action.due_on])),
  )
  const [errors, setErrors] = useState<Record<string, { owner?: string; day?: string }>>({})
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [problem, setProblem] = useState<ApiProblem | null>(null)
  const count = actions.length + changes.length
  const ownerId = (key: string) => `${base}-owner-${key}`
  const dayId = (key: string) => `${base}-day-${key}`

  /** Sends one press, and says whether it went. A press while one is on its way sends nothing. */
  const send = async (call: () => Promise<Meeting>): Promise<boolean> => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setProblem(null)
    try {
      keepMeeting(client, await call())
      onDone()
      return true
    } catch (error) {
      // The press didn't go: the button keeps the focus, and the line says why.
      setProblem(toApiProblem(error))
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const add = (): void => {
    if (running.current) return
    const wrong: Record<string, { owner?: string; day?: string }> = {}
    const picks: Pick[] = []
    let first: string | null = null
    for (const action of actions) {
      const owner = owners[action.key] ?? ''
      const day = days[action.key] ?? action.due_on
      const bad: { owner?: string; day?: string } = {}
      if (!owner) bad.owner = PICK_SOMEONE_LINE
      if (!day || day < today) bad.day = PICK_A_DAY
      if (bad.owner || bad.day) {
        wrong[action.key] = bad
        first ??= bad.owner ? ownerId(action.key) : dayId(action.key)
      }
      picks.push({ key: action.key, owner_id: owner || null, due_on: day })
    }
    setErrors(wrong)
    if (first) {
      focusById(first)
      return
    }
    for (const change of changes) picks.push({ key: change.key })
    for (const one of open) picks.push({ key: one.key })
    void send(() => addPicks(meetingId, note.id, picks))
  }

  const leave = async (): Promise<void> => {
    const keys = [...actions, ...changes, ...open].map((proposal) => proposal.key)
    if (!(await send(() => leavePicks(meetingId, note.id, keys)))) return
    // The card has gone by now: Undo runs on its own, and puts the focus back in the box.
    toast(notAddedWords(note.body), {
      action: {
        label: UNDO,
        onClick: () => {
          undoLeave(meetingId, note.id, keys).then((meeting) => {
            keepMeeting(client, meeting)
            onDone()
          }, toastProblem)
        },
      },
    })
  }

  return (
    <NoteBox body={null}>
      <p className="text-ui text-pretty">
        <span className="font-semibold">{AI_HEARD}</span>{' '}
        <span className="text-muted-foreground">{quoted(note.body)}</span>
      </p>
      <ul className="flex flex-col gap-4">
        {actions.map((action) => (
          <li key={action.key} data-slot="meeting-proposal" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                <ICONS.actions aria-hidden="true" />
                {ACTION}
              </Badge>
              <span className="min-w-0 flex-[1_1_14rem] text-body font-semibold text-pretty">
                {action.what}
              </span>
            </div>
            {action.ask_owner && action.owner_heard ? (
              <p className="text-caption text-pretty text-muted-foreground">
                {heardNameWords(action.owner_heard)}
              </p>
            ) : null}
            <div className="flex flex-wrap items-start gap-3">
              <OwnerSelect
                id={ownerId(action.key)}
                label={action.ask_owner || !action.owner ? WHO_OWNS : WHO_DOES_IT}
                team={team}
                value={owners[action.key] ?? ''}
                error={errors[action.key]?.owner}
                disabled={locked}
                onChange={(person) => {
                  setOwners((now) => ({ ...now, [action.key]: person }))
                  setErrors((now) => ({
                    ...now,
                    [action.key]: { ...now[action.key], owner: undefined },
                  }))
                }}
              />
              <DayInput
                id={dayId(action.key)}
                value={days[action.key] ?? action.due_on}
                today={today}
                error={errors[action.key]?.day}
                disabled={locked}
                onChange={(day) => {
                  setDays((now) => ({ ...now, [action.key]: day }))
                  setErrors((now) => ({
                    ...now,
                    [action.key]: { ...now[action.key], day: undefined },
                  }))
                }}
              />
            </div>
            {action.due_reason ? (
              <p className="text-caption text-pretty text-muted-foreground">{action.due_reason}</p>
            ) : null}
            {action.replaces ? (
              <p className="text-caption text-pretty text-muted-foreground">
                {replacesWords(action.replaces.what)}
              </p>
            ) : null}
          </li>
        ))}
        {changes.map((change) => (
          <li
            key={change.key}
            data-slot="meeting-proposal"
            className="flex flex-wrap items-center gap-2"
          >
            <Badge variant="outline">
              <ICONS.changed aria-hidden="true" />
              {HUBSPOT_CHANGE}
            </Badge>
            <span className="min-w-0 text-body text-pretty">
              {changeWords(change.field_label, change.from_value, change.to_value)}
            </span>
            {change.action_what ? (
              <span className="text-caption text-muted-foreground">{change.action_what}</span>
            ) : null}
          </li>
        ))}
        {open.map((one) => (
          <li key={one.key} className="text-ui text-pretty text-muted-foreground">
            {one.words}
          </li>
        ))}
      </ul>
      {note.dropped > 0 ? (
        <p className="text-caption text-pretty text-muted-foreground">
          {leftOutWords(note.dropped)}
        </p>
      ) : null}
      {problem ? <ProblemLine problem={problem} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {count > 0 ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={locked}
                aria-disabled={busy || undefined}
                onClick={add}
                className={WAITS}
              >
                {addWords(count)}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={locked}
                aria-disabled={busy || undefined}
                onClick={() => {
                  void leave()
                }}
                className={WAITS}
              >
                {NOT_NOW}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={locked}
              aria-disabled={busy || undefined}
              onClick={add}
              className={WAITS}
            >
              {OK}
            </Button>
          )}
        </div>
        <AiMadeMark brief />
      </div>
    </NoteBox>
  )
}

/** An action the chair adds by hand: AI is off, it couldn't read the note, or found nothing. */
function ByHand({
  meetingId,
  projectId,
  team,
  today,
  meetingOn,
  start,
  locked,
  onAdded,
}: {
  meetingId: string
  projectId: string
  team: readonly Person[]
  today: string
  meetingOn: string
  start: string
  locked: boolean
  onAdded: () => void
}) {
  const client = useQueryClient()
  const base = useId()
  const [what, setWhat] = useState(start.trim().slice(0, ACTION_MAX))
  const [owner, setOwner] = useState('')
  const week = addDays(meetingOn, 7)
  const [day, setDay] = useState(week < today ? today : week)
  const [errors, setErrors] = useState<{ what?: string; owner?: string; day?: string }>({})
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [problem, setProblem] = useState<ApiProblem | null>(null)
  const ids = { what: `${base}-what`, owner: `${base}-owner`, day: `${base}-day` }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    // A second Enter or press while the action is on its way sends nothing.
    if (running.current) return
    const wrong: { what?: string; owner?: string; day?: string } = {}
    if (!what.trim()) wrong.what = SAY_WHAT
    if (!owner) wrong.owner = PICK_SOMEONE_LINE
    if (!day || day < today) wrong.day = PICK_A_DAY
    setErrors(wrong)
    const first = wrong.what ? ids.what : wrong.owner ? ids.owner : wrong.day ? ids.day : null
    if (first) {
      focusById(first)
      return
    }
    running.current = true
    setBusy(true)
    setProblem(null)
    try {
      keepMeeting(
        client,
        await addAction(meetingId, {
          project_id: projectId,
          what: what.trim(),
          owner_id: owner,
          due_on: day,
        }),
      )
      onAdded()
    } catch (error) {
      // It didn't go: the focus stays where it was (the button, or the box Enter was pressed in).
      setProblem(toApiProblem(error))
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return (
    <form
      noValidate
      aria-label={BY_HAND}
      onSubmit={(event) => {
        void submit(event)
      }}
      className="flex flex-col gap-3"
    >
      <Field id={ids.what} label={WHAT} error={errors.what}>
        <Input
          id={ids.what}
          value={what}
          maxLength={ACTION_MAX}
          disabled={locked}
          aria-invalid={errors.what ? true : undefined}
          aria-describedby={errors.what ? `${ids.what}-error` : undefined}
          onChange={(event) => {
            setWhat(event.target.value)
          }}
          className={TOUCH_TEXT}
        />
      </Field>
      <div className="flex flex-wrap items-start gap-3">
        <OwnerSelect
          id={ids.owner}
          label={WHO_DOES_IT}
          team={team}
          value={owner}
          error={errors.owner}
          disabled={locked}
          onChange={setOwner}
        />
        <DayInput
          id={ids.day}
          value={day}
          today={today}
          error={errors.day}
          disabled={locked}
          onChange={setDay}
        />
      </div>
      {problem ? <ProblemLine problem={problem} /> : null}
      <div>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={locked}
          aria-disabled={busy || undefined}
          className={WAITS}
        >
          {ADD_ACTION}
        </Button>
      </div>
    </form>
  )
}

/** A note AI didn't turn into anything: kept as it is (AI off), failed, or nothing found. */
function PlainNote({
  meetingId,
  note,
  team,
  today,
  projectId,
  meetingOn,
  locked,
  onDismiss,
  onDone,
}: NoteProps) {
  const found = note.ai_state === 'done'
  const [byHand, setByHand] = useState(!found)
  return (
    <NoteBox body={note.body}>
      <p className="flex items-start gap-2 text-ui text-pretty">
        {note.ai_state === 'failed' ? (
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-destructive-ink"
          />
        ) : null}
        <span>{found ? NOTHING_NEW : (note.ai_words ?? NOTHING_NEW)}</span>
      </p>
      {byHand && projectId ? (
        <ByHand
          meetingId={meetingId}
          projectId={projectId}
          team={team}
          today={today}
          meetingOn={meetingOn}
          start={note.body}
          locked={locked}
          onAdded={() => {
            onDismiss(note.id)
            onDone()
          }}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {!byHand && projectId ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={locked}
            onClick={() => {
              setByHand(true)
            }}
          >
            {BY_HAND}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={locked}
          onClick={() => {
            onDismiss(note.id)
            onDone()
          }}
        >
          {found ? OK : NOT_NOW}
        </Button>
      </div>
    </NoteBox>
  )
}

/** A note in this browser still to send: saved here, on its way, or refused. */
function WaitingNote({
  entry,
  offline,
  aiOn,
  onRemove,
}: {
  entry: OutNote
  offline: boolean
  aiOn: boolean
  onRemove: (key: string) => void
}) {
  return (
    <NoteBox body={entry.body}>
      {entry.refused ? (
        <div className="flex flex-col gap-2">
          <ProblemLine problem={entry.refused} />
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onRemove(entry.key)
              }}
            >
              {REMOVE}
            </Button>
          </div>
        </div>
      ) : offline ? (
        <p className="flex items-start gap-2 text-ui text-pretty text-muted-foreground">
          <CloudOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {SAVED_HERE}
        </p>
      ) : aiOn ? (
        <AiWorking state="working" verb="Reading" subject={THE_NOTE} />
      ) : (
        <p className="text-ui text-muted-foreground">{SAVING_NOTE}</p>
      )}
    </NoteBox>
  )
}

/** What was agreed for the project on screen, with Take back until the minutes go. */
function AgreedList({
  meeting,
  item,
  today,
  locked,
  onDone,
}: {
  meeting: Meeting
  item: MeetingItem
  today: string
  locked: boolean
  /** Nothing agreed is left for the focus: it goes back to the box to type in. */
  onDone: () => void
}) {
  const client = useQueryClient()
  const titleId = useId()
  const [busy, setBusy] = useState<string | null>(null)
  const running = useRef(false)
  /** A row taken back: its button, and where the focus goes once the row has left, best first. */
  const leaving = useRef<{ button: HTMLElement; places: HTMLElement[] } | null>(null)
  const actions = meeting.actions.filter((action) => action.project_id === item.project_id)
  const changes = meeting.changes.filter((change) => change.project_id === item.project_id)

  // DESIGN.md "The focus after a row leaves": the next row's Take back, else the one before, else
  // the heading, and with nothing left the box to type in. Never the top of the page.
  useEffect(() => {
    const left = leaving.current
    if (!left || left.button.isConnected) return
    leaving.current = null
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    const place = left.places.find((one) => one.isConnected)
    if (place) place.focus()
    else onDone()
  })

  if (!item.project_id || (actions.length === 0 && changes.length === 0)) return null

  const takeBack = async (
    button: HTMLElement,
    id: string,
    call: () => Promise<Meeting>,
  ): Promise<void> => {
    // A second press, here or on another row, while one is on its way sends nothing.
    if (running.current) return
    running.current = true
    setBusy(id)
    // Read as it is pressed: the neighbours stay when the list comes again.
    const buttons = [...(button.closest('ul')?.querySelectorAll<HTMLElement>('button') ?? [])]
    const at = buttons.indexOf(button)
    const heading = document.getElementById(titleId)
    leaving.current = {
      button,
      places: [...buttons.slice(at + 1), ...buttons.slice(0, at).reverse()].concat(
        heading ? [heading] : [],
      ),
    }
    try {
      keepMeeting(client, await call())
    } catch (error) {
      // It didn't go: the row stays, and its button keeps the focus.
      leaving.current = null
      const problem = toApiProblem(error)
      toast.error(problem.title, { description: problem.detail ?? undefined })
    } finally {
      running.current = false
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2 border-t pt-4">
      <h4 id={titleId} tabIndex={-1} className="text-ui font-semibold">
        {agreedForWords(item.company_name?.trim() || item.deal_name)}
      </h4>
      <ul className="flex flex-col gap-2">
        {actions.map((action) => (
          <li key={action.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ui">
            <Badge variant="outline">
              <ICONS.actions aria-hidden="true" />
              {ACTION}
            </Badge>
            <span className="min-w-0 flex-[1_1_12rem] text-pretty">{action.what}</span>
            <span className="text-caption text-muted-foreground">
              {ownerDayWords(
                action.owner ? firstName(action.owner.name) : null,
                dayWords(action.due_on, today),
              )}
            </span>
            {action.can_remove ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={locked}
                aria-disabled={busy !== null || undefined}
                aria-label={`${TAKE_BACK}: ${action.what}`}
                onClick={(event) => {
                  void takeBack(event.currentTarget, action.id, () =>
                    removeAction(meeting.id, action.id),
                  )
                }}
                className={WAITS}
              >
                {TAKE_BACK}
              </Button>
            ) : null}
          </li>
        ))}
        {changes.map((change) => (
          <li key={change.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ui">
            <Badge variant="outline">
              <ICONS.changed aria-hidden="true" />
              {HUBSPOT_CHANGE}
            </Badge>
            <span className="min-w-0 flex-[1_1_12rem] text-pretty">
              {changeWords(change.field_label, change.from_value, change.to_value)}
            </span>
            {change.where === 'contour' ? (
              <span className="text-caption text-muted-foreground">{KEPT_IN_CONTOUR}</span>
            ) : null}
            {change.can_remove ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={locked}
                aria-disabled={busy !== null || undefined}
                aria-label={`${TAKE_BACK}: ${change.field_label}`}
                onClick={(event) => {
                  void takeBack(event.currentTarget, change.id, () =>
                    removeChange(meeting.id, change.id),
                  )
                }}
                className={WAITS}
              >
                {TAKE_BACK}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

export interface AgreeCardProps {
  meeting: Meeting
  item: MeetingItem
  today: string
  /** Talk in the card (a laptop), or null: pinned at the bottom, or no Talk. */
  talk: Talk | null
  /** Talk is on this screen, here or pinned: the card's line says "Say it or type it". */
  canTalk: boolean
  onTalk: () => void
  draft: string
  onDraft: (text: string) => void
  onNote: (body: string) => void
  /** This project's notes still in this browser. */
  pending: readonly OutNote[]
  offline: boolean
  dismissed: readonly string[]
  onRemove: (key: string) => void
  onDismiss: (noteId: string) => void
  /** The meeting is ending: nothing more is added. */
  locked: boolean
  /** The box to type in, for the screen to give it the focus. */
  inputRef?: RefObject<HTMLInputElement | null>
}

export function AgreeCard({
  meeting,
  item,
  today,
  talk,
  canTalk,
  onTalk,
  draft,
  onDraft,
  onNote,
  pending,
  offline,
  dismissed,
  onRemove,
  onDismiss,
  locked,
  inputRef,
}: AgreeCardProps) {
  const titleId = useId()
  const inputId = useId()
  const ownInput = useRef<HTMLInputElement>(null)
  const input = inputRef ?? ownInput
  const [empty, setEmpty] = useState(false)
  const saved = new Set(meeting.notes.map((note) => note.client_key))
  const waiting = pending.filter((entry) => !saved.has(entry.key))
  const notes = meeting.notes.filter(
    (note) =>
      note.project_id === item.project_id && !dismissed.includes(note.id) && isOpenNote(note),
  )
  const read = notes.filter((note) => note.ai_state === 'done').at(-1)
  const readCount = read
    ? [...read.actions, ...read.changes].filter((proposal) => proposal.state === 'new').length
    : 0
  const line = !meeting.ai_on ? AGREE_LINE_OFF : canTalk ? AGREE_LINE : AGREE_LINE_TYPED
  const focusInput = (): void => {
    input.current?.focus()
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const body = draft.trim()
    if (!body) {
      setEmpty(true)
      focusInput()
      return
    }
    setEmpty(false)
    onNote(body.slice(0, NOTE_MAX))
    onDraft('')
  }

  const shared = {
    meetingId: meeting.id,
    team: meeting.team,
    today,
    projectId: item.project_id,
    meetingOn: meeting.meeting_on,
    locked,
    onDismiss,
    onDone: focusInput,
  }

  return (
    <section
      aria-labelledby={titleId}
      data-slot="meeting-agree"
      className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <h3 id={titleId} className="text-section font-semibold">
          {AGREE}
        </h3>
        <p className="text-caption text-pretty text-muted-foreground">{line}</p>
      </div>

      <form noValidate onSubmit={submit} className="flex flex-wrap items-center gap-3">
        {talk ? (
          <>
            <TalkButton talk={talk} onToggle={onTalk} disabled={locked} />
            <span aria-hidden="true" className="text-caption text-muted-foreground">
              {OR}
            </span>
          </>
        ) : null}
        <div className="min-w-0 flex-[1_1_16rem]">
          <label htmlFor={inputId} className="sr-only">
            {TYPE_LABEL}
          </label>
          <Input
            id={inputId}
            ref={input}
            data-slot="meeting-note-input"
            value={draft}
            maxLength={NOTE_MAX}
            placeholder={TYPE_HINT}
            autoComplete="off"
            enterKeyHint="send"
            disabled={locked}
            aria-invalid={empty ? true : undefined}
            aria-describedby={empty ? `${inputId}-error` : undefined}
            onChange={(event) => {
              onDraft(event.target.value)
              if (empty) setEmpty(false)
            }}
            className={TOUCH_TEXT}
          />
        </div>
        <Button type="submit" variant="outline" disabled={locked}>
          {ADD}
        </Button>
        {empty ? (
          <p id={`${inputId}-error`} className="basis-full text-caption text-destructive-ink">
            {SAY_WHAT}
          </p>
        ) : null}
      </form>

      {talk ? <TalkLive talk={talk} /> : null}

      <p role="status" className="sr-only">
        {read ? readyWords(readCount) : ''}
      </p>

      {waiting.map((entry) => (
        <WaitingNote
          key={entry.key}
          entry={entry}
          offline={offline}
          aiOn={meeting.ai_on}
          onRemove={onRemove}
        />
      ))}

      {notes.map((note) =>
        note.ai_state === 'waiting' ? (
          <NoteBox key={note.id} body={note.body}>
            <AiWorking state="working" verb="Reading" subject={THE_NOTE} />
          </NoteBox>
        ) : note.ai_state === 'done' &&
          [...note.actions, ...note.changes, ...note.already_open].length > 0 ? (
          <HeardNote key={note.id} note={note} {...shared} />
        ) : (
          <PlainNote key={note.id} note={note} {...shared} />
        ),
      )}

      <AgreedList meeting={meeting} item={item} today={today} locked={locked} onDone={focusInput} />
    </section>
  )
}
