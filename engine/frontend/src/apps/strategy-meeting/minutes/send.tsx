/**
 * The send's buttons (PLAN-V38 choice 27), on the state in `use-send.ts`.
 *
 * - **Nothing leaves for 5 seconds** (`lib/hold.ts`, through `useDialogHold`): Undo takes the
 *   button's place and its focus, takes no press for its first 400 ms and never a held key's
 *   repeat (`HoldUndo`), so a double press sends once. Esc undoes too. Closing the page in those
 *   5 seconds sends nothing.
 * - **One send at a time:** the main button, "Send the summary" and a part's Try again share one
 *   hold, and the others wait while it runs.
 * - **After:** the server's words ("Sent: 6 tasks, ... to the team.") say what went, and each part
 *   says sent or failed. A failed part stays ticked, and its Try again sends it alone.
 */
import { CircleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, type Ref } from 'react'
import { HoldUndo } from '@/apps/calendar/booking/hold-undo'
import { Countdown } from '@/components/countdown'
import { TickIn } from '@/components/motion/tick-in'
import { Button } from '@/components/ui/button'
import { HOLD_MS } from '@/lib/hold'
import { cn } from '@/lib/utils'
import { ICONS } from '../kit/icons'
import type { MinutesSend, SendKind } from './use-send'
import { SENDING, SENDING_NOW, sendingIn, sendingSoon, UNDONE } from './words'

/**
 * The focus during a hold: Undo takes it as the hold starts, and the button that started it gets
 * it back after an Undo (WCAG 2.4.3).
 */
function useHoldFocus(holding: boolean, sending: boolean) {
  const undoRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const was = useRef(false)
  useEffect(() => {
    if (holding) undoRef.current?.focus()
    else if (was.current && !sending) triggerRef.current?.focus()
    was.current = holding
  }, [holding, sending])
  return { undoRef, triggerRef }
}

/** Where a hold shows: the page's header, the phone's bar at the bottom, or inside a card. */
type HoldPlace = 'header' | 'bar' | 'card'

const HOLD_PLACES: Record<
  HoldPlace,
  { box: string; words: string; say: (seconds: number) => string }
> = {
  // One short line beside Undo, no wider or taller than the button it replaced: the header stays
  // on its lines, and nothing under it moves.
  header: {
    box: 'flex max-w-full items-center gap-3',
    words: 'whitespace-nowrap [&_[data-slot=minutes-countdown]]:gap-1',
    say: sendingSoon,
  },
  // The bar's whole width, with Undo under the words.
  bar: { box: 'flex w-full flex-col gap-2 [&>button]:w-full', words: '', say: sendingIn },
  // Beside Undo where there is room, and Undo under the words where there isn't.
  card: {
    box: 'flex max-w-full flex-wrap items-center gap-x-3 gap-y-2',
    words: 'min-w-0 flex-[1_1_12rem]',
    say: sendingIn,
  },
}

/** The hold's countdown and its Undo, in the place of the button that started it. */
function Holding({
  ctl,
  undoRef,
  place,
}: {
  ctl: MinutesSend
  undoRef: Ref<HTMLButtonElement>
  place: HoldPlace
}) {
  const { box, words, say } = HOLD_PLACES[place]
  return (
    <div data-slot="minutes-hold" data-place={place} className={box}>
      <span className={cn('text-caption text-foreground', words)}>
        <Countdown ms={HOLD_MS} words={say} slot="minutes-countdown" />
      </span>
      <HoldUndo ref={undoRef} onUndo={ctl.undo} />
    </div>
  )
}

