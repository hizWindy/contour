/**
 * The booking card with its one button (PLAN-V35 T6-4, choices 42 to 44; PLAN-V41 T1-2): who, when
 * and where (`booking-card.tsx`), and "Book it", or "Move it".
 *
 * - **The card is the only confirm, and the press closes it at once.** "Book it" (or Enter, when no
 *   box or button has the focus) hands the booking to the store above the pages (`on-its-way.ts`).
 *   The 5 seconds, Undo, the send and how it ends are the store's: nothing here waits for them.
 * - **One key for the card's whole life,** made as it opens. A card that came back (Undo, or
 *   something to fix) has its first key, and everything that was typed in it.
 * - **"Book it" is off only when the card knows that something is missing** (`can-book.ts`), never
 *   because a check is on its way. The store waits for the check of exactly what was typed.
 * - **Nothing waits for Outlook** (PLAN-V41 T1-3). Three reads, each on its own: the draft (our own
 *   tables, so at once), whether the time is free (`clash.ts`), and my free times, from the moment
 *   the card opens.
 * - **My free times follow the day that was picked** (T2-11), on the calendar, in the day's box or by
 *   voice: that day's come first. One that was pressed, or a new time of day, changes none of them,
 *   so nothing moves under the pointer.
 * - **Why it came back** is said at the top until something is changed. So is why it can't be
 *   pressed: another card books its meeting, in another tab or in this one (`takenBy`, T1-6).
 * - **A clash never blocks.** The card says what else is on then, and the button stays on. One that
 *   arrives after the press is said beside Undo. My own bookings on their way count too (T1-6), and
 *   so do the client meetings that the page shows (T2-11): their time isn't offered, and the card
 *   says so when it is picked.
 * - **A move** changes the time and, when asked, the place and the platform (PLAN-V41 T2-8). Its
 *   people and title stay. The card knows the meeting as it is now, so it can say what happens to
 *   the link it has.
 * - **A double press books once.** The card takes one press, the store takes one booking a key, and
 *   nothing else takes the second press for 0.4 seconds (`press-guard.ts`). Nor does a card that
 *   has just opened take Enter: it is the second press on the button that opened it. The same when
 *   somebody was picked from a list, which goes, so the card has the focus.
 * - **Closing** is its own Cancel, the box's close button, and Esc.
 * - **"Speak it"** (PLAN-V41 T2-9, `use-speak-it.ts`) is over the card, where what holds it puts it
 *   (`head`). It fills boxes and never presses "Book it", which is off while the words are read and
 *   while the card asks who was meant.
 * - **By voice** (the Assistant's card, `apps/assistant/card/booking.tsx`): what holds the card can
 *   press its button and change a part (`BookingFlowHandle`), and hears how it ended.
 */
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import {
  useCallback,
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
import {
  newBookingKey,
  useBookingDraft,
  useClash,
  useFreeTimes,
  type BookingDraftIn,
} from '@/api/hooks/bookings'
import { useOutlookConnection } from '@/api/hooks/calendar'
import { meetingRangesKey } from '@/api/hooks/meetings'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { useDebounced } from '@/hooks/useDebounced'
import { toastsAbove } from '@/lib/toasts-above'
import { cn } from '@/lib/utils'
import { readDay, safeZone } from '../time'
import { BookingCard } from './booking-card'
import { canBook, isAnswerTo, type Checked } from './can-book'
import { calendarLook, clashAsk, clashWords, connectProblem, stillFree } from './clash'
import { CLEAR_OF_BUTTONS, showFocused } from './clear-of-buttons'
import { focusCard } from './hand-focus'
import { UNDO_GUARD_MS } from './hold-undo'
import { keepTyped, sendOff, takenBy, useOnItsWay, type BookingOutcome } from './on-its-way'
import { noteBooking } from './note-bookings'
import { ownThen } from './own-then'
import { guardPresses } from './press-guard'
import { hear } from './speak'
import {
  draftBody,
  fieldsFrom,
  isClock,
  isDay,
  type BookingFields,
  type BookingStart,
} from './start'
import { useSpeakIt, type SpeakIt } from './use-speak-it'
import { newWhen } from './when'
import {
  BOOK_IT,
  CANCEL,
  DRAFT_FAILED,
  LOADING_CARD,
  MOVE_IT,
  NOT_BOOKED_YET,
  NOT_MOVED_YET,
} from './words'

/** A draft waits this long after the last key, so one request goes out per pause. */
const SETTLE_MS = 250

/** A box, a button or a link keeps its own Enter. */
function keepsEnter(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(
      'input, textarea, select, button, a, [role="radio"], [role="switch"], [role="combobox"], [contenteditable="true"]',
    ) !== null
  )
}

