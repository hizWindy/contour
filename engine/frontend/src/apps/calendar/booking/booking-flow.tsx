/**
 * Booking, or moving, a meeting from the booking card (PLAN-V35 T6-4, choices 42 to 44): the card
 * (`booking-card.tsx`), its one button, the 5-second hold with Undo, the send, and what happened.
 *
 * - **The card is the only confirm.** "Book it" (or Enter, when no box or button has the focus)
 *   starts the 5-second hold: the card stays, the fields lock, and Undo takes the focus. Undo, Esc
 *   or closing the card sends nothing.
 * - **One send, under one key** made as the card opens. A second press, a retry or Finish never
 *   books a second meeting: the server answers with the first.
 * - **What can happen, each said in place:**
 *   - booked (or moved): the card closes and a toast says when, and who was invited;
 *   - Outlook didn't confirm in time (`sending`): the card stays and says so, with Finish, which
 *     sends only what is missing;
 *   - Outlook refused, or the server never answered: no invite went, or we don't know, with Try
 *     again under the same key. The fields stay locked, because the server kept the first try;
 *   - booked in Outlook but HubSpot's half is missing: said, with Finish;
 *   - the time has passed, or the guest has no email: the server's own sentence, and the card
 *     opens again to fix it.
 * - **A clash never blocks.** The card says what it clashes with, and the button stays on.
 * - **A move** changes the time and, when asked, the place. Its people and title stay.
 * - **Closing** is the box's own button (the dialog's, or the sheet's), and Esc: the card adds no
 *   second "Close" of its own.
 * - **A double press books once.** The second press of a double Enter or a double tap lands on
 *   Undo, which took the first one's place: Undo takes no press for the first 400 ms of the hold,
 *   and never a key held down (`hold-undo.tsx`). Esc still undoes at once.
 * - **By voice** (the Assistant's card, `apps/assistant/card/booking.tsx`): what holds the card can
 *   press its button, change a part and undo (`BookingFlowHandle`), and hears how it ended.
 */
import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert, TriangleAlert } from 'lucide-react'
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { toApiProblem, type ApiProblem } from '@/api/client'
import {
  bookingKeys,
  newBookingKey,
  useBookingDraft,
  useBookMeeting,
  useFinishBooking,
  useFreeTimes,
  useMoveBooking,
  type Booking,
  type BookingDraft,
} from '@/api/hooks/bookings'
import { useDialogHold } from '@/apps/deals/use-hold'
import { Countdown } from '@/components/countdown'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { useDebounced } from '@/hooks/useDebounced'
import { HOLD_MS } from '@/lib/hold'
import { CALENDAR_PATH } from '../words'
import { safeZone, wallTime } from '../time'
import { BookingCard } from './booking-card'
import { HoldUndo } from './hold-undo'
import {
  clockOf,
  draftBody,
  fieldsFrom,
  isClock,
  isDay,
  type BookingFields,
  type BookingStart,
} from './start'
import {
  alreadyBooked,
  BOOK_IT,
  BOOKED,
  bookedLine,
  BOOKING_NOW,
  bookingIn,
  CANCEL,
  CANCELLED_TITLE,
  CANCELLED_WORDS,
  CLOSE,
  DONE,
  DRAFT_FAILED,
  FAILED_TITLE,
  FAILED_WORDS,
  FINISH,
  FINISHING,
  HUBSPOT_TITLE,
  LOADING_CARD,
  MOVE_IT,
  MOVED,
  movedLine,
  MOVING_NOW,
  movingIn,
  NOT_SENT,
  OPEN_CALENDAR,
  SENDING_TITLE,
  TRY_AGAIN,
  unfinishedWords,
  UNSURE_TITLE,
  UNSURE_WORDS,
} from './words'

/** A draft waits this long after the last key, so one request goes out per pause. */
const SETTLE_MS = 250

/** Refusals the person can fix on the card: it opens again. Anything else is tried again as is. */
function fixable(problem: ApiProblem): boolean {
  return [403, 404, 409, 422].includes(problem.status)
}

