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
 * **By the keyboard** (PLAN-V41 T3-9): Ctrl+Enter (Cmd+Enter on a Mac) in the box is "Sort it", as
 * it saves in "Log meeting". The sorted card has the focus on Send, so Enter sends, as the button
 * says. The focus stays in the panel from one step to the next, unless something else has it by then.
 *
 * **Nothing that was written is lost** (PLAN-V41 T3-9): the panel can be closed at any step, and
 * opens again as it was left (`follow-up-kept.ts`). Closed in the 5 seconds, nothing is sent, and a
 * message says so, with Open (`open-again.ts`). When HubSpot refuses a send after the panel was
 * closed, the same message says why.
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
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { toast } from 'sonner'
import { isMissing, toApiProblem } from '@/api/client'
import {
  useBooking,
  useSendFollowUp,
  useSkipFollowUp,
  useSortFollowUp,
  type Booking,
  type FollowUpSent,
} from '@/api/hooks/bookings'
import { useCallNoteOptions, voiceToolOf } from '@/api/hooks/call-note-counts'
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
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { melbourneDate } from '@/lib/format'
import { HOLD_MS } from '@/lib/hold'
import { isMac } from '@/lib/platform'
import { changeDetail, toastProblem } from '@/lib/problems'
import { toastsAbove } from '@/lib/toasts-above'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { CLEAR_OF_BUTTONS, showFocused } from './clear-of-buttons'
import {
  cardOf,
  sendOf,
  useKeptAnswer,
  useOnceAnswered,
  type CardNow,
  type KeptAnswer,
} from './follow-up-kept'
import { HoldUndo, UNDO_GUARD_MS } from './hold-undo'
import { useOpenAgain } from './open-again'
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
  NOT_SENT_KEPT,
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
const CARD = '[data-slot="follow-up-card"]'
/** A button whose change is on its way keeps the focus: dimmed, and never `disabled`. */
const WAITS = 'aria-disabled:opacity-50'
/** The panel's steps before the card, which goes by its own id. */
const QUESTION = 'question'
const SORTING = 'sorting'

export interface FollowUpPanelProps {
  /** The booking that was asked about. Null: closed. */
  bookingId: string | null
  onClose: () => void
  returnFocus?: () => HTMLElement | null
  holdMs?: number
}

