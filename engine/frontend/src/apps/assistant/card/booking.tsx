/**
 * The Assistant's meeting card (PLAN-V35 T6-4, choices 42 to 44): "Meeting with Jo at Northwind,
 * Tuesday 10, at their office", "Move my Northwind meeting to Thursday at 2" and "Cancel my
 * Northwind meeting", said or typed on any page.
 *
 * The command step books nothing: it only says who, when and which booking (`command.booking`).
 * **This card is the only confirm,** and what it sends goes through Calendar's own routes: the
 * draft, then book, move or cancel. So it is Calendar's booking card (`BookingFlow`) inside the
 * Assistant's sheet, with what the words gave it already filled in.
 *
 * - **Book and move:** who, when and where as the server's draft checked them, with a clash said
 *   and never blocking, the free times, and one button. "Book it" (or Enter, "send it") closes the
 *   card at once (PLAN-V41 T1-2). The 5 seconds, Undo and how it ends are the message's, at the
 *   foot of the page, as for every booking (`calendar/booking/on-its-way.ts`). Undo, or something
 *   to fix, opens Calendar's own booking card with everything typed.
 * - **Cancel:** the meeting, what a cancel does, "Keep it" (which has the focus, so a stray Enter
 *   cancels nothing) and "Cancel the meeting". It also waits 5 seconds with Undo, as every send
 *   from an Assistant card does. "Cancel" said to this card could mean either, so it asks.
 * - **Which one?** A move or a cancel that named no single booking lists the server's choices (at
 *   most 5). The card never picks one itself: a tap, Enter on one, "the second one" or its
 *   company's name does. With none to pick from it says so, with Close.
 * - **Can't book** (`booking.state` isn't `connected`: Outlook not connected, a new sign-in
 *   needed, Calendar off, no "Book meetings in Outlook" tick, or it couldn't be checked): the
 *   server's own words, Close, and a link to Calendar where connecting is. No Send.
 * - **Which company?** A book whose company wasn't found lists the command's choices; the booking
 *   card's own search is under it.
 * - **By voice:** after a spoken command the card listens for "send it" or "cancel" while it is
 *   open. In a long conversation the voice bar's ear reads each turn first with no AI; other words
 *   go to the command step with the card's boxes, so "make it 3 pm" or "make it Thursday" changes
 *   the time (`AssistantChange.day` and `.time`), "half an hour" the length, "online" the place,
 *   "make it Zoom" the platform and "it's about the lease" what it's about (PLAN-V41 T2-9). Enter
 *   does nothing for the first half second, nor while held down. After "send it" the conversation
 *   still hears "cancel" while nothing has gone, and says how the booking ended.
 *
 * Its code loads late, from `card.tsx`: the review card's own chunk doesn't carry Calendar's card.
 */
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
  type RefObject,
} from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import { useShownLink } from '@/auth/can'
import { newBookingKey, useCancelBooking } from '@/api/hooks/bookings'
import { useCallNoteOptions, voiceToolOf } from '@/api/hooks/call-note-counts'
import type { AssistantChange, AssistantCommand } from '@/api/types'
import { BookingFlow, type BookingFlowHandle } from '@/apps/calendar/booking/booking-flow'
import { focusCard } from '@/apps/calendar/booking/hand-focus'
import { HoldUndo } from '@/apps/calendar/booking/hold-undo'
import { undoNewest, type BookingOutcome } from '@/apps/calendar/booking/on-its-way'
import { aboutWith, hubspotIdOf } from '@/apps/calendar/booking/start'
import {
  BOOK_IT,
  CANCEL_THE_MEETING,
  CANCELLED,
  CANCELLING,
  KEEP_IT,
  MOVE_IT,
  OPEN_CALENDAR,
  SENDING_TITLE,
  unfinishedWords,
} from '@/apps/calendar/booking/words'
import { CALENDAR_PATH } from '@/apps/calendar/words'
import type { MicEnv } from '@/apps/companies/call-notes/mic/session'
import { pickEngine } from '@/apps/companies/call-notes/mic/voice-engine'
import type { VoiceToolMaker } from '@/apps/companies/call-notes/mic/voice-tool'
import { useDialogHold } from '@/apps/deals/use-hold'
import { Countdown } from '@/components/countdown'
import { MicSheet, MicSheetTitle } from '@/components/motion/mic-sheet'
import { Button } from '@/components/ui/button'
import { toastsAbove } from '@/lib/toasts-above'
import { useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import type { BarSession, CardTook } from '../voice/bar-session'
import type { AfterAnswer, Heard } from '../voice/hand-over'
import { failed, ok, unsure, type Reply } from '../voice/live/bridge'
import { ListeningPill } from '../voice/pill'
import { micIsOn, type PillActionId, type PillState } from '../voice/pill-state'
import { CANT_READ_YET } from '../voice/words'
import {
  boxesOf,
  hitNamed,
  isMeetingAction,
  keepsIt,
  minutesSaid,
  onPlatform,
  placeSaid,
  plain,
  platformSaid,
  startOf,
} from './booking-said'
import {
  CANCEL_NOTE,
  cancellingIn,
  CANT_CHANGE,
  cardCan,
  doneWords,
  GONE_ALREADY,
  hitDetail,
  HOLDING,
  LISTENING_SEND_IT,
  LISTENING_TO_CANCEL,
  listeningTouch,
  NOT_CANCELLED,
  NOT_READY,
  NOTHING,
  SAY_SEND_IT,
  SAY_TO_CANCEL,
  saySendItTouch,
  SEND_OR_KEEP,
  STILL_GOING,
  THE_MEETING,
  TITLES,
  WHICH,
  type MeetingAction,
  type MeetingHit,
} from './booking-words'
import { placeAmong, yesOrNo } from './choose'
import { cardWordsOf, sendOrCancel } from './draft'
import { listenForSendIt } from './listen'
import { ChoiceList, ListenStrip, PartProblem, TOUCH } from './parts'
import { CARD_TIMES, type CardTimes } from './times'
import { CANCEL, PICK_ONE, WHICH_COMPANY, whichWords } from './words'

/** The card's width, as the review card's. */
const WIDTH = 'w-[min(32rem,calc(100vw-2rem))]'

const CLOSE_WORDS = 'Close'

export interface MeetingCardProps {
  command: AssistantCommand
  /** How the command came: after a spoken one, the card listens for "send it". */
  source: 'mic' | 'typed'
  open: boolean
  onClose: () => void
  env?: MicEnv
  makeTool?: VoiceToolMaker | null
  times?: Partial<CardTimes>
  conversation?: BarSession | null
  pill?: PillState | null
}

/** Where the card is. */
type Kind = 'stopped' | 'none' | 'choose' | 'book' | 'cancel'

/** What a cancel can be asked from outside. Its 5 seconds run on the card, as they always did. */
interface CancelHandle {
  /** Undoes the hold, if one runs: true when it did. */
  escape: () => boolean
  /** The server is answering. */
  busy: () => boolean
  holding: () => boolean
  /** As its button pressed. The promise says how it ended. Null: it runs already. */
  confirm: () => Promise<BookingOutcome> | null
}

// --- Cancel ----------------------------------------------------------------------------------------

interface CancelPartProps {
  hit: MeetingHit
  holdMs: number
  onClose: () => void
  ref?: Ref<CancelHandle>
  /** "Keep it", which has the focus as the part shows. */
  keepRef: RefObject<HTMLButtonElement | null>
}

/**
 * The cancel, on the card: the meeting, what a cancel does, and the two buttons. One cancel, under
 * one key made as the part opens: a second press changes nothing.
 */
function CancelPart({ hit, holdMs, onClose, ref, keepRef }: CancelPartProps) {
  const cancel = useCancelBooking()
  const hold = useDialogHold(holdMs)
  const [changeKey] = useState(newBookingKey)
  const [problem, setProblem] = useState<string | null>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  const holdId = useId()
  const busy = cancel.isPending
  const waiting = useRef<{
    promise: Promise<BookingOutcome>
    tell: (outcome: BookingOutcome) => void
  } | null>(null)
  const tell = (outcome: BookingOutcome): void => {
    const told = waiting.current
    waiting.current = null
    told?.tell(outcome)
  }
  // Closing the card in the 5 seconds cancels nothing.
  useEffect(
    () => () => {
      const told = waiting.current
      waiting.current = null
      told?.tell({ kind: 'undone' })
    },
    [],
  )

  const send = (): void => {
    cancel.mutate(
      { id: hit.id, changeKey },
      {
        onSuccess: (now) => {
          if (now.needs_finish) toast(SENDING_TITLE, { description: unfinishedWords(now) })
          else toast.success(CANCELLED)
          tell({ kind: 'done', booking: now, moved: false })
          onClose()
        },
        onError: (error) => {
          const found = toApiProblem(error)
          const words = [found.title, found.detail].filter(Boolean).join('. ')
          setProblem(words)
          tell({ kind: 'trouble', words: words || NOT_CANCELLED })
        },
      },
    )
  }
  const start = (): void => {
    if (hold.holding || busy) return
    setProblem(null)
    hold.start(send)
  }
  const undo = (): void => {
    if (!hold.holding) return
    hold.undo()
    tell({ kind: 'undone' })
  }

  useImperativeHandle(ref, () => ({
    escape: () => {
      if (!hold.holding) return false
      undo()
      return true
    },
    busy: () => busy,
    holding: () => hold.holding,
    confirm: () => {
      if (waiting.current && (hold.holding || busy)) return waiting.current.promise
      if (hold.holding || busy) return null
      let resolve: (outcome: BookingOutcome) => void = () => undefined
      const promise = new Promise<BookingOutcome>((settled) => {
        resolve = settled
      })
      waiting.current = { promise, tell: resolve }
      start()
      return promise
    },
  }))

  // Undo takes the focus as the hold starts, and "Keep it" gets it back after.
  const wasHolding = useRef(false)
  useEffect(() => {
    if (hold.holding) undoButton.current?.focus()
    else if (wasHolding.current && !busy) keepRef.current?.focus()
    wasHolding.current = hold.holding
  }, [hold.holding, busy, keepRef])

  return (
    <>
      <div className="flex flex-col gap-4 px-5 pb-5">
        <section
          aria-label={THE_MEETING}
          data-slot="cancel-meeting"
          className="flex flex-col gap-0.5 rounded-lg border p-3"
        >
          <span className="font-semibold break-words text-foreground">{hit.title}</span>
          <span className="break-words text-muted-foreground tabular-nums">{hitDetail(hit)}</span>
        </section>
        <p className="text-ui text-pretty text-foreground">{CANCEL_NOTE}</p>
        {problem ? <PartProblem>{problem}</PartProblem> : null}
      </div>
      <div
        ref={toastsAbove}
        className={cn(
          'flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3 max-sm:items-stretch',
          hold.holding ? 'max-sm:flex-col' : 'max-sm:flex-col-reverse',
        )}
      >
        {hold.holding ? (
          <>
            <div id={holdId} className="min-w-0 flex-1 text-ui">
              <Countdown ms={holdMs} words={cancellingIn} slot="booking-hold" />
            </div>
            <HoldUndo ref={undoButton} onUndo={undo} />
          </>
        ) : (
          <>
            <Button
              ref={keepRef}
              type="button"
              variant="outline"
              className="touch:h-11"
              disabled={busy}
              aria-keyshortcuts="Escape"
              onClick={onClose}
            >
              {KEEP_IT}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="touch:h-11"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={start}
            >
              {busy ? CANCELLING : CANCEL_THE_MEETING}
            </Button>
          </>
        )}
        <p role="status" aria-live="polite" className="sr-only">
          {busy ? CANCELLING : ''}
        </p>
      </div>
    </>
  )
}

// --- The card --------------------------------------------------------------------------------------

export default function MeetingCard({
  command,
  source,
  open,
  onClose,
  env,
  makeTool,
  times,
  conversation = null,
  pill = null,
}: MeetingCardProps) {
  const t: CardTimes = { ...CARD_TIMES, ...times }
  const navigate = useNavigate()
  const touch = useMediaQuery(TOUCH)
  const options = useCallNoteOptions()
  const action: MeetingAction = isMeetingAction(command.action) ? command.action : 'book_meeting'
  const booking = command.booking ?? null
  const state = booking?.state ?? 'failed'
  const choices: readonly MeetingHit[] = booking?.choices ?? []
  // The booking a move or a cancel means: the one the words named, or the one picked here.
  const [picked, setPicked] = useState<MeetingHit | null>(booking?.found ?? null)
  const kind: Kind =
    !booking || state !== 'connected'
      ? 'stopped'
      : action === 'book_meeting'
        ? 'book'
        : picked
          ? action === 'move_meeting'
            ? 'book'
            : 'cancel'
          : choices.length > 0
            ? 'choose'
            : 'none'

  const start = useMemo(() => startOf(command, picked), [command, picked])
  // A company the words didn't settle: the command's own choices, the ones a meeting can link to.
  const companies = useMemo(
    () =>
      action === 'book_meeting' && !booking?.company_id
        ? (command.company?.choices ?? []).filter((choice) => hubspotIdOf(choice.key) !== null)
        : [],
    [action, booking?.company_id, command.company?.choices],
  )
  const [companyPicked, setCompanyPicked] = useState(false)

  const flow = useRef<BookingFlowHandle>(null)
  const cancelPart = useRef<CancelHandle>(null)
  const flowCard = useRef<HTMLDivElement>(null)
  const keepButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const listenId = useId()
  const stripId = useId()
  const armed = useRef(false)

  // Enter books nothing for the first half second (the review card's guard, PLAN-V22 choice 19).
  useEffect(() => {
    if (!open) return undefined
    const timer = window.setTimeout(() => {
      armed.current = true
    }, t.guard)
    return () => {
      window.clearTimeout(timer)
    }
  }, [open, t.guard])

  /** Where the focus belongs on the card as it stands. */
  const home = (): HTMLElement | null =>
    kind === 'book'
      ? flowCard.current
      : kind === 'cancel'
        ? keepButton.current
        : (root.current?.querySelector<HTMLElement>('[data-slot=card-choice]') ??
          closeButton.current)

  // A meeting picked: the list that had the focus is gone, so it goes to the next step.
  const pickedOnce = useRef(picked)
  useEffect(() => {
    if (pickedOnce.current === picked) return
    pickedOnce.current = picked
    if (kind === 'book') focusCard(flowCard.current)
    else keepButton.current?.focus()
  }, [picked, kind])

  const close = (): void => {
    // While the server answers a cancel, the card stays: closing would hide what happened.
    if (cancelPart.current?.busy()) return
    onClose()
  }

  // --- By voice ------------------------------------------------------------------------------------

  const [listenOver, setListenOver] = useState(false)

  const replyOf = (outcome: BookingOutcome): Reply => {
    if (outcome.kind === 'done') return ok(doneWords(action, outcome.booking))
    if (outcome.kind === 'undone') return ok(NOTHING[action])
    return failed(outcome.words)
  }

  /**
   * "Book it" was pressed, or "send it" said: the card closes, and its conversation goes on. It
   * says the 5 seconds, hears "cancel" in them, and says how the booking ended.
   */
  const onSent = (outcome: Promise<BookingOutcome>): void => {
    if (!conversation) return
    conversation.say(HOLDING)
    const letGo = conversation.hearAfter((words) => {
      const fixed = cardWordsOf(words)
      // "Send it" said twice: once is enough.
      if (fixed === 'send') return { line: HOLDING, reply: ok(STILL_GOING) }
      if (fixed !== 'later') return null
      return undoNewest()
        ? { line: NOTHING[action], reply: ok(NOTHING[action]) }
        : { line: GONE_ALREADY, reply: unsure(GONE_ALREADY) }
    })
    void outcome.then((ended) => {
      letGo()
      // In the place of its own line only: another turn may have said something since.
      if (conversation.getSnapshot().conversation?.line === HOLDING) {
        conversation.say(replyOf(ended).message)
      }
    })
  }

  /** "Send it": the hold starts, as the button pressed. Null: the card can't be sent yet. */
  const confirmByVoice = (): Promise<Reply> | null => {
    const started = (kind === 'book' ? flow.current : cancelPart.current)?.confirm() ?? null
    if (!started) return null
    // The card's own mic stops here, for good: after an Undo the rep is at the screen.
    setListenOver(true)
    return started.then(replyOf)
  }

  /** "Cancel": Undo in a cancel's 5 seconds, else the card closes and nothing is sent. */
  const stopByVoice = (): void => {
    if (cancelPart.current?.escape()) return
    close()
  }

  const pick = (hit: MeetingHit): void => {
    setPicked(hit)
  }

  /** A change the command step read, in one of the card's boxes. False: not made. */
  const applyChange = (change: AssistantChange): boolean => {
    const card = flow.current
    if (kind !== 'book' || !card) return false
    const box = plain(change.box)
    // Before the day and the time: "it's about the lease in March" is no new day.
    if (box === 'about') {
      return (
        action === 'book_meeting' &&
        card.change({ about: aboutWith(null, change.value, null).about })
      )
    }
    if (box === 'platform') {
      const platform = platformSaid(change.value)
      return platform !== null && card.change(onPlatform(platform))
    }
    const day = change.day ?? null
    const time = change.time ?? null
    if (day !== null || time !== null) return card.setWhen(day, time)
    if (box === 'length') {
      const minutes = minutesSaid(change.value)
      return minutes !== null && card.change({ minutes })
    }
    if (box === 'place') {
      const place = placeSaid(change.value)
      return place !== null && card.change(place)
    }
    return false
  }

  /** A turn of the conversation, read by the card first, with no AI. Null: the command step's. */
  const take = (words: string): CardTook | null => {
    const fixed = cardWordsOf(words)
    const nothing = ok(NOTHING[action])
    if (kind === 'stopped' || kind === 'none') {
      if (fixed === 'later') {
        onClose()
        return { line: null, reply: nothing }
      }
      // It can't be sent: the card says why again, and waits to be closed.
      return { line: command.read_back, reply: failed(command.read_back) }
    }
    if (kind === 'choose') {
      if (fixed === 'later') {
        onClose()
        return { line: null, reply: nothing }
      }
      const at = placeAmong(words, choices.length)
      const hit = (at === null ? null : choices[at]) ?? hitNamed(words, choices)
      if (!hit) return { line: PICK_ONE, reply: unsure(PICK_ONE) }
      pick(hit)
      return { line: null, reply: ok(hitDetail(hit)) }
    }
    if (kind === 'cancel') {
      const held = cancelPart.current?.holding() ?? false
      const keep = keepsIt(words) || yesOrNo(words) === 'no'
      // "Cancel" alone stops the 5 seconds; before them it could mean either, so the card asks.
      if (held && (keep || fixed === 'later')) {
        stopByVoice()
        return { line: null, reply: nothing }
      }
      if (fixed === 'send' || yesOrNo(words) === 'yes') {
        const reply = confirmByVoice()
        return reply ? { line: null, reply, meanwhile: ok(HOLDING) } : { line: null }
      }
      if (keep || (fixed === 'later' && sendOrCancel(words) !== 'cancel')) {
        onClose()
        return { line: null, reply: nothing }
      }
      return { line: SEND_OR_KEEP, reply: unsure(SEND_OR_KEEP) }
    }
    if (fixed === 'send') {
      const reply = confirmByVoice()
      return reply
        ? { line: HOLDING, reply, meanwhile: ok(STILL_GOING) }
        : { line: NOT_READY, reply: unsure(NOT_READY) }
    }
    if (fixed === 'later') {
      stopByVoice()
      return { line: null, reply: nothing }
    }
    return null
  }

  /** The command step's answer to a turn said to the card. */
  const answer = (heard: Heard): AfterAnswer => {
    if (heard.kind === 'dictation') {
      return { kind: 'show', line: CANT_READ_YET, unsure: null, again: false }
    }
    const said = heard.command
    if (kind === 'book') {
      if (said.action === 'send') {
        return confirmByVoice()
          ? { kind: 'close' }
          : { kind: 'show', line: NOT_READY, unsure: null, again: true }
      }
      if (said.action === 'cancel') {
        stopByVoice()
        return { kind: 'close' }
      }
      if (said.action === 'change' && said.change) {
        return applyChange(said.change)
          ? { kind: 'close' }
          : { kind: 'show', line: CANT_CHANGE, unsure: null, again: true }
      }
      return { kind: 'show', line: cardCan(action), unsure: said.unsure, again: true }
    }
    if (kind === 'cancel') {
      if (said.action === 'send') {
        void confirmByVoice()
        return { kind: 'close' }
      }
      return { kind: 'show', line: SEND_OR_KEEP, unsure: null, again: true }
    }
    return {
      kind: 'show',
      line: kind === 'choose' ? PICK_ONE : command.read_back,
      unsure: null,
      again: false,
    }
  }

  // The listening and the conversation run outside React: they call the newest of these.
  const takeRef = useRef(take)
  const answerRef = useRef(answer)
  const confirmRef = useRef(confirmByVoice)
  const stopRef = useRef(stopByVoice)
  const closeRef = useRef(onClose)
  useLayoutEffect(() => {
    takeRef.current = take
    answerRef.current = answer
    confirmRef.current = confirmByVoice
    stopRef.current = stopByVoice
    closeRef.current = onClose
  })

  // After a spoken command the card listens for "send it" or "cancel" while it is open (PLAN-V33
  // choice 13). One mic at a time: while the voice bar's mic is on (its pill shows), its ear reads
  // the turns instead (below), and once it stops, the card's own listening takes over.
  const tool = voiceToolOf(options.data)
  const pillShown = pill !== null && micIsOn(pill.snapshot)
  const cancels = kind === 'cancel'
  const canListen =
    source === 'mic' &&
    (kind === 'book' || kind === 'cancel') &&
    !options.isPending &&
    tool !== 'typing' &&
    pickEngine(tool, env) !== null
  const listening = canListen && open && !listenOver && !pillShown
  useEffect(() => {
    if (!listening) return undefined
    const stop = listenForSendIt({
      onSend: () => {
        void confirmRef.current()
      },
      onCancel: () => {
        stopRef.current()
      },
      onEnd: () => {
        setListenOver(true)
      },
      tool,
      ...(env ? { env } : {}),
      ...(makeTool === undefined ? {} : { makeTool }),
      quietMs: t.quiet,
      read: (text) => {
        if (!cancels) return sendOrCancel(text)
        // On a cancel, "cancel" alone could mean either: only "send it" and "keep it" act.
        if (sendOrCancel(text) === 'send') return 'send'
        return keepsIt(text) ? 'cancel' : null
      },
    })
    return () => {
      stop(true)
    }
  }, [listening, cancels, tool, env, makeTool, t.quiet])

  // In a long conversation, the card hears each turn first (PLAN-V24 T2-3).
  useEffect(() => {
    if (!conversation || !open) return undefined
    return conversation.attachCard({
      take: (words) => takeRef.current(words),
      card: () => ({ action, boxes: boxesOf(action) }),
      answer: (heard) => answerRef.current(heard),
    })
  }, [conversation, open, action])

  const backToCard = (): void => {
    if (kind === 'book') focusCard(flowCard.current)
    else home()?.focus()
  }

  // Enter in the first half second, or held down, does nothing anywhere on the card.
  const guardEnter = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Enter') return
    if (event.repeat || !armed.current) event.preventDefault()
  }

  const button = action === 'move_meeting' ? MOVE_IT : BOOK_IT
  const title = command.read_back.trim() || TITLES[action]
  // "Open Calendar" shows only when Calendar can open: on the demo site it may be hidden.
  const calendarPage = useShownLink()(CALENDAR_PATH)
  const canConnect = (state === 'not_connected' || state === 'reconnect') && calendarPage !== null

  return (
    <MicSheet
      open={open}
      opener={null}
      className={WIDTH}
      onOpenChange={(next) => {
        if (!next) close()
      }}
      onEscapeKeyDown={(event) => {
        // Esc in a cancel's 5 seconds undoes, as Undo does: the card stays, and nothing is sent.
        if (cancelPart.current?.escape() || cancelPart.current?.busy()) event.preventDefault()
      }}
      describedBy={listening ? stripId : undefined}
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        backToCard()
      }}
      aside={
        <ListeningPill
          shown={pillShown}
          state={pill}
          hint={cancels ? SAY_TO_CANCEL : touch ? saySendItTouch(button) : SAY_SEND_IT}
          hintId={listenId}
          onStop={() => {
            backToCard()
            pill?.stop()
          }}
          onAct={(id: PillActionId) => {
            backToCard()
            pill?.act(id)
          }}
        />
      }
    >
      <div
        ref={root}
        data-slot="review-card"
        data-action={action}
        data-state={state}
        className="flex min-h-0 flex-col"
        onKeyDownCapture={guardEnter}
      >
        <div className="flex flex-col gap-3 p-5">
          <MicSheetTitle className="text-body">{title}</MicSheetTitle>
          {command.unsure && kind !== 'choose' ? (
            <p data-slot="card-unsure" className="text-ui text-pretty text-muted-foreground">
              {command.unsure}
            </p>
          ) : null}
          {listening ? (
            <ListenStrip
              id={stripId}
              words={cancels ? LISTENING_TO_CANCEL : LISTENING_SEND_IT}
              touchWords={cancels ? LISTENING_TO_CANCEL : listeningTouch(button)}
            />
          ) : null}
        </div>

        {kind === 'choose' && action !== 'book_meeting' ? (
          <div className="px-5 pb-5">
            <ChoiceList
              // The server's line names the choices: "You have 2 meetings with Northwind."
              label={command.unsure?.trim() || WHICH[action]}
              box="company"
              options={choices.map((hit) => ({
                id: hit.id,
                title: hit.title,
                detail: hitDetail(hit),
              }))}
              onPick={(id) => {
                const hit = choices.find((one) => one.id === id)
                if (hit) pick(hit)
              }}
            />
          </div>
        ) : null}

        {kind === 'book' ? (
          <div className="flex flex-col gap-5 px-5 pb-5 [--card-foot-b:0px] [--card-pad-b:1.25rem] [--card-pad-x:1.25rem]">
            {companies.length > 0 && !companyPicked ? (
              <ChoiceList
                label={whichWords(command.company?.heard ?? '', WHICH_COMPANY)}
                box="company"
                options={companies.map((choice) => ({
                  id: choice.key,
                  title: choice.name,
                  detail: choice.detail ?? choice.city,
                }))}
                onPick={(id) => {
                  const choice = companies.find((one) => one.key === id)
                  if (!choice || !flow.current?.pick({ companyId: id, companyName: choice.name })) {
                    return
                  }
                  setCompanyPicked(true)
                }}
              />
            ) : null}
            <BookingFlow
              // Another booking to move is another card: its own key, fields and draft.
              key={picked?.id ?? 'new'}
              ref={flow}
              focusRef={flowCard}
              start={start}
              onSent={onSent}
              onClose={onClose}
              holdMs={t.hold}
            />
          </div>
        ) : null}

        {kind === 'cancel' && picked ? (
          <CancelPart
            key={picked.id}
            ref={cancelPart}
            keepRef={keepButton}
            hit={picked}
            holdMs={t.hold}
            onClose={onClose}
          />
        ) : null}

        {kind === 'stopped' || kind === 'none' || kind === 'choose' ? (
          <div
            ref={toastsAbove}
            className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3 max-sm:flex-col-reverse max-sm:items-stretch"
          >
            <Button
              ref={closeButton}
              type="button"
              variant="outline"
              className="touch:h-11"
              aria-keyshortcuts="Escape"
              onClick={onClose}
            >
              {kind === 'choose' ? CANCEL : CLOSE_WORDS}
            </Button>
            {kind === 'stopped' && canConnect ? (
              <Button
                type="button"
                className="touch:h-11"
                onClick={() => {
                  onClose()
                  void navigate(CALENDAR_PATH)
                }}
              >
                {OPEN_CALENDAR}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </MicSheet>
  )
}