/** The page's one main button: its words follow the ticks (choice 27). */
export function MainSend({
  ctl,
  keys,
  words,
  wide = false,
}: {
  ctl: MinutesSend
  keys: readonly string[]
  words: string
  /** The width of the phone's bar. */
  wide?: boolean
}) {
  const holding = ctl.holding === 'all'
  const sending = ctl.sending === 'all'
  const { undoRef, triggerRef } = useHoldFocus(holding, sending)
  if (holding) return <Holding ctl={ctl} undoRef={undoRef} place={wide ? 'bar' : 'header'} />
  return (
    <Button
      ref={triggerRef}
      type="button"
      data-send="all"
      disabled={keys.length === 0 || ctl.busy}
      aria-busy={sending || undefined}
      className={cn(wide && 'w-full')}
      onClick={() => {
        ctl.start('all', keys)
      }}
    >
      <ICONS.sendAll aria-hidden="true" />
      {sending ? SENDING : words}
    </Button>
  )
}

/** "Send the summary": only the ticked emails go. */
export function SummarySend({
  ctl,
  keys,
  label,
}: {
  ctl: MinutesSend
  keys: readonly string[]
  label: string
}) {
  const holding = ctl.holding === 'summary'
  const sending = ctl.sending === 'summary'
  const { undoRef, triggerRef } = useHoldFocus(holding, sending)
  if (holding) return <Holding ctl={ctl} undoRef={undoRef} place="card" />
  return (
    <Button
      ref={triggerRef}
      type="button"
      variant="outline"
      data-send="summary"
      disabled={keys.length === 0 || ctl.busy}
      aria-busy={sending || undefined}
      onClick={() => {
        ctl.start('summary', keys)
      }}
    >
      <ICONS.sendSummary aria-hidden="true" />
      {sending ? SENDING : label}
    </Button>
  )
}

/** One failed part's Try again: it goes alone. */
export function RetrySend({
  ctl,
  partKey,
  label,
  name,
}: {
  ctl: MinutesSend
  partKey: string
  label: string
  /** For a screen reader: "Try again: Send the test fit". */
  name: string
}) {
  const kind: SendKind = `retry:${partKey}`
  const holding = ctl.holding === kind
  const sending = ctl.sending === kind
  const { undoRef, triggerRef } = useHoldFocus(holding, sending)
  if (holding) return <Holding ctl={ctl} undoRef={undoRef} place="card" />
  return (
    <Button
      ref={triggerRef}
      type="button"
      variant="outline"
      size="sm"
      data-send={kind}
      disabled={ctl.busy}
      aria-busy={sending || undefined}
      aria-label={`${label}: ${name}`}
      onClick={() => {
        ctl.start(kind, [partKey])
      }}
    >
      {sending ? SENDING : label}
    </Button>
  )
}

/**
 * What the last send did, said once: the server's words, with the tick when all went, or the
 * mark when a part didn't. While it sends, and after an Undo, only a screen reader hears it. The
 * part is there from the start, so each change is heard.
 */
export function SendOutcome({ ctl, ref }: { ctl: MinutesSend; ref?: Ref<HTMLDivElement> }) {
  const failure = ctl.failure
  const shown = useMemo(() => {
    if (ctl.sending) return { kind: 'quiet' as const, words: SENDING_NOW }
    if (failure) {
      return {
        kind: 'failed' as const,
        words: [failure.title, failure.detail].filter(Boolean).join('. '),
      }
    }
    if (ctl.done) {
      return {
        kind: ctl.done.failed > 0 ? ('some' as const) : ('all' as const),
        words: ctl.done.words,
      }
    }
    if (ctl.undone) return { kind: 'quiet' as const, words: UNDONE }
    return null
  }, [ctl.sending, ctl.done, ctl.undone, failure])
  const visible = shown !== null && shown.kind !== 'quiet'
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="status"
      data-slot="minutes-sent"
      className={cn(
        visible
          ? 'flex items-start gap-2 rounded-lg border bg-card px-4 py-3 text-ui font-semibold text-foreground outline-none'
          : 'sr-only',
      )}
    >
      {visible && shown.kind === 'all' ? (
        <TickIn className="size-5 shrink-0 text-pass-ink" />
      ) : null}
      {visible && shown.kind !== 'all' ? (
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive-ink" />
      ) : null}
      {shown ? <span className="min-w-0 text-pretty">{shown.words}</span> : null}
    </div>
  )
}
