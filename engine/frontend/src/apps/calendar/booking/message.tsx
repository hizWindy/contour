/**
 * The message at the foot of the page for a booking on its way (PLAN-V41 T1-2, choice 2): one for
 * each booking, updated in place from the press to its end.
 *
 *     Booking Sample Logistics, Tue 5 Jan, 10:00 am    5   [Undo]
 *
 * - **The 5 seconds are a number beside Undo,** and a bar that empties once. A screen reader hears
 *   the time once, not every second. With reduced motion there is no bar.
 * - **Undo takes no press for its first 0.4 seconds** (`hold-undo.tsx`), so the second press of a
 *   double press never undoes.
 * - **It stays until the booking has ended,** or its button is used. Good news goes by itself. One
 *   that Outlook gave no Teams link (T2-8) waits for "Open in Outlook" (`no-link.tsx`).
 * - **One that nobody knows about has a way out** (T1-6): Check Calendar, beside Try again.
 * - **A button that goes while it has the focus** gives it to the message, so a keyboard isn't sent
 *   back to the top of the page.
 *
 * Plain functions and no hooks for the store: it lives above the pages, so it can't draw. Nothing
 * here decides anything: what each place says is `message-words.ts`, and what a button does comes
 * from the store.
 */
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { keepTimes, labelOf, messageOf, type Message } from './message-words'
import { MessageWords, OneAct, TwoActs, UndoAct } from './message-parts'
import { WhileNoLink } from './no-link'
import type { OnItsWay } from './way'
import { bookingIn, CANCELLED_TITLE, CANCELLED_WORDS, movingIn } from './words'

/** What the message's buttons do. */
export interface MessageActs {
  undo: () => void
  again: () => void
  /** Look for it in Calendar, and let go of it. */
  look: () => void
  finish: () => void
  open: () => void
  /** Open Calendar, and Show it: the day of the meeting. */
  calendar: () => void
  /** It was swiped away. */
  gone: () => void
}

type AllActs = MessageActs & { outlook: () => void; show: () => void }

function actionOf({ act, also, href }: Message, acts: AllActs, holdMs: number | null): ReactNode {
  if (act === null || also !== undefined) return undefined
  // Keyed: a new button is a new one, and it isn't pressed by the press that used the last.
  if (act === 'undo') return <UndoAct key="undo" holdMs={holdMs} onUndo={acts.undo} />
  return (
    <OneAct
      key={act}
      label={labelOf(act)}
      href={href}
      onPress={() => {
        acts[act]()
      }}
    />
  )
}

/** The two buttons of a message that has two. */
function actsUnder({ act, also }: Message, acts: AllActs): ReactNode {
  if (act === null || also === undefined) return null
  return (
    <TwoActs
      acts={[act, also].map((one) => ({
        label: labelOf(one),
        onPress: () => {
          acts[one]()
        },
      }))}
    />
  )
}

/**
 * Shows the booking as it is now, in its own message. `holdMs`: how long its hold is, while it
 * runs. Every part is given each time: the toaster keeps what a later call leaves out.
 */
export function sayWay(
  id: string,
  way: OnItsWay,
  {
    acts,
    holdMs,
    onCalendar,
    isShown,
  }: {
    acts: MessageActs
    holdMs: number
    onCalendar: boolean
    /** Its day is one of the days that Calendar shows. */
    isShown: boolean
  },
): void {
  const message = messageOf(way, onCalendar, isShown)
  const counts = way.phase === 'holding' ? holdMs : null
  // A booked one that waits has no Teams link yet.
  const noLink = way.phase === 'booked' && message.stays ? way.booking : null
  const away = (): void => {
    unsayWay(id)
  }
  const lines = message.lines.map((line) => ({
    words: keepTimes(line),
    isClash: line === way.clash,
  }))
  // "Open in Outlook" opens in a new tab: here, its message has done its work.
  const all = { ...acts, outlook: away, show: acts.calendar }
  const show =
    message.tone === 'success'
      ? toast.success
      : message.tone === 'warning'
        ? toast.warning
        : toast.message
  show(keepTimes(message.title), {
    id,
    description:
      counts !== null || lines.length > 0 ? (
        <>
          <MessageWords
            phase={way.phase}
            lines={lines}
            holdMs={counts}
            heard={
              counts === null ? null : (way.moving ? movingIn : bookingIn)(Math.ceil(counts / 1000))
            }
          />
          {actsUnder(message, all)}
          {noLink === null ? null : <WhileNoLink booking={noLink} onOver={away} />}
        </>
      ) : undefined,
    action: actionOf(message, all, counts),
    // The hold keeps its own time: a toast's own timer stops while it is pointed at.
    duration: message.stays ? Infinity : message.lastsMs,
    dismissible: message.letsGo,
    onDismiss: acts.gone,
  })
}

/** Takes the message away: its card is back, or the person has gone. */
export function unsayWay(id: string): void {
  toast.dismiss(id)
}

/** Its key was used for a meeting that was cancelled since: nothing was booked. */
export function sayCancelled(): void {
  toast.warning(CANCELLED_TITLE, { description: CANCELLED_WORDS })
}
