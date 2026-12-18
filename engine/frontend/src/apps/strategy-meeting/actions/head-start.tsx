/**
 * A head start's pop-up (PLAN-V38 T6-5, AI task 9; the prototype's Actions frame): what AI made
 * ahead for one action once the minutes were sent, opened from its row's line. A dialog in the
 * middle on a tablet and a laptop, and a sheet from the bottom on a phone, as the tab's other
 * pop-ups. The server sends it all with the list, so opening it asks AI, Outlook and HubSpot
 * nothing, and nothing in it is edited.
 *
 * - **At the top:** "Email drafted by AI" (the server's words), the action, then its company, its
 *   owner and its day.
 * - **Email drafted:** To, Subject and the email, with AI's mark. "Copy the email" (Navy) copies
 *   the subject and the email. Contour HQ never sends it.
 * - **Call prep ready:** Open with, Ask and Have ready, with AI's mark ("Check it before you use
 *   it."), and "Open the full call prep" for a person with the Companies and Call prep ticks (the
 *   server sends the link only then).
 * - **Free times:** the owner's free times in their Outlook, the first one picked, what the invite
 *   says, what sending it does (Calendar's booking: your Outlook sends it, HubSpot logs the meeting,
 *   and AI drafts its pre-read while pre-reads are on) and AI's mark. The pop-up is the preview,
 *   and "Send the invite" is the confirm: 5 seconds with Undo, which takes the focus (Undo, Esc or
 *   closing sends nothing), then Calendar books it and the action is ticked (`use-invite.ts`).
 *   While it books, the pop-up stays open. Anyone but the owner reads the times and why only the
 *   owner can send it.
 * - **What went wrong** stays in the pop-up, in the server's words and never a code, with one
 *   thing to do: Try again (it can't book twice), another time, Open Calendar, or Close.
 * - **The focus** starts on the next step (the picked time, Copy the email, or the call prep), and
 *   goes back to the row's line as it closes, or to the next row when the action is done.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { problemKind } from '@/api/connection'
import { useShownLink } from '@/auth/can'
import { HoldUndo } from '@/apps/calendar/booking/hold-undo'
import { CALENDAR_PATH } from '@/apps/calendar/words'
import { AiMadeMark } from '@/components/ai-working'
import { BottomSheet } from '@/components/bottom-sheet'
import { CopyButton } from '@/components/copy-button'
import { Countdown } from '@/components/countdown'
import { OptionCards } from '@/components/motion/option-cards'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { HOLD_MS } from '@/lib/hold'
import { changeDetail } from '@/lib/problems'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { dayWords } from '../kit/words'
import type { Invited } from './changes'
import { ACTION_ICONS } from './icons'
import type { Action } from './queries'
import { useInviteSend, type InviteSend, type InviteTrouble } from './use-invite'
import {
  ASK,
  CLOSE,
  COPY_THE_EMAIL,
  EMAIL_SUBJECT,
  EMAIL_TO,
  emailToCopy,
  HAVE_READY,
  headStartSub,
  inviteDoes,
  INVITE_MAY_HAVE_GONE,
  inviteIn,
  NOTHING_SENT,
  OPEN_CALENDAR,
  OPEN_CALL_PREP,
  OPEN_WITH,
  SEND_THE_INVITE,
  SENDING_THE_INVITE,
  TRY_AGAIN,
} from './words'

type HeadStart = NonNullable<Action['head_start']>
type Email = NonNullable<HeadStart['email']>
type Call = NonNullable<HeadStart['call']>
type Times = NonNullable<HeadStart['times']>

/** Sets the control the focus starts on, from inside a part. */
type SetFirst = (element: HTMLElement | null) => void

/** Whether what opened it can have the focus back: not gone, and not in a row that is leaving. */
function canTakeFocus(element: HTMLElement): boolean {
  return element.isConnected && element.closest('[inert]') === null
}

/** A press on a toast (its link) is not a press outside the pop-up. */
function onToast(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-sonner-toaster]') !== null
}

/** Where the focus starts: the picked free time, or the part's own next step. */
function startOf(box: HTMLElement | null, first: HTMLElement | null): HTMLElement | null {
  return box?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? first
}

/** A title as the first words of a sentence: "That time is taken." */
function asSentence(title: string): string {
  return /[.!?]$/.test(title) ? title : `${title}.`
}

/** "Email drafted by AI", with its kind's icon: what this is, and that AI made it. */
function KindLine({ head }: { head: HeadStart }) {
  const Icon = ACTION_ICONS[head.kind]
  return (
    <p
      data-slot="head-start-kind"
      className="flex items-center gap-1.5 text-caption text-muted-foreground"
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {head.kind_words}
    </p>
  )
}

