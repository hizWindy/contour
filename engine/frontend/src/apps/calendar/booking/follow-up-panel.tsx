/**
 * "How did it go?" after a booked meeting (PLAN-V35 T6-8, choice 46), at
 * `/calendar?follow_up=<id>`: Today's item opens it once the meeting has ended.
 *
 * 1. **The answer:** the rep types what happened, or says it (the note box's own mic, on a laptop
 *    while a voice tool is on). About 20 seconds.
 * 2. **AI sorts it** into one card, shown the usual way while it works (`AiWorking`): how it went,
 *    the notes, the follow-up tasks and the deal's next step. With the AI off, the card is the
 *    rep's own words to finish by hand, and it says so.
 * 3. **The rep checks the card** and changes what is wrong: the same follow-up fields as a call
 *    note's (`TaskList`). "Send to HubSpot", or Enter when no box has it, starts the 5-second hold
 *    with Undo (a double press sends once, `hold-undo.tsx`). Then HubSpot gets the outcome, the note and the tasks, once.
 * 4. **Or "Don't ask again"**, which closes the question with nothing sent.
 *
 * On a phone each step's buttons are one row (44px each), so the card isn't hidden under them:
 * "Don't ask again" beside the main button. "Start again" sits at the top of the card there.
 *
 * What happened is said in place: sent (the panel closes, and Today's item goes), only part of it
 * sent (the server's words, and Send again writes only what is missing), or a refusal in the
 * server's own sentence. A follow-up that is already done, closed or not yet due says so, with
 * nothing to press.
 *
 * When a thank-you email is coming (PLAN-V41 T3-4), the panel stays open after the send, and the
 * email shows under it (`use-after-answer.ts`, `thank-you-after.tsx`).
 */
import { CircleAlert, MessageSquareText, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { isMissing, toApiProblem, type ApiProblem } from '@/api/client'
import {
  useBooking,
  useSendFollowUp,
  useSkipFollowUp,
  useSortFollowUp,
  type Booking,
  type FollowUpCard,
  type FollowUpSent,
  type FollowUpTask,
} from '@/api/hooks/bookings'
import { useCallNoteOptions, voiceToolOf } from '@/api/hooks/call-note-counts'
import type { CallNoteTask } from '@/api/types'
import { TaskList } from '@/apps/companies/call-logs/note-parts'
import { NoteMic } from '@/apps/companies/call-notes/note-mic'
import { useDialogHold } from '@/apps/deals/use-hold'
import { useCan, useCanWrite } from '@/auth/can'
import { useNoHubSpotUser } from '@/auth/hubspot-user'
import { AiMadeMark, AiWorking, aiTask } from '@/components/ai-working'
import { Countdown } from '@/components/countdown'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Segmented } from '@/components/motion/segmented'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { melbourneDate } from '@/lib/format'
import { HOLD_MS } from '@/lib/hold'
import { toastProblem } from '@/lib/problems'
import { toastsAbove } from '@/lib/toasts-above'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { CLEAR_OF_BUTTONS, showFocused } from './clear-of-buttons'
import { HoldUndo } from './hold-undo'
import { PanelShell } from './panel-shell'
import { ThankYouAfter } from './thank-you-after'
import { useAfterAnswer } from './use-after-answer'
import {
  ANSWER_HELP,
  ANSWER_LABEL,
  ANSWER_NEEDED,
  ANSWER_PLACEHOLDER,
  bookingLine,
  CANCELLED_TITLE,
  CHECK_THIS,
  FOLLOW_UP_CLOSED,
  FOLLOW_UP_DONE,
  FOLLOW_UP_FAILED,
  FOLLOW_UP_SENT,
  FOLLOW_UP_SKIPPED,
  HOW_DID_IT_GO,
  LOADING_MEETING,
  NEXT_STEP,
  NEXT_STEP_HELP,
  NOT_MINE_TITLE,
  NOT_MINE_WORDS,
  NOT_PAST_YET,
  NOTES,
  NOTES_HELP,
  SEND_TO_HUBSPOT,
  sendingIn,
  SENDING_TO_HUBSPOT,
  sentTrouble,
  SKIP,
  SKIPPED,
  SKIPPING,
  SORT_FAILED,
  SORT_IT,
  SORTED_BY_YOU,
  START_AGAIN,
  TASKS_NEED_A_HUBSPOT_USER,
  WENT,
  WENT_WORDS,
} from './words'