/** A box, a button or a link keeps its own Enter. */
function keepsEnter(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(
      'input, textarea, select, button, a, [role="radio"], [role="switch"], [role="combobox"], [contenteditable="true"]',
    ) !== null
  )
}

/** How a confirm ended, for what pressed it from outside (a spoken "send it"). */
export type BookingOutcome =
  /** Booked or moved: the card has closed. */
  | { kind: 'done'; booking: Booking; moved: boolean }
  /** Undo, Esc or the card closing in the 5 seconds: nothing was sent. */
  | { kind: 'undone' }
  /** It didn't go through, or not all of it: the card stays and says this. */
  | { kind: 'trouble'; words: string }

export interface BookingFlowHandle {
  /** Esc: Undo while the hold runs, and true then. False: the card may close. */
  escape: () => boolean
  /** True while it is being sent: the card stays until the server answers. */
  busy: () => boolean
  /** True while the 5 seconds run. */
  holding: () => boolean
  /**
   * As the card's button pressed: the hold starts, and the promise says how it ended. The hold
   * already running gives the same promise. Null: the card can't be sent yet.
   */
  confirm: () => Promise<BookingOutcome> | null
  /** A part changed from outside the card. False: the card is locked (the hold, a send). */
  change: (changes: Partial<BookingFields>) => boolean
  /**
   * Another day, another time of day, or both, as `2026-12-08` and `15:00`. The half not given
   * stays as the card has it. False: the card is locked, or the value isn't a day or a time.
   */
  setWhen: (day: string | null, time: string | null) => boolean
}

export interface BookingFlowProps {
  start: BookingStart
  onClose: () => void
  /** Booked, moved or finished, as the card closes. */
  onDone?: (booking: Booking) => void
  /** The page under the card is Calendar, so its toast needs no link there. */
  onCalendar?: boolean
  holdMs?: number
  ref?: Ref<BookingFlowHandle>
  /**
   * Set on the card itself, so what holds it can put the focus there as it opens: Enter then
   * books, and a screen reader starts at the top.
   */
  focusRef?: RefObject<HTMLDivElement | null>
  /**
   * The card draws its own way out beside its button: "Cancel", or "Close" once something went
   * wrong. For a box with no close button of its own (the Assistant's card).
   */
  ownClose?: boolean
}

type Trouble =
  | { kind: 'unfinished'; booking: Booking }
  | { kind: 'cancelled' }
  | { kind: 'retry'; error: ApiProblem }