/** A follow-up's box saves as it is left, so the one being typed in is left before the card goes. */
function leaveBox(): void {
  const box = document.activeElement
  if (box instanceof HTMLElement && box.closest(CARD)) box.blur()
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
  kept,
  holdMs,
  sendButton,
  onStartAgain,
  onSkip,
  skipping,
  onSent,
}: {
  booking: Booking
  card: CardNow
  kept: KeptAnswer
  holdMs: number
  /** Send, for the panel to put the focus on as the card comes. */
  sendButton: RefObject<HTMLButtonElement | null>
  onStartAgain: () => void
  onSkip: () => void
  skipping: boolean
  /** HubSpot has it. */
  onSent: (sent: FollowUpSent) => void
}) {
  const wentId = useId()
  const notesId = useId()
  const notesHelpId = useId()
  const nextId = useId()
  const nextHelpId = useId()
  const { changeCard } = kept
  const { trouble, refused } = card
  const openAgain = useOpenAgain(booking.id)
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  // The browser's Back closes the panel too, and the card has gone by `popstate`. Every new browser
  // says before it moves (the Navigation API, which TypeScript 5 has no types for).
  useEffect(() => {
    const { navigation } = window as { navigation?: EventTarget }
    navigation?.addEventListener('navigate', leaveBox)
    return () => {
      navigation?.removeEventListener('navigate', leaveBox)
    }
  }, [])
  const send = useSendFollowUp(booking.id)
  const hold = useDialogHold(holdMs, () => {
    // Closed by signing out, nothing is kept and nothing is said.
    if (kept.isKept()) toast(NOT_SENT_KEPT, openAgain)
  })
  const undoButton = useRef<HTMLButtonElement>(null)
  const today = melbourneDate()
  const busy = hold.holding || send.isPending || skipping
  const onPhone = useMediaQuery(PHONE)
  // Someone with no HubSpot user can't own a HubSpot task, and this card has no "For" box. The
  // server refuses the send (409 `no_hubspot_user`), so Send waits here until the tasks are off.
  const noUserId = useId()
  const noUser = useNoHubSpotUser() && card.tasks.length > 0

  // The card comes with the focus on Send, where the second press of a double "Sort it" would land.
  // That one sends nothing: Send takes no press for its first moment, as Undo does.
  const ready = useRef(false)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      ready.current = true
    }, UNDO_GUARD_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [])

  const wasHolding = useRef(false)
  useEffect(() => {
    if (hold.holding) undoButton.current?.focus()
    else if (wasHolding.current) sendButton.current?.focus()
    wasHolding.current = hold.holding
  }, [hold.holding, sendButton])

  // Said on the card, or in a message when the panel was closed before HubSpot answered.
  const notSent = (why: Partial<CardNow>, say: () => void): void => {
    changeCard(why)
    if (!shown.current && kept.isKept()) say()
  }
  const sendNow = (): void => {
    send.mutateAsync(sendOf(card)).then(
      (sent) => {
        if (sent.status === 'done' || sent.status === 'nothing') {
          onSent(sent)
          return
        }
        const trouble = sentTrouble(sent)
        notSent({ trouble }, () => toast.warning(trouble, openAgain))
      },
      (error: unknown) => {
        const refused = toApiProblem(error)
        notSent({ refused }, () =>
          toast.error(refused.title, { ...openAgain, description: changeDetail(refused) }),
        )
      },
    )
  }
  const confirm = (): void => {
    if (!ready.current || busy || noUser) return
    changeCard({ trouble: null, refused: null })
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

  // Who sorted it. When AI couldn't, the line above says so, and what to do: AI isn't off then.
  let sortedBy = null
  if (card.sortedBy === 'ai') {
    sortedBy = <AiMadeMark edited={card.edited} className="min-w-0" />
  } else if (!card.unsure) {
    sortedBy = (
      <p data-slot="sorted-by-you" className="min-w-0 text-muted-foreground">
        {SORTED_BY_YOU}
      </p>
    )
  }

  return (
    <div
      data-slot="follow-up-card"
      className={cn('flex flex-col gap-5', CLEAR_OF_BUTTONS)}
      onKeyDown={onKeyDown}
      onKeyUp={showFocused}
    >
      {card.unsure ? (
        <p
          data-slot="follow-up-unsure"
          className="flex items-start gap-2 rounded-lg border border-review bg-review-soft p-3 text-review-ink"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">
            {card.sortedBy === 'ai' ? (
              <>
                <span className="font-semibold">{CHECK_THIS}</span>{' '}
              </>
            ) : null}
            {card.unsure}
          </span>
        </p>
      ) : null}
      {sortedBy || onPhone ? (
        <div className="flex items-start justify-between gap-2">
          {sortedBy}
          {/* On a phone the foot holds two buttons in one row, so this one sits up here. */}
          {onPhone ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              className="-mt-2 -mr-2 ml-auto shrink-0 touch:h-11"
              onClick={onStartAgain}
            >
              {START_AGAIN}
            </Button>
          ) : null}
        </div>
      ) : null}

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
          value={card.went}
          onChange={(value) => {
            changeCard({ went: value, edited: true })
          }}
        />
      </section>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={notesId}>{NOTES}</Label>
        <Textarea
          id={notesId}
          value={card.notes}
          rows={4}
          maxLength={ANSWER_MAX}
          disabled={busy}
          aria-describedby={notesHelpId}
          className={cn('min-h-24', TOUCH_TEXT)}
          onChange={(event) => {
            changeCard({ notes: event.target.value, edited: true })
          }}
        />
        <p id={notesHelpId} className="text-caption text-muted-foreground">
          {NOTES_HELP}
        </p>
      </div>

      <fieldset disabled={busy} className="min-w-0">
        <TaskList
          tasks={card.tasks}
          editing
          today={today}
          adding={{
            value: card.adding,
            onChange: (adding) => {
              changeCard({ adding })
            },
          }}
          onSave={(tasks) => {
            changeCard({ tasks, edited: true })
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
          value={card.nextStep}
          maxLength={NEXT_STEP_MAX}
          autoComplete="off"
          disabled={busy}
          aria-describedby={nextHelpId}
          className={TOUCH_TEXT}
          onChange={(event) => {
            changeCard({ nextStep: event.target.value, edited: true })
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
                disabled={send.isPending}
                aria-disabled={skipping || undefined}
                className={cn('max-sm:shrink-0', WAITS)}
                onClick={onSkip}
              >
                {skipping ? SKIPPING : SKIP}
              </Button>
              <Button
                ref={sendButton}
                type="button"
                className={cn('max-sm:min-w-0 max-sm:flex-1', WAITS)}
                disabled={skipping || noUser}
                aria-disabled={send.isPending || undefined}
                aria-busy={send.isPending || undefined}
                aria-describedby={noUser ? noUserId : undefined}
                aria-keyshortcuts="Enter"
                // A key still down since "Sort it" isn't a press on Send.
                onKeyDown={(event) => {
                  if (event.repeat) event.preventDefault()
                }}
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
  const steps = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const sortButton = useRef<HTMLButtonElement>(null)
  const sendButton = useRef<HTMLButtonElement>(null)
  const [mac] = useState(isMac)
  const onPhone = useMediaQuery(PHONE)
  const canWrite = useCanWrite('calendar.book')
  // The mic is the call note box's own, so it follows call notes' voice tool. Without the Call
  // logs tick the options can't be read, and the box is typed in.
  const options = useCallNoteOptions(useCan('companies.call_logs'))
  const tool = voiceToolOf(options.data)
  const mic = !onPhone && tool !== 'typing' ? tool : null
  const kept = useKeptAnswer(booking.id)
  const { text, source, card } = kept.answer
  const onceAnswered = useOnceAnswered(kept.forget)
  const [missing, setMissing] = useState(false)
  const sort = useSortFollowUp(booking.id)
  const skip = useSkipFollowUp(booking.id)
  const name = booking.company?.name?.trim() ?? ''

  // The focus goes with the work: the box as the question comes, so typing starts at once, and Send
  // as the card does. Between the two, the panel's own part has it: what had it goes with its step.
  const step = card?.id ?? (sort.isPending ? SORTING : QUESTION)
  const opened = useRef(false)
  /** Back at the question, the focus goes to the box, or to "Sort it" when its press failed. */
  const toBox = useRef(true)
  useLayoutEffect(() => {
    const opening = !opened.current
    opened.current = true
    const on = document.activeElement ?? document.body
    // "Add a follow-up", kept open, takes it itself.
    if (on !== steps.current && steps.current?.contains(on)) return
    // Once the panel is open, only when nothing has it: the person may be at work beside the panel.
    if (!opening && !on.contains(steps.current)) return
    let to: HTMLElement | null = steps.current
    if (step === QUESTION) to = toBox.current ? box.current : sortButton.current
    // Send is off while the card has tasks that can't go.
    else if (step !== SORTING && sendButton.current?.disabled === false) to = sendButton.current
    to?.focus({ preventScroll: true })
  }, [step])

  const skipIt = (): void => {
    if (skip.isPending) return
    skip.mutateAsync().then(() => {
      toast(SKIPPED)
      onceAnswered(onClose)
    }, toastProblem)
  }
  const sortIt = (): void => {
    const words = text.trim()
    if (words === '') {
      setMissing(true)
      box.current?.focus()
      return
    }
    if (sort.isPending) return
    toBox.current = document.activeElement === box.current
    sort.mutateAsync({ text: words, source }).then(
      (sorted) => {
        // Closed while it was sorted, the card is there once it opens again. Changed since, the
        // words stay, and this card is of older ones.
        kept.change((now) => (now.text.trim() === words ? { ...now, card: cardOf(sorted) } : now))
      },
      () => undefined, // said under the box
    )
  }

  const question = (
    <div key={QUESTION} className="flex flex-col gap-4">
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
              const typed = event.target.value
              kept.change((now) => ({ ...now, text: typed }))
              setMissing(false)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
              if (event.altKey || event.shiftKey) return
              event.preventDefault()
              if (!event.repeat) sortIt()
            }}
          />
          {mic && canWrite ? (
            <NoteMic
              className="absolute right-2 bottom-2"
              tool={mic}
              box={box}
              names={name ? [name] : []}
              onText={(said) => {
                kept.change((now) => ({
                  ...now,
                  text: (now.text.trim() ? `${now.text.trimEnd()} ${said}` : said).slice(
                    0,
                    ANSWER_MAX,
                  ),
                  source: 'mic',
                }))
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
            aria-disabled={skip.isPending || undefined}
            className={cn('max-sm:shrink-0', WAITS)}
            onClick={skipIt}
          >
            {skip.isPending ? SKIPPING : SKIP}
          </Button>
          <Button
            ref={sortButton}
            type="button"
            className="max-sm:min-w-0 max-sm:flex-1"
            aria-keyshortcuts="Control+Enter Meta+Enter"
            onClick={sortIt}
          >
            {SORT_IT}
            <KbdGroup aria-hidden="true" className="touch:hidden max-sm:hidden">
              <Kbd>{mac ? 'Cmd' : 'Ctrl'}</Kbd>
              <Kbd>Enter</Kbd>
            </KbdGroup>
          </Button>
        </div>
      ) : null}
    </div>
  )
  const sorting = (
    <div key={SORTING} data-slot="follow-up-sorting" className="flex flex-col gap-3">
      <AiWorking {...aiTask('meeting_follow_up', name)} state="working" />
      <div aria-hidden="true">
        <SkeletonLines count={3} />
      </div>
    </div>
  )

  return (
    <div ref={steps} tabIndex={-1} className="outline-none">
      {card ? (
        <CardToCheck
          // A new sort is a new card: its own hold and its own send.
          key={card.id}
          booking={booking}
          card={card}
          kept={kept}
          holdMs={holdMs}
          sendButton={sendButton}
          onStartAgain={() => {
            toBox.current = true
            kept.change((now) => ({ ...now, card: null }))
          }}
          onSkip={skipIt}
          skipping={skip.isPending}
          onSent={(sent) => {
            toast.success(sent.status === 'nothing' ? FOLLOW_UP_CLOSED : FOLLOW_UP_SENT)
            onceAnswered(onSent)
          }}
        />
      ) : sort.isPending ? (
        sorting
      ) : (
        question
      )}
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
      onClose={() => {
        leaveBox()
        onClose()
      }}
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