const ANSWER_MAX = 4000
const NEXT_STEP_MAX = 300
const TOUCH_TEXT = 'touch:text-body max-sm:text-body'
/** A task made on this card has no id on the server: the list needs one to tell them apart. */
const LOCAL = 'new-'

export interface FollowUpPanelProps {
  /** The booking that was asked about. Null: closed. */
  bookingId: string | null
  onClose: () => void
  returnFocus?: () => HTMLElement | null
  holdMs?: number
}

function asRows(tasks: readonly FollowUpTask[]): CallNoteTask[] {
  return tasks.map((task, index) => ({
    id: `${LOCAL}${String(index)}-${crypto.randomUUID()}`,
    subject: task.subject,
    due: task.due,
    due_words: task.due_words,
    kind: task.kind,
    in_hubspot: false,
    owner: null,
  }))
}

function asTasks(rows: readonly CallNoteTask[]): FollowUpTask[] {
  return rows.map((row) => ({
    subject: row.subject,
    due: row.due,
    due_words: row.due_words,
    kind: row.kind,
  }))
}

/** A box or a button keeps its own Enter. */
function keepsEnter(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(
      'input, textarea, select, button, a, [role="radio"], [role="switch"], [role="combobox"]',
    ) !== null
  )
}

/** The card to check, and its send. */
function CardToCheck({
  booking,
  card,
  holdMs,
  onStartAgain,
  onSkip,
  skipping,
  onSent,
}: {
  booking: Booking
  card: FollowUpCard
  holdMs: number
  onStartAgain: () => void
  onSkip: () => void
  skipping: boolean
  onSent: (sent: FollowUpSent) => void
}) {
  const wentId = useId()
  const notesId = useId()
  const notesHelpId = useId()
  const nextId = useId()
  const nextHelpId = useId()
  const [went, setWent] = useState(card.went)
  const [notes, setNotes] = useState(card.notes)
  const [rows, setRows] = useState<CallNoteTask[]>(() => asRows(card.tasks))
  const [nextStep, setNextStep] = useState(card.next_step ?? '')
  const [edited, setEdited] = useState(false)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [refused, setRefused] = useState<ApiProblem | null>(null)
  const send = useSendFollowUp(booking.id)
  const hold = useDialogHold(holdMs)
  const undoButton = useRef<HTMLButtonElement>(null)
  const sendButton = useRef<HTMLButtonElement>(null)
  const today = melbourneDate()
  const busy = hold.holding || send.isPending || skipping
  const onPhone = useMediaQuery(PHONE)
  // Someone with no HubSpot user can't own a HubSpot task, and this card has no "For" box. The
  // server refuses the send (409 `no_hubspot_user`), so Send waits here until the tasks are off.
  const noUserId = useId()
  const noUser = useNoHubSpotUser() && rows.length > 0

  const wasHolding = useRef(false)
  useEffect(() => {
    if (hold.holding) undoButton.current?.focus()
    else if (wasHolding.current) sendButton.current?.focus()
    wasHolding.current = hold.holding
  }, [hold.holding])

  const sendNow = (): void => {
    send.mutate(
      { went, notes: notes.trim(), tasks: asTasks(rows), next_step: nextStep.trim() || null },
      {
        onSuccess: (sent) => {
          if (sent.status === 'done' || sent.status === 'nothing') onSent(sent)
          else setTrouble(sentTrouble(sent))
        },
        onError: (error) => {
          setRefused(toApiProblem(error))
        },
      },
    )
  }
  const confirm = (): void => {
    if (busy || noUser) return
    setTrouble(null)
    setRefused(null)
    hold.start(sendNow)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (
      event.key !== 'Enter' ||
      event.defaultPrevented ||
      event.repeat ||
      event.nativeEvent.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      keepsEnter(event.target)
    ) {
      return
    }
    event.preventDefault()
    confirm()
  }

  return (
    <div
      data-slot="follow-up-card"
      className={cn('flex flex-col gap-5', CLEAR_OF_BUTTONS)}
      onKeyDown={onKeyDown}
      onKeyUp={showFocused}
    >
      {card.unsure ? (
        <p className="flex items-start gap-2 rounded-lg border border-review bg-review-soft p-3 text-review-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">
            <span className="font-semibold">{CHECK_THIS}</span> {card.unsure}
          </span>
        </p>
      ) : null}
      <div className="flex items-start justify-between gap-2">
        {card.sorted_by === 'person' ? (
          <p data-slot="sorted-by-you" className="min-w-0 text-muted-foreground">
            {SORTED_BY_YOU}
          </p>
        ) : (
          <AiMadeMark edited={edited} className="min-w-0" />
        )}
        {/* On a phone the foot holds two buttons in one row, so this one sits up here. */}
        {onPhone ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            className="-mt-2 -mr-2 shrink-0 touch:h-11"
            onClick={onStartAgain}
          >
            {START_AGAIN}
          </Button>
        ) : null}
      </div>

      <section aria-labelledby={wentId} className="flex flex-col gap-2">
        <h3 id={wentId} className="text-ui font-semibold text-foreground">
          {WENT}
        </h3>
        <Segmented
          aria-labelledby={wentId}
          options={(['held', 'no_show'] as const).map((value) => ({
            value,
            label: WENT_WORDS[value],
            disabled: busy,
          }))}
          value={went}
          onChange={(value) => {
            setWent(value)
            setEdited(true)
          }}
        />
      </section>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={notesId}>{NOTES}</Label>
        <Textarea
          id={notesId}
          value={notes}
          rows={4}
          maxLength={ANSWER_MAX}
          disabled={busy}
          aria-describedby={notesHelpId}
          className={cn('min-h-24', TOUCH_TEXT)}
          onChange={(event) => {
            setNotes(event.target.value)
            setEdited(true)
          }}
        />
        <p id={notesHelpId} className="text-caption text-muted-foreground">
          {NOTES_HELP}
        </p>
      </div>

      <fieldset disabled={busy} className="min-w-0">
        <TaskList
          tasks={rows}
          editing
          today={today}
          onSave={(next) => {
            setRows(next)
            setEdited(true)
          }}
          onCancel={() => undefined}
        />
        {noUser ? (
          <p
            id={noUserId}
            data-slot="follow-up-no-user"
            className="mt-2 flex items-start gap-2 rounded-lg border border-review bg-review-soft p-3 text-review-ink"
          >
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{TASKS_NEED_A_HUBSPOT_USER}</span>
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={nextId}>{NEXT_STEP}</Label>
        <Input
          id={nextId}
          value={nextStep}
          maxLength={NEXT_STEP_MAX}
          autoComplete="off"
          disabled={busy}
          aria-describedby={nextHelpId}
          className={TOUCH_TEXT}
          onChange={(event) => {
            setNextStep(event.target.value)
            setEdited(true)
          }}
        />
        <p id={nextHelpId} className="text-caption text-muted-foreground">
          {NEXT_STEP_HELP}
        </p>
      </div>

      {trouble ? (
        <p
          role="alert"
          data-slot="follow-up-trouble"
          className="flex items-start gap-2 rounded-lg border border-review bg-review-soft p-3 text-review-ink"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{trouble}</span>
        </p>
      ) : null}
      {refused ? (
        <p
          role="alert"
          data-slot="follow-up-refused"
          className="flex items-start gap-2 rounded-lg border border-destructive bg-destructive-soft p-3 text-destructive-ink"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">
            <span className="font-semibold">{refused.title}.</span> {refused.detail ?? ''}
          </span>
        </p>
      ) : null}

      <div
        ref={toastsAbove}
        // In view while the card scrolls under it, covering the panel's own padding below and
        // beside it (`--card-pad-*`, from `panel-shell.tsx`), as the booking card's row does.
        className="sticky -bottom-(--card-pad-b) z-20 -mx-(--card-pad-x) -mb-(--card-pad-b) flex flex-col gap-3 border-t bg-popover px-(--card-pad-x) pt-3 pb-(--card-pad-b)"
      >
        {hold.holding ? <Countdown ms={holdMs} words={sendingIn} slot="follow-up-hold" /> : null}
        <p role="status" aria-live="polite" className="sr-only">
          {send.isPending ? SENDING_TO_HUBSPOT : ''}
        </p>
        <div
          data-slot="follow-up-actions"
          // Undo takes the whole row on a phone, as the buttons it replaces did.
          className="flex flex-wrap items-center justify-end gap-2 max-sm:flex-nowrap max-sm:[&>[data-slot=hold-undo]]:flex-1"
        >
          {hold.holding ? (
            <HoldUndo ref={undoButton} onUndo={hold.undo} />
          ) : (
            <>
              {onPhone ? null : (
                <Button type="button" variant="ghost" disabled={busy} onClick={onStartAgain}>
                  {START_AGAIN}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                className="max-sm:shrink-0"
                onClick={onSkip}
              >
                {skipping ? SKIPPING : SKIP}
              </Button>
              <Button
                ref={sendButton}
                type="button"
                className="max-sm:min-w-0 max-sm:flex-1"
                disabled={busy || noUser}
                aria-busy={send.isPending || undefined}
                aria-describedby={noUser ? noUserId : undefined}
                aria-keyshortcuts="Enter"
                onClick={confirm}
              >
                {send.isPending ? SENDING_TO_HUBSPOT : SEND_TO_HUBSPOT}
                {send.isPending ? null : (
                  <Kbd aria-hidden="true" className="touch:hidden">
                    Enter
                  </Kbd>
                )}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** The question, the sort and the card, for one booking that can be answered. */
function FollowUp({
  booking,
  holdMs,
  onClose,
  onSent,
}: {
  booking: Booking
  holdMs: number
  onClose: () => void
  onSent: () => void
}) {
  const answerId = useId()
  const helpId = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const onPhone = useMediaQuery(PHONE)
  const canWrite = useCanWrite('calendar.book')
  // The mic is the call note box's own, so it follows call notes' voice tool. Without the Call
  // logs tick the options can't be read, and the box is typed in.
  const options = useCallNoteOptions(useCan('companies.call_logs'))
  const tool = voiceToolOf(options.data)
  const mic = !onPhone && tool !== 'typing' ? tool : null
  const [text, setText] = useState('')
  const [source, setSource] = useState<'typed' | 'mic'>('typed')
  const [missing, setMissing] = useState(false)
  const [card, setCard] = useState<FollowUpCard | null>(null)
  const sort = useSortFollowUp(booking.id)
  const skip = useSkipFollowUp(booking.id)
  const name = booking.company?.name?.trim() ?? ''

  // Typing starts at once: the box has the focus as the question opens.
  useEffect(() => {
    box.current?.focus()
  }, [])

  const skipIt = (): void => {
    if (skip.isPending) return
    skip.mutate(undefined, {
      onSuccess: () => {
        toast(SKIPPED)
        onClose()
      },
      onError: toastProblem,
    })
  }
  const sortIt = (): void => {
    const words = text.trim()
    if (words === '') {
      setMissing(true)
      box.current?.focus()
      return
    }
    if (sort.isPending) return
    sort.mutate(
      { text: words, source },
      {
        onSuccess: (sorted) => {
          setCard(sorted)
        },
      },
    )
  }

  if (card) {
    return (
      <CardToCheck
        // A new sort is a new card: its own fields.
        key={`${card.notes}|${String(card.tasks.length)}`}
        booking={booking}
        card={card}
        holdMs={holdMs}
        onStartAgain={() => {
          setCard(null)
        }}
        onSkip={skipIt}
        skipping={skip.isPending}
        onSent={(sent) => {
          toast.success(sent.status === 'nothing' ? FOLLOW_UP_CLOSED : FOLLOW_UP_SENT)
          onSent()
        }}
      />
    )
  }

  if (sort.isPending) {
    return (
      <div data-slot="follow-up-sorting" className="flex flex-col gap-3">
        <AiWorking {...aiTask('meeting_follow_up', name)} state="working" />
        <div aria-hidden="true">
          <SkeletonLines count={3} />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={answerId}>{ANSWER_LABEL}</Label>
        <div className="relative">
          <Textarea
            ref={box}
            id={answerId}
            value={text}
            rows={5}
            maxLength={ANSWER_MAX}
            placeholder={ANSWER_PLACEHOLDER}
            disabled={!canWrite}
            aria-invalid={missing ? true : undefined}
            aria-describedby={helpId}
            className={cn('min-h-32', TOUCH_TEXT, mic && 'pb-14')}
            onChange={(event) => {
              setText(event.target.value)
              setMissing(false)
            }}
          />
          {mic && canWrite ? (
            <NoteMic
              className="absolute right-2 bottom-2"
              tool={mic}
              box={box}
              names={name ? [name] : []}
              onText={(said) => {
                setText((now) =>
                  (now.trim() ? `${now.trimEnd()} ${said}` : said).slice(0, ANSWER_MAX),
                )
                setSource('mic')
                setMissing(false)
              }}
            />
          ) : null}
        </div>
        <p
          id={helpId}
          className={cn('text-caption', missing ? 'text-destructive-ink' : 'text-muted-foreground')}
        >
          {missing ? ANSWER_NEEDED : ANSWER_HELP}
        </p>
      </div>
      {sort.error ? <ErrorState error={sort.error} context={SORT_FAILED} onRetry={sortIt} /> : null}
      {canWrite ? (
        <div className="flex flex-wrap items-center justify-end gap-2 max-sm:flex-nowrap">
          <Button
            type="button"
            variant="outline"
            disabled={skip.isPending}
            className="max-sm:shrink-0"
            onClick={skipIt}
          >
            {skip.isPending ? SKIPPING : SKIP}
          </Button>
          <Button type="button" className="max-sm:min-w-0 max-sm:flex-1" onClick={sortIt}>
            {SORT_IT}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** A follow-up with nothing to press: why, in one line. */
function Closed({ words }: { words: string }) {
  return (
    <p data-slot="follow-up-closed" className="text-ui text-muted-foreground">
      {words}
    </p>
  )
}

export default function FollowUpPanel({
  bookingId,
  onClose,
  returnFocus,
  holdMs = HOLD_MS,
}: FollowUpPanelProps) {
  const read = useBooking(bookingId)
  const open = bookingId !== null
  const booking = open ? read.data : undefined
  // Read once as the panel opens: a meeting that ends while it is open is the server's to refuse.
  const [now] = useState(() => Date.now())
  const afterAnswer = useAfterAnswer(bookingId, onClose)

  let body = null
  if (!open) {
    body = null
  } else if (booking) {
    body =
      booking.status === 'cancelled' ? (
        <Closed words={CANCELLED_TITLE} />
      ) : booking.follow_up === 'done' ? (
        <Closed words={FOLLOW_UP_DONE} />
      ) : booking.follow_up === 'skipped' ? (
        <Closed words={FOLLOW_UP_SKIPPED} />
      ) : Date.parse(booking.ends_at) > now ? (
        <Closed words={NOT_PAST_YET} />
      ) : (
        <FollowUp
          key={booking.id}
          booking={booking}
          holdMs={holdMs}
          onClose={onClose}
          onSent={afterAnswer}
        />
      )
  } else if (read.error && isMissing(read.error)) {
    body = <EmptyState title={NOT_MINE_TITLE} description={NOT_MINE_WORDS} headingLevel={3} />
  } else if (read.error) {
    body = (
      <ErrorState
        error={read.error}
        context={FOLLOW_UP_FAILED}
        onRetry={() => void read.refetch()}
      />
    )
  } else {
    body = (
      <Pending label={LOADING_MEETING}>
        <SkeletonLines count={4} />
      </Pending>
    )
  }

  return (
    <PanelShell
      open={open}
      onClose={onClose}
      slot="follow-up"
      icon={MessageSquareText}
      title={HOW_DID_IT_GO}
      description={booking ? bookingLine(booking) : undefined}
      returnFocus={returnFocus}
    >
      {body}
      <ThankYouAfter booking={booking} />
    </PanelShell>
  )
}