/** AI's own line for the person, when it wrote one, then AI's mark. */
function Marks({ note, mark }: { note: string | null; mark: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {note ? <p className="text-caption text-pretty text-muted-foreground">{note}</p> : null}
      {mark}
    </div>
  )
}

/**
 * The buttons, at the foot: Close, then the one Navy button. It stays in view while a long email
 * scrolls under it, and covers the box's own padding below and beside it (`--pop-pad-*`), as the
 * booking card's does. On a phone the Navy button is on top, and each fills the width.
 */
function Footer({
  onClose,
  showClose = true,
  setFirst,
  above,
  children,
}: {
  onClose: () => void
  showClose?: boolean
  /** Close is where the focus starts: there is no other next step. */
  setFirst?: SetFirst
  /** A line over the buttons: the hold's countdown. */
  above?: ReactNode
  children?: ReactNode
}) {
  return (
    <div
      data-slot="head-start-actions"
      className="sticky -bottom-(--pop-pad-b) z-10 -mx-(--pop-pad-x) -mb-(--pop-pad-b) flex flex-col gap-3 border-t bg-popover px-(--pop-pad-x) pt-3 pb-(--pop-pad-b)"
    >
      {above}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        {showClose ? (
          <Button
            ref={setFirst}
            type="button"
            variant="outline"
            aria-keyshortcuts="Escape"
            onClick={onClose}
          >
            {CLOSE}
          </Button>
        ) : null}
        {children}
      </div>
    </div>
  )
}

function EmailPart({
  head,
  email,
  onClose,
  setFirst,
}: {
  head: HeadStart
  email: Email
  onClose: () => void
  setFirst: SetFirst
}) {
  return (
    <>
      <div
        data-slot="head-start-email"
        className="flex min-w-0 flex-col gap-3 rounded-lg bg-background p-4"
      >
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 text-ui">
          {email.to ? (
            <>
              <dt className="text-caption text-muted-foreground">{EMAIL_TO}</dt>
              <dd className="break-words">{email.to}</dd>
            </>
          ) : null}
          <dt className="text-caption text-muted-foreground">{EMAIL_SUBJECT}</dt>
          <dd className="font-semibold break-words">{email.subject}</dd>
        </dl>
        <p className="border-t pt-3 text-body break-words whitespace-pre-line">{email.body}</p>
      </div>
      <Marks note={head.note} mark={<AiMadeMark />} />
      <Footer onClose={onClose}>
        <CopyButton
          ref={setFirst}
          primary
          text={emailToCopy(email.subject, email.body)}
          label={COPY_THE_EMAIL}
        />
      </Footer>
    </>
  )
}

function CallPart({
  head,
  call,
  onClose,
  setFirst,
}: {
  head: HeadStart
  call: Call
  onClose: () => void
  setFirst: SetFirst
}) {
  const lines: [string, string][] = [
    [OPEN_WITH, call.open_with],
    [ASK, call.ask],
    [HAVE_READY, call.have_ready],
  ]
  return (
    <>
      <dl data-slot="head-start-call" className="flex min-w-0 flex-col gap-3">
        {lines.map(([name, words]) => (
          <div key={name} className="flex flex-col gap-0.5">
            <dt className="text-caption text-muted-foreground">{name}</dt>
            <dd className="text-body text-pretty break-words">{words}</dd>
          </div>
        ))}
      </dl>
      <Marks note={head.note} mark={<AiMadeMark use />} />
      <Footer onClose={onClose} setFirst={call.prep_link ? undefined : setFirst}>
        {call.prep_link ? (
          <Button asChild>
            <Link ref={setFirst} to={call.prep_link}>
              {OPEN_CALL_PREP}
            </Link>
          </Button>
        ) : null}
      </Footer>
    </>
  )
}

/** What went wrong with a send, in the server's words (PLAN-V15's way), never its code. */
function TroubleBox({ trouble }: { trouble: InviteTrouble }) {
  const { problem } = trouble
  // The server books one meeting an action, so a send cut off is safe to send again.
  const detail = problemKind(problem) === 'timeout' ? INVITE_MAY_HAVE_GONE : changeDetail(problem)
  return (
    <div
      role="alert"
      data-slot="invite-trouble"
      data-next={trouble.next}
      className="flex items-start gap-2 rounded-lg border border-destructive bg-destructive-soft p-3 text-ui text-destructive-ink"
    >
      <ACTION_ICONS.refused aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <p className="min-w-0 break-words">
        <span className="font-semibold">{asSentence(problem.title)}</span>
        {detail ? ` ${detail}` : null}
      </p>
    </div>
  )
}