export interface BookingFlowHandle {
  /**
   * As the card's button pressed: the card closes, and the promise says how the booking ended.
   * Null: something is missing on the card.
   */
  confirm: () => Promise<BookingOutcome> | null
  /** A part changed from outside the card. False: it was pressed already. */
  change: (changes: Partial<BookingFields>) => boolean
  /** As `change`, from a list that goes as it is pressed: the card has the focus then. */
  pick: (changes: Partial<BookingFields>) => boolean
  /**
   * Another day, another time of day, or both, as `2026-12-08` and `15:00`. The half not given
   * stays as the card has it. False: it was pressed already, or the value isn't a day or a time.
   */
  setWhen: (day: string | null, time: string | null) => boolean
}

export interface BookingFlowProps {
  start: BookingStart
  /** "Book it" was pressed, or the card's own Cancel: it closes now. */
  onClose: () => void
  /** It was handed over: the promise says how it ends. Just before `onClose`. */
  onSent?: (outcome: Promise<BookingOutcome>) => void
  /** Where the focus goes when this card, come back after an Undo, is closed. */
  returnFocus?: () => HTMLElement | null
  holdMs?: number
  ref?: Ref<BookingFlowHandle>
  /**
   * Set on the card itself, so what holds it can put the focus there as it opens: Enter then
   * books, and a screen reader starts at the top.
   */
  focusRef?: RefObject<HTMLDivElement | null>
  /**
   * What stands over the card, with "Speak it" in it. Null in it: a move, or this person has no
   * mic here. Left out: the card has none (the Assistant's, which was spoken already).
   */
  head?: (speak: SpeakIt | null) => ReactNode
  /** It is in a phone's sheet, where "Speak it" opens its small box. */
  onPhone?: boolean
}

/**
 * What the server is asked about: the card as it is, a moment after the last change. Nothing more
 * once it was pressed: the store asks for what it sends, and a card that draws an answer while it
 * fades is gone later.
 */
function useAsked(
  body: BookingDraftIn,
  pressed: RefObject<Promise<BookingOutcome> | null>,
): BookingDraftIn {
  const [asked, setAsked] = useState(body)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (pressed.current === null) setAsked(body)
    }, SETTLE_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [body, pressed])
  return asked
}