export function BookingFlow({
  start,
  onClose,
  onDone,
  onCalendar = false,
  holdMs = HOLD_MS,
  ref,
  focusRef,
  ownClose = false,
}: BookingFlowProps) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const moving = Boolean(start.bookingId)
  const [fields, setFields] = useState<BookingFields>(() => fieldsFrom(start))
  // One key for the card's whole life: a second press, a retry and Finish all mean this booking.
  const [sendKey] = useState(newBookingKey)
  const body = useMemo(() => draftBody(start, fields), [start, fields])
  const asked = useDebounced(body, SETTLE_MS)
  const draftQuery = useBookingDraft(asked)
  const draft = draftQuery.data
  const checking = asked !== body || draftQuery.isFetching
  const current = draft !== undefined && !checking && !draftQuery.isPlaceholderData
  const connected = draft?.state === 'connected'
  const free = useFreeTimes(
    fields.minutes ?? draft?.minutes ?? null,
    fields.placeKind ?? draft?.place_kind ?? 'their_office',
    connected,
  )

  const book = useBookMeeting()
  const move = useMoveBooking()
  const finish = useFinishBooking()
  const hold = useDialogHold(holdMs)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  // A refusal the person can fix: shown over the button until the card changes.
  const [refused, setRefused] = useState<ApiProblem | null>(null)
  const confirmed = useRef<BookingDraft | null>(null)
  // Who waits to hear how this confirm ends (a spoken "send it").
  const waiting = useRef<{
    promise: Promise<BookingOutcome>
    tell: (outcome: BookingOutcome) => void
  } | null>(null)
  const tell = (outcome: BookingOutcome): void => {
    const told = waiting.current
    waiting.current = null
    told?.tell(outcome)
  }
  const ownCard = useRef<HTMLDivElement>(null)
  const card = focusRef ?? ownCard
  const undoButton = useRef<HTMLButtonElement>(null)

  const sending = book.isPending || move.isPending
  const locked = hold.holding || sending || finish.isPending || trouble !== null
  const canSend = current && draft.ready && !locked

  // Closing the card in the 5 seconds sends nothing, and says so to who waits.
  useEffect(
    () => () => {
      const told = waiting.current
      waiting.current = null
      told?.tell({ kind: 'undone' })
    },
    [],
  )

  const undo = (): void => {
    if (!hold.holding) return
    hold.undo()
    tell({ kind: 'undone' })
  }

  // Undo takes the focus as the hold starts, and the card gets it back after (WCAG 2.4.3).
  const wasHolding = useRef(false)
  useEffect(() => {
    if (hold.holding) undoButton.current?.focus()
    else if (wasHolding.current && !sending) card.current?.focus()
    wasHolding.current = hold.holding
  }, [hold.holding, sending, card])

  const change = (changes: Partial<BookingFields>): void => {
    setRefused(null)
    setFields((now) => ({ ...now, ...changes }))
  }

  const done = (booking: Booking, repeated: boolean): void => {
    tell({ kind: 'done', booking, moved: moving })
    const title = repeated ? alreadyBooked(booking) : moving ? MOVED : BOOKED
    const description = repeated ? undefined : moving ? movedLine(booking) : bookedLine(booking)
    toast.success(title, {
      description,
      action: onCalendar
        ? undefined
        : {
            label: OPEN_CALENDAR,
            onClick: () => {
              void navigate(CALENDAR_PATH)
            },
          },
    })
    onDone?.(booking)
    onClose()
  }

  const settle = (booking: Booking, repeated = false): void => {
    if (booking.status === 'cancelled') {
      setTrouble({ kind: 'cancelled' })
      tell({ kind: 'trouble', words: `${CANCELLED_TITLE} ${CANCELLED_WORDS}` })
      return
    }
    if (booking.needs_finish || booking.status === 'sending' || booking.status === 'failed') {
      setTrouble({ kind: 'unfinished', booking })
      tell({ kind: 'trouble', words: unfinishedWords(booking) })
      return
    }
    done(booking, repeated)
  }

  const failed = (error: unknown): void => {
    const problem = toApiProblem(error)
    if (fixable(problem)) {
      setRefused(problem)
      tell({ kind: 'trouble', words: problem.detail ?? `${problem.title}. ${NOT_SENT}` })
      // What the server refused may have changed since the draft: it is checked again.
      void client.invalidateQueries({ queryKey: bookingKeys.drafts() })
      return
    }
    setTrouble({ kind: 'retry', error: problem })
    tell({
      kind: 'trouble',
      words: problem.status === 0 ? UNSURE_WORDS : (problem.detail ?? FAILED_WORDS),
    })
  }

  const send = (): void => {
    const checked = confirmed.current
    if (!checked?.starts_at || !checked.ends_at) return
    if (moving && start.bookingId) {
      const placeChanged = fields.placeKind !== null || fields.place !== null
      move.mutate(
        {
          id: start.bookingId,
          body: {
            change_key: sendKey,
            starts_at: checked.starts_at,
            ends_at: checked.ends_at,
            ...(placeChanged ? { place_kind: checked.place_kind, place: checked.place } : {}),
          },
        },
        {
          onSuccess: (booking) => {
            settle(booking)
          },
          onError: failed,
        },
      )
      return
    }
    book.mutate(
      {
        send_key: sendKey,
        source: start.source,
        source_ref: start.sourceRef ?? null,
        title: checked.title,
        starts_at: checked.starts_at,
        ends_at: checked.ends_at,
        place_kind: checked.place_kind,
        place: checked.place,
        company_id: checked.company?.id ?? null,
        contact_id: checked.contact?.id ?? null,
        deal_id: checked.deal?.id ?? null,
        log_to_hubspot: fields.logToHubspot,
      },
      {
        onSuccess: ({ booking, repeated }) => {
          settle(booking, repeated)
        },
        onError: failed,
      },
    )
  }

  const confirm = (): void => {
    if (!canSend) return
    setRefused(null)
    confirmed.current = draft
    hold.start(send)
  }

  useImperativeHandle(ref, () => ({
    escape: () => {
      if (!hold.holding) return false
      undo()
      return true
    },
    busy: () => sending || finish.isPending,
    holding: () => hold.holding,
    confirm: () => {
      if (waiting.current && (hold.holding || sending)) return waiting.current.promise
      if (!canSend) return null
      let resolve: (outcome: BookingOutcome) => void = () => undefined
      const promise = new Promise<BookingOutcome>((settled) => {
        resolve = settled
      })
      waiting.current = { promise, tell: resolve }
      confirm()
      return promise
    },
    change: (changes) => {
      if (locked) return false
      change(changes)
      return true
    },
    setWhen: (day, time) => {
      if (locked || (day !== null && !isDay(day)) || (time !== null && !isClock(time))) {
        return false
      }
      if (day === null && time === null) return false
      // The half that wasn't said stays as the card shows it: the draft's own, in its time zone.
      const wall = draft?.starts_at ? wallTime(draft.starts_at, safeZone(draft.time_zone)) : null
      change({
        startsAt: null,
        day: day ?? (isDay(fields.day) ? fields.day : (wall?.day ?? fields.day)),
        time:
          time ?? (isClock(fields.time) ? fields.time : wall ? clockOf(wall.minutes) : fields.time),
      })
      return true
    },
  }))

  const finishIt = (booking: Booking): void => {
    if (finish.isPending) return
    finish.mutate(booking.id, {
      onSuccess: (now) => {
        settle(now)
      },
      onError: (error) => {
        setTrouble({
          kind: 'unfinished',
          booking: { ...booking, error: toApiProblem(error).detail },
        })
      },
    })
  }

  // Enter books, as on every review card, unless a box or a button has it.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (
      event.key !== 'Enter' ||
      event.defaultPrevented ||
      // A key held down books nothing: only a press does.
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

  let content: ReactNode
  if (draft === undefined && draftQuery.isError) {
    content = (
      <ErrorState
        error={draftQuery.error}
        context={DRAFT_FAILED}
        onRetry={() => {
          void draftQuery.refetch()
        }}
      />
    )
  } else if (draft === undefined) {
    content = (
      <p role="status" className="py-6 text-ui text-muted-foreground">
        {LOADING_CARD}
      </p>
    )
  } else {
    content = (
      <BookingCard
        draft={draft}
        checking={checking}
        fields={fields}
        onChange={change}
        freeTimes={
          connected ? { data: free.data, loading: free.isPending, failed: free.isError } : undefined
        }
        moving={moving}
        locked={locked}
      />
    )
  }

  return (
    <div
      ref={card}
      tabIndex={-1}
      data-slot="booking-flow"
      className="flex flex-col gap-5 outline-none"
      onKeyDown={onKeyDown}
    >
      {content}
      {draft !== undefined && draftQuery.isError && !checking ? (
        <ErrorState
          error={draftQuery.error}
          context={DRAFT_FAILED}
          onRetry={() => {
            void draftQuery.refetch()
          }}
        />
      ) : null}
      {refused ? (
        <div
          role="alert"
          data-slot="booking-refused"
          className="flex items-start gap-2 rounded-lg border border-destructive bg-destructive-soft p-3 text-ui text-destructive-ink"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">
            <span className="font-semibold">{refused.title}.</span> {refused.detail ?? NOT_SENT}
          </span>
        </div>
      ) : null}
      {trouble ? <TroubleBox trouble={trouble} /> : null}
      <div
        data-slot="booking-actions"
        // It stays in view while the card scrolls under it, and covers the box's own padding below
        // and beside it, so nothing shows past it (the box says how much, in `--card-pad-*`). It is above the card's
        // own raised parts (a segmented control's words).
        className="sticky -bottom-(--card-pad-b) z-20 -mx-(--card-pad-x) -mb-(--card-pad-b) flex flex-col gap-3 border-t bg-popover px-(--card-pad-x) pt-3 pb-(--card-pad-b)"
      >
        {hold.holding ? (
          <div className="text-ui text-foreground">
            <Countdown ms={holdMs} words={moving ? movingIn : bookingIn} slot="booking-hold" />
          </div>
        ) : null}
        <p role="status" aria-live="polite" className="sr-only">
          {sending ? (moving ? MOVING_NOW : BOOKING_NOW) : finish.isPending ? FINISHING : ''}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
          {ownClose &&
          !hold.holding &&
          !sending &&
          !finish.isPending &&
          trouble?.kind !== 'cancelled' ? (
            <Button type="button" variant="outline" aria-keyshortcuts="Escape" onClick={onClose}>
              {trouble ? CLOSE : CANCEL}
            </Button>
          ) : null}
          {hold.holding ? (
            <HoldUndo ref={undoButton} onUndo={undo} />
          ) : trouble?.kind === 'unfinished' ? (
            <Button
              type="button"
              disabled={finish.isPending}
              aria-busy={finish.isPending || undefined}
              onClick={() => {
                finishIt(trouble.booking)
              }}
            >
              {finish.isPending ? FINISHING : FINISH}
            </Button>
          ) : trouble?.kind === 'retry' ? (
            <Button
              type="button"
              disabled={sending}
              aria-busy={sending || undefined}
              onClick={() => {
                setTrouble(null)
                send()
              }}
            >
              {TRY_AGAIN}
            </Button>
          ) : trouble?.kind === 'cancelled' ? (
            <Button type="button" variant="outline" onClick={onClose}>
              {DONE}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                disabled={!canSend}
                aria-busy={sending || undefined}
                aria-keyshortcuts="Enter"
                onClick={confirm}
              >
                {sending ? (moving ? MOVING_NOW : BOOKING_NOW) : moving ? MOVE_IT : BOOK_IT}
                {sending ? null : (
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

/** What went wrong with a send, and what the button under it does. */
function TroubleBox({ trouble }: { trouble: Trouble }) {
  if (trouble.kind === 'cancelled') {
    return (
      <div role="alert" data-slot="booking-trouble" className={BOX}>
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          <span className="font-semibold">{CANCELLED_TITLE}</span> {CANCELLED_WORDS}
        </span>
      </div>
    )
  }
  if (trouble.kind === 'retry') {
    // Status 0: the server never answered, so we can't say whether it is booked.
    const unsure = trouble.error.status === 0
    return (
      <div role="alert" data-slot="booking-trouble" data-state="failed" className={BOX}>
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0 break-words">
          <span className="font-semibold">{unsure ? UNSURE_TITLE : FAILED_TITLE}</span>{' '}
          {unsure ? UNSURE_WORDS : (trouble.error.detail ?? FAILED_WORDS)}
        </span>
      </div>
    )
  }
  const { booking } = trouble
  const outlookDone = booking.status === 'booked' || booking.status === 'moved'
  return (
    <div role="alert" data-slot="booking-trouble" data-state={booking.status} className={BOX}>
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 break-words">
        <span className="font-semibold">
          {outlookDone ? HUBSPOT_TITLE : booking.status === 'failed' ? FAILED_TITLE : SENDING_TITLE}
        </span>{' '}
        {unfinishedWords(booking)}
      </span>
    </div>
  )
}

const BOX =
  'flex items-start gap-2 rounded-lg border border-review bg-review-soft p-3 text-ui text-review-ink'