/** Where the hold is: picking, the 5 seconds, the send, or what went wrong. */
type Phase = 'pick' | 'hold' | 'sending' | 'trouble'

function TimesPart({
  head,
  times,
  send,
  onClose,
  setFirst,
}: {
  head: HeadStart
  times: Times
  send: InviteSend
  onClose: () => void
  setFirst: SetFirst
}) {
  const legendId = useId()
  // "Open Calendar" shows only when Calendar can open: on the demo site it may be hidden.
  const calendarPage = useShownLink()(CALENDAR_PATH)
  const [picked, setPicked] = useState<string | null>(null)
  // The first time is picked to start with, and again if the picked one is gone (read again).
  const pick = times.slots.some((slot) => slot.starts_at === picked)
    ? picked
    : (times.slots[0]?.starts_at ?? null)
  const { trouble } = send
  const phase: Phase = send.holding
    ? 'hold'
    : send.sending
      ? 'sending'
      : trouble
        ? 'trouble'
        : 'pick'
  const locked =
    send.holding || send.sending || trouble?.next === 'stop' || trouble?.next === 'connect'

  // The focus follows the step (WCAG 2.4.3): Undo while the hold runs, the button while it sends,
  // the button again after Undo, and after a failure the one thing to do: the times when another
  // may go, else the button, else Close.
  const timesRef = useRef<HTMLDivElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const mainRef = useRef<HTMLElement | null>(null)
  const closeRef = useRef<HTMLElement | null>(null)
  const setMain = (element: HTMLElement | null): void => {
    mainRef.current = element
  }
  const lastPhase = useRef<Phase>(phase)
  const next = trouble?.next ?? null
  useEffect(() => {
    const before = lastPhase.current
    lastPhase.current = phase
    if (phase === before) return
    if (phase === 'hold') {
      undoRef.current?.focus()
    } else if (phase === 'trouble') {
      // A quick refusal can come straight after the hold, with no render while it sends.
      const time = next === 'pick' ? startOf(timesRef.current, null) : null
      const target = time ?? mainRef.current ?? closeRef.current
      target?.focus()
    } else if (phase === 'sending' || before === 'hold') {
      mainRef.current?.focus()
    }
  }, [phase, next])

  let main: ReactNode = null
  if (send.holding) {
    main = <HoldUndo ref={undoRef} onUndo={send.undo} />
  } else if (send.sending) {
    main = (
      // Not `disabled`: it keeps the focus while Calendar books, and a press does nothing.
      <Button ref={setMain} type="button" aria-disabled="true" aria-busy="true" data-send="invite">
        {SENDING_THE_INVITE}
      </Button>
    )
  } else if (trouble?.next === 'retry') {
    main = (
      <Button ref={setMain} type="button" data-send="invite" onClick={send.retry}>
        {TRY_AGAIN}
      </Button>
    )
  } else if (trouble?.next === 'connect') {
    main = calendarPage ? (
      <Button asChild>
        <Link ref={setMain} to={calendarPage}>
          {OPEN_CALENDAR}
        </Link>
      </Button>
    ) : null
  } else if (times.can_send && pick !== null && trouble?.next !== 'stop') {
    main = (
      <Button
        ref={setMain}
        type="button"
        data-send="invite"
        onClick={() => {
          send.start(pick)
        }}
      >
        {SEND_THE_INVITE}
      </Button>
    )
  }

  return (
    <>
      <div ref={timesRef} data-slot="head-start-times" className="flex min-w-0 flex-col gap-2">
        <p id={legendId} className="text-caption text-muted-foreground">
          {times.legend}
        </p>
        {times.can_send ? (
          <OptionCards
            aria-labelledby={legendId}
            options={times.slots.map((slot) => ({
              value: slot.starts_at,
              title: slot.label,
              disabled: locked,
            }))}
            value={pick}
            onChange={(value) => {
              setPicked(value)
              send.clear()
            }}
          />
        ) : (
          <ul aria-labelledby={legendId} className="flex flex-col gap-1 text-ui tabular-nums">
            {times.slots.map((slot) => (
              <li key={slot.starts_at}>{slot.label}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-2 text-caption text-pretty text-muted-foreground">
        <p>{times.invite_words}</p>
        {/* What the button really does, for the person who may press it. */}
        {times.can_send ? <p data-slot="invite-does">{inviteDoes(times.then_words)}</p> : null}
      </div>
      {times.why_not ? (
        <p data-slot="why-not" className="text-ui text-pretty text-foreground">
          {times.why_not}
        </p>
      ) : null}
      <Marks note={head.note} mark={<AiMadeMark />} />
      {trouble ? <TroubleBox trouble={trouble} /> : null}
      <p role="status" aria-live="polite" className="sr-only">
        {send.holding
          ? inviteIn(Math.ceil(HOLD_MS / 1000))
          : send.sending
            ? SENDING_THE_INVITE
            : send.undone
              ? NOTHING_SENT
              : ''}
      </p>
      <Footer
        onClose={onClose}
        showClose={!send.holding && !send.sending}
        setFirst={(element) => {
          closeRef.current = element
          if (!times.can_send) setFirst(element)
        }}
        above={
          send.holding ? (
            <div className="text-ui text-foreground">
              <Countdown ms={HOLD_MS} words={inviteIn} slot="invite-hold" />
            </div>
          ) : null
        }
      >
        {main}
      </Footer>
    </>
  )
}

export interface HeadStartPopUpProps {
  /** The action whose head start shows: the list's copy, or the last one while it closes. */
  action: Action
  /** The list's day, for the due day's words. */
  today: string
  open: boolean
  onClose: () => void
  /** Send the invite's answer: the page takes the row out, or puts the booked one in its place. */
  onInvited: (action: Action, answer: Invited) => void
  /** Where the focus goes as it closes, when the row's line can't have it (the row left). */
  returnFocus: () => HTMLElement | null
}

export function HeadStartPopUp({
  action,
  today,
  open,
  onClose,
  onInvited,
  returnFocus,
}: HeadStartPopUpProps) {
  const onPhone = useMediaQuery(PHONE)
  const send = useInviteSend(action.id, open, (answer) => {
    onInvited(action, answer)
  })
  // What had the focus as it opened (the row's line), read before Radix moves it.
  const opener = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement
    }
  }, [open])
  const box = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLElement | null>(null)
  // Read as the sheet opens, once its parts are drawn.
  const start = useMemo(
    () => ({
      get current() {
        return startOf(box.current, first.current)
      },
    }),
    [],
  )
  const head = action.head_start
  if (!head) return null

  const setFirst: SetFirst = (element) => {
    first.current = element
  }
  const close = (next: boolean): void => {
    if (next) return
    // Nothing closes it while Calendar books. Closing it in the 5 seconds sends nothing.
    if (send.sending) return
    send.stop()
    onClose()
  }
  const closeNow = (): void => {
    close(false)
  }
  const title = action.what
  const sub = headStartSub(
    action.company,
    action.owner?.name ?? null,
    dayWords(action.due_on, today),
  )
  let part: ReactNode = null
  if (head.email) {
    part = <EmailPart head={head} email={head.email} onClose={closeNow} setFirst={setFirst} />
  } else if (head.call) {
    part = <CallPart head={head} call={head.call} onClose={closeNow} setFirst={setFirst} />
  } else if (head.times) {
    part = (
      <TimesPart
        key={action.id}
        head={head}
        times={head.times}
        send={send}
        onClose={closeNow}
        setFirst={setFirst}
      />
    )
  }

  if (onPhone) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={close}
        title={title}
        description={sub}
        initialFocus={start}
        returnFocus={returnFocus}
      >
        <div
          ref={box}
          data-slot="head-start"
          data-kind={head.kind}
          className="flex flex-col gap-4 pt-1 [--pop-pad-b:0.5rem] [--pop-pad-x:1rem]"
        >
          <KindLine head={head} />
          {part}
        </div>
      </BottomSheet>
    )
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        ref={box}
        data-slot="head-start"
        data-kind={head.kind}
        showCloseButton={!send.sending}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto [--pop-pad-b:1.5rem] [--pop-pad-x:1.5rem] sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          const target = start.current
          if (target) {
            event.preventDefault()
            target.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          const back = opener.current
          opener.current = null
          const target = back && canTakeFocus(back) ? back : returnFocus()
          if (target) {
            event.preventDefault()
            target.focus()
          }
        }}
        onEscapeKeyDown={(event) => {
          // Esc in the 5 seconds is Undo, and the pop-up stays. While it books, it does nothing.
          if (send.holding) {
            event.preventDefault()
            send.undo()
          } else if (send.sending) {
            event.preventDefault()
          }
        }}
        onInteractOutside={(event) => {
          if (send.sending || onToast(event.target)) event.preventDefault()
        }}
      >
        <DialogHeader className="pr-8">
          <KindLine head={head} />
          <DialogTitle className="text-balance break-words">{title}</DialogTitle>
          <DialogDescription>{sub}</DialogDescription>
        </DialogHeader>
        {part}
      </DialogContent>
    </Dialog>
  )
}