export function BookingFlow({
  start,
  onClose,
  onSent,
  returnFocus,
  holdMs,
  ref,
  focusRef,
  head,
  onPhone = false,
}: BookingFlowProps) {
  const client = useQueryClient()
  const moving = Boolean(start.bookingId)
  const [fields, setFields] = useState<BookingFields>(() => fieldsFrom(start))
  const [sendKey] = useState(() => start.sendKey ?? newBookingKey())
  // Why the card came back, or why it can't be pressed now: until something is changed.
  const notYet = moving ? NOT_MOVED_YET : NOT_BOOKED_YET
  const [reason, setReason] = useState<{ title: string | null; words: string } | null>(() =>
    start.reason ? { title: notYet, words: start.reason } : null,
  )
  const reasonBox = useRef<HTMLDivElement>(null)
  // The call note's booking as the card opened: another tab may make one meanwhile.
  const [noteBefore] = useState(() => (start.sourceRef ? noteBooking(start.sourceRef) : null))

  const body = useMemo(() => draftBody(start, fields), [start, fields])
  // One press for one card: the card is still on the screen while it fades.
  const pressed = useRef<Promise<BookingOutcome> | null>(null)
  const asked = useAsked(body, pressed)
  const draftQuery = useBookingDraft(asked)
  const draft = draftQuery.data
  // A move to another place: the meeting as it is now. Calendar's card asks that first anyway, so
  // it is here already. Until the place changes, the last answer has the meeting's own.
  const was =
    useBookingDraft({ booking_id: start.bookingId ?? null }, moving && fields.placeKind !== null)
      .data ?? null
  // The last answer, and what it was asked: it still counts for what hasn't changed since.
  const [last, setLast] = useState<Checked | null>(null)
  if (draft !== undefined && !draftQuery.isPlaceholderData && last?.draft !== draft) {
    setLast({ asked, draft })
  }
  // My calendar at that time, asked on its own: nothing below waits for it. And what of mine Outlook
  // may not have. Client meetings that the page is still reading are seen as they come.
  const ask = clashAsk(asked, last)
  const clash = useClash(ask)
  useIsFetching({ queryKey: meetingRangesKey() })
  const own = ownThen(client, useOnItsWay(), { key: sendKey, bookingId: start.bookingId })
  const calendar = draftQuery.isError
    ? ({ kind: 'none' } as const)
    : calendarLook(body, last, { ask, answer: clash.data, failed: clash.isError }, own)
  const connect = connectProblem(clash.data)

  const known = useOutlookConnection(false).data
  const read = {
    startsAt: draft?.starts_at ?? null,
    zone: draft?.time_zone ?? known?.time_zone ?? null,
  }
  // The day that was picked, whose free times come first. Null: the next 5 working days.
  const [pickedDay, setPickedDay] = useState(() => readDay(fields.day))
  const freeFrom = useDebounced(pickedDay, SETTLE_MS)

  const put = (changes: Partial<BookingFields>): void => {
    setReason(null)
    setFields((now) => ({ ...now, ...changes }))
    // A new time of day comes with the day that the card shows. Only another one was picked.
    const day = readDay(changes.day)
    if (day !== null && day !== newWhen(null, null, fields, read).day) setPickedDay(day)
  }
  const speak = useSpeakIt({
    on: head !== undefined && !moving,
    onPhone,
    companyKey: fields.companyId ?? draft?.company?.id ?? null,
    names: [fields.companyName ?? draft?.company?.name, draft?.contact?.name],
    fill: (answer) => {
      if (pressed.current) return null
      const heard = hear(answer, fields, read)
      if ('changes' in heard) put(heard.changes)
      return heard
    },
  })
  const question = speak?.question ?? null
  const bookable =
    connect === null && canBook(body, last, was) && question === null && speak?.reading !== true
  // My free times, asked for as the card opens. Only a move waits for its meeting's own length.
  const mine = draft?.state ?? known?.state ?? 'connected'
  const offersTimes = mine === 'connected' && (!moving || draft !== undefined)
  const free = useFreeTimes(
    fields.minutes ?? (moving ? (draft?.minutes ?? null) : null),
    fields.placeKind ?? draft?.place_kind ?? 'their_office',
    offersTimes,
    freeFrom,
  )
  const slots = free.data && stillFree(free.data.slots, own)
  // Something of mine takes each of them. "No free times" would be untrue, so nothing is said.
  const allGoing = slots?.length === 0 && free.data?.slots.length !== 0

  const ownCard = useRef<HTMLDivElement>(null)
  const card = focusRef ?? ownCard
  // The card has the focus once it opens, and once a list in it was pressed and went. The second
  // press of a double one lands on it then, and isn't a press of "Book it".
  const settled = useRef(false)
  const settling = useRef<number | undefined>(undefined)
  const settleAgain = useCallback((): void => {
    settled.current = false
    window.clearTimeout(settling.current)
    settling.current = window.setTimeout(() => {
      settled.current = true
    }, UNDO_GUARD_MS)
  }, [])
  useEffect(() => {
    settleAgain()
    return () => {
      window.clearTimeout(settling.current)
    }
  }, [settleAgain])
  useEffect(() => {
    // A card that came back stays kept as it is now: "Connect Outlook calendar" leaves the page.
    keepTyped(sendKey, fields)
  }, [sendKey, fields])
  useEffect(() => {
    // It is said at the top, and the button is at the foot of a card that scrolls.
    if (reason !== null) reasonBox.current?.scrollIntoView({ block: 'nearest' })
  }, [reason])

  /** By hand: what the mic said about the card is over. */
  const change = (changes: Partial<BookingFields>): void => {
    put(changes)
    speak?.changed(changes)
  }

  /** As `change`, from a list or a button that goes as it is pressed: the next Enter books. */
  const pick = (changes: Partial<BookingFields>): void => {
    change(changes)
    settleAgain()
    focusCard(card.current)
  }

  const press = (): Promise<BookingOutcome> | null => {
    if (pressed.current) return pressed.current
    if (!bookable) return null
    const check = last !== null && isAnswerTo(last, body) ? last.draft : null
    const taken = takenBy(client, { start, fields, check }, sendKey, noteBefore)
    if (taken !== null) {
      setReason({ title: taken.booked ? null : notYet, words: taken.words })
      return null
    }
    guardPresses()
    const outcome = sendOff({
      client,
      start,
      fields,
      sendKey,
      last: draft,
      clashSaid:
        calendar.kind === 'clash' ? clashWords(calendar.clashes, safeZone(draft?.time_zone)) : null,
      returnFocus,
      holdMs,
    })
    pressed.current = outcome
    onSent?.(outcome)
    onClose()
    return outcome
  }

  useImperativeHandle(ref, () => ({
    confirm: press,
    change: (changes) => {
      if (pressed.current) return false
      change(changes)
      return true
    },
    pick: (changes) => {
      if (pressed.current) return false
      pick(changes)
      return true
    },
    setWhen: (day, time) => {
      if (pressed.current || (day === null && time === null)) return false
      if ((day !== null && !isDay(day)) || (time !== null && !isClock(time))) return false
      change(newWhen(day, time, fields, read))
      return true
    },
  }))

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
    if (settled.current) void press()
  }

  return (
    <div
      ref={card}
      tabIndex={-1}
      data-slot="booking-flow"
      className={cn('flex flex-col gap-5 outline-none', CLEAR_OF_BUTTONS)}
      onKeyDown={onKeyDown}
      onKeyUp={showFocused}
    >
      {head?.(speak)}
      {reason !== null ? (
        <div
          ref={reasonBox}
          role="alert"
          data-slot="booking-reason"
          className="flex items-start gap-2 rounded-lg border border-review bg-review-soft p-3 text-ui text-review-ink"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">
            {reason.title === null ? null : <span className="font-semibold">{reason.title} </span>}
            {reason.words}
          </span>
        </div>
      ) : null}
      {draftQuery.isError && asked === body ? (
        <ErrorState
          error={draftQuery.error}
          context={DRAFT_FAILED}
          onRetry={() => {
            void draftQuery.refetch()
          }}
        />
      ) : null}
      {moving && draft === undefined ? (
        // A move shows the meeting's own day, time and place, which only its first answer brings.
        draftQuery.isError ? null : (
          <p role="status" className="py-6 text-ui text-muted-foreground">
            {LOADING_CARD}
          </p>
        )
      ) : (
        <BookingCard
          draft={draft}
          asked={last?.asked ?? null}
          body={body}
          calendar={calendar}
          connect={connect}
          said={reason?.words ?? null}
          fields={fields}
          onChange={change}
          onPick={pick}
          freeTimes={
            offersTimes && !allGoing
              ? {
                  data: free.data && slots && { ...free.data, slots },
                  loading: free.isPending,
                  failed: free.isError,
                }
              : undefined
          }
          moving={moving}
          was={was}
          question={question}
          onLeaveOut={() => {
            // A company that can't be found leaves nothing in the card: only the question goes.
            pick(question?.about === 'company' ? {} : { contactId: null, who: null })
            speak?.settle()
          }}
        />
      )}
      <div
        // No message covers "Book it": on a phone, or beside a wide card (T1-6).
        ref={toastsAbove}
        data-slot="booking-actions"
        // It stays in view while the card scrolls under it, and covers the box's own padding below
        // and beside it, so nothing shows past it (the box says how much, in `--card-pad-*`). A box
        // whose padding scrolls with the card says `--card-foot-b: 0px`, so the row keeps its room
        // there. It is above the card's own raised parts (a segmented control's words).
        className="sticky bottom-[var(--card-foot-b,calc(var(--card-pad-b)*-1))] z-20 -mx-(--card-pad-x) -mb-(--card-pad-b) flex items-center justify-end gap-2 border-t bg-popover px-(--card-pad-x) pt-3 pb-(--card-pad-b)"
      >
        <Button type="button" variant="outline" aria-keyshortcuts="Escape" onClick={onClose}>
          {CANCEL}
        </Button>
        <Button
          type="button"
          disabled={!bookable}
          aria-keyshortcuts="Enter"
          className="max-sm:flex-1"
          onClick={(event) => {
            // The second click of a double click that opened the card (`detail` counts them).
            if (settled.current || event.detail < 2) void press()
          }}
        >
          {moving ? MOVE_IT : BOOK_IT}
          <Kbd aria-hidden="true" className="touch:hidden">
            Enter
          </Kbd>
        </Button>
      </div>
    </div>
  )
}
