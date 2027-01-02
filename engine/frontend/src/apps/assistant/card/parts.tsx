/**
 * The review card's small parts (PLAN-V22 T3-3, choices 19 and 20): a choice to make ("Which
 * James?"), a box with its own mic, a line of the card, the hint bar with real key caps, and the
 * strips at the card's foot (V's change, and the card's own listening for "send it"). The voice
 * bar's conversation shows beside the card, as its pill (`voice/pill.tsx`, PLAN-V24 T5-1).
 *
 * - **A choice** is a group of buttons: the arrow keys move between them, and Enter (or a click)
 *   picks. Not a list box: the card keeps its own keys.
 * - **A box's mic** writes straight into it (the call note box's `NoteMic`), on a laptop only, and
 *   only where the voice works.
 * - Every part a send can be blocked on carries `data-box`, so Enter can jump there.
 */
import { CircleAlert } from 'lucide-react'
import { forwardRef, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { VoiceToolKind } from '@/api/types'
import { LiveWords } from '@/apps/companies/call-notes/mic/live-words'
import { GETTING_VOICE_READY, gettingVoiceReadyOn } from '@/apps/companies/call-notes/mic/words'
import { NoteMic } from '@/apps/companies/call-notes/note-mic'
import { FrequencyBars } from '@/components/motion/frequency-bars'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Textarea } from '@/components/ui/textarea'
import { isMac } from '@/lib/platform'
import { useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import type { BarSnapshot } from '../voice/bar-session'
import { useVKeyOn } from '../voice/v-switch'
import { SAY_IT_AGAIN } from '../voice/words'
import type { Box } from './draft'
import {
  CANCEL,
  FIND,
  KEYS_NAME,
  LEAVE_BOX,
  LISTENING,
  LISTENING_SEND_IT,
  listeningTouch,
  SEND,
  SPEAK,
  TYPE_CHANGE,
  WORKING,
} from './words'

// --- A line of the card ---------------------------------------------------------------------------

/** One part of the card: a quiet label, then what it says. */
export function CardLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-muted-foreground">{label}</span>
      <div className="text-ui text-foreground">{children}</div>
    </div>
  )
}

/** A problem with a part, under it: an icon and words. */
export function PartProblem({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-caption text-destructive-ink">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

// --- A choice ("Which James?") -----------------------------------------------------------------------

export interface ChoiceOption {
  id: string
  title: string
  /** A job title, a city: what tells two alike apart. */
  detail?: string | null
}

export interface ChoiceListProps {
  /** The question, like "Which James?". It names the group. */
  label: string
  options: readonly ChoiceOption[]
  onPick: (id: string) => void
  box: Box
}

/** The options as buttons. Up and Down (or Left and Right) move; Enter or a click picks. */
export function ChoiceList({ label, options, onPick, box }: ChoiceListProps) {
  const labelId = useId()
  const group = useRef<HTMLDivElement>(null)
  const move = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? -1
          : 0
    if (step === 0) return
    const buttons = [...(group.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const at = buttons.findIndex((button) => button === document.activeElement)
    if (buttons.length === 0) return
    event.preventDefault()
    const next = at === -1 ? 0 : (at + step + buttons.length) % buttons.length
    buttons[next]?.focus()
  }
  return (
    <div className="flex flex-col gap-2">
      <p id={labelId} className="text-ui font-semibold text-foreground">
        {label}
      </p>
      <div
        ref={group}
        role="group"
        aria-labelledby={labelId}
        data-box={box}
        className="flex flex-col gap-1"
        onKeyDown={move}
      >
        {options.map((option) => (
          <Button
            key={option.id}
            type="button"
            variant="outline"
            data-slot="card-choice"
            className="h-auto min-h-11 flex-col items-start justify-center gap-0 py-2 text-left whitespace-normal"
            onClick={() => {
              onPick(option.id)
            }}
          >
            <span className="font-semibold">{option.title}</span>
            {option.detail ? (
              <span className="text-caption font-normal text-muted-foreground">
                {option.detail}
              </span>
            ) : null}
          </Button>
        ))}
      </div>
    </div>
  )
}

// --- A box ---------------------------------------------------------------------------------------

export interface BoxFieldProps {
  label: string
  box: Box | 'more'
  value: string
  onChange: (value: string) => void
  /** Several lines (a textarea), or one. */
  lines?: boolean
  max: number
  placeholder?: string
  /** The voice tool, for the box's own mic. Null: no mic here (a phone, or no voice). */
  mic: VoiceToolKind | null
  /** Names on the card, for the mic's name fix. */
  names?: readonly string[]
  /** Under the box: what it reads as, or why it can't be read. */
  hint?: ReactNode
  invalid?: boolean
}

/** A box on the card, with its label and, on a laptop, its own mic in the corner. */
export const BoxField = forwardRef<HTMLTextAreaElement | HTMLInputElement, BoxFieldProps>(
  function BoxField(
    {
      label,
      box,
      value,
      onChange,
      lines = false,
      max,
      placeholder,
      mic,
      names = [],
      hint,
      invalid,
    },
    ref,
  ) {
    const id = useId()
    const hintId = useId()
    const own = useRef<HTMLTextAreaElement | null>(null)
    const setRef = (element: HTMLTextAreaElement | HTMLInputElement | null): void => {
      own.current = element as HTMLTextAreaElement | null
      if (typeof ref === 'function') ref(element)
      else if (ref) ref.current = element
    }
    const field = {
      id,
      value,
      maxLength: max,
      placeholder,
      'data-box': box,
      'aria-invalid': invalid ? true : undefined,
      'aria-describedby': hint ? hintId : undefined,
      autoComplete: 'off',
    } as const
    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-caption text-muted-foreground">
          {label}
        </label>
        <div className="relative">
          {lines ? (
            <Textarea
              {...field}
              ref={setRef}
              className={cn('min-h-24 touch:text-body', mic && 'pb-12')}
              onChange={(event) => {
                onChange(event.target.value)
              }}
            />
          ) : (
            <Input
              {...field}
              ref={setRef}
              className={cn('touch:text-body', mic && 'pr-11')}
              onChange={(event) => {
                onChange(event.target.value)
              }}
            />
          )}
          {mic ? (
            <NoteMic
              // Nested corners: inside the box's 10px corner, 2 to 4px in, a smaller one.
              className={cn('absolute right-1 size-8 rounded-sm', lines ? 'bottom-1' : 'top-0.5')}
              tool={mic}
              box={own}
              names={names}
              onText={(text) => {
                const now = value.trimEnd()
                onChange((now ? `${now} ${text}` : text).slice(0, max))
              }}
            />
          ) : null}
        </div>
        {hint ? (
          <div id={hintId} className="text-caption text-muted-foreground">
            {hint}
          </div>
        ) : null}
      </div>
    )
  },
)

// --- The hint bar (choice 20) ------------------------------------------------------------------------

function Hint({ keys, words }: { keys: string; words: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <Kbd>{keys}</Kbd>
      <span>{words}</span>
    </span>
  )
}

/**
 * Real key caps: on the card, or inside a box. Not on a touch screen. `send` is what Enter does, by
 * its button's words: Send, or "Add task" on a task (PLAN-V41 T2-11). `escape` is what Esc does
 * on the card: Cancel, or Later on a call (PLAN-V23 T4-2). V shows only while "Use V to speak" is
 * on (T4-1), and not while the voice bar's pill beside the card shows V's key on its own button
 * (`v` null, PLAN-V24 T5-1). In the company's search box (`find`), Enter finds, and nothing can be
 * sent before a company is picked, so Send isn't offered there (the PLAN-V24 browser check).
 */
export function HintBar({
  inBox,
  find = false,
  send = SEND,
  escape = CANCEL,
  v = SPEAK,
}: {
  inBox: boolean
  find?: boolean
  send?: string
  escape?: string
  v?: string | null
}) {
  const ctrl = isMac() ? '⌘' : 'Ctrl'
  const vOn = useVKeyOn()
  return (
    <div
      data-slot="card-hints"
      role="group"
      aria-label={KEYS_NAME}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground touch:hidden"
    >
      {inBox && find ? (
        <>
          <Hint keys="Enter" words={FIND} />
          <Hint keys="Esc" words={LEAVE_BOX} />
        </>
      ) : inBox ? (
        <>
          <Hint keys={`${ctrl}+Enter`} words={send} />
          <Hint keys="Esc" words={LEAVE_BOX} />
        </>
      ) : (
        <>
          <Hint keys="Enter" words={send} />
          <Hint keys="Esc" words={escape} />
          {vOn && v ? <Hint keys="V" words={v} /> : null}
        </>
      )}
    </div>
  )
}

// --- The strips at the card's foot --------------------------------------------------------------

/**
 * Touch mode, as the CSS `touch` variant has it (`styles/index.css`): the key hints are hidden. The
 * strip below and the pill's hint beside the card say the button to tap there.
 */
export const TOUCH = '(pointer: coarse), (max-width: 639px)'

/**
 * While the card listens with its own mic (PLAN-V33 choice 13): the words only, with no countdown,
 * since it listens until the card closes. A screen reader hears them once, as the card's
 * description (`id`). In touch mode, where the card hides its key hints, they name the button to
 * tap instead of Enter (`touchWords`, from T2-6's check), as the voice bar's hint names Done.
 *
 * While the rep holds the listening back for a while (`held`: typing in a box, or a box's own
 * mic), the strip keeps its line, empty and hidden from a screen reader, so the card, centred on
 * the screen, doesn't move under the caret (TBC at the look).
 */
export function ListenStrip({
  id,
  words = LISTENING_SEND_IT,
  touchWords = listeningTouch(),
  held = false,
}: {
  id: string
  /** What to say: "send it" on the review card, "yes" on the research card (PLAN-V27 T4-2). */
  words?: string
  /** The same in touch mode, with the button to tap. */
  touchWords?: string
  held?: boolean
}) {
  const touch = useMediaQuery(TOUCH)
  return (
    <div
      data-slot={held ? 'card-listen-held' : 'card-listen'}
      className={held ? 'invisible' : undefined}
    >
      <p id={id} className="text-ui text-muted-foreground">
        {touch ? touchWords : words}
      </p>
    </div>
  )
}

export interface VoiceStripProps {
  snapshot: BarSnapshot
  /** The line a problem or an answer says, or why typed words wait (unclear words, T1-6). */
  line: string | null
  onTyped: (text: string) => void
  onSendTyped: () => void
  /** Unclear words (PLAN-V23 T1-6): listen again. */
  onSayAgain?: () => void
}

/**
 * V on the card (choice 19): it listens, then works it out, as the voice bar does. Words too
 * unclear to make a change wait in its text line, under the stop line, with "Say it again".
 */
export const VoiceStrip = forwardRef<HTMLInputElement, VoiceStripProps>(function VoiceStrip(
  { snapshot, line, onTyped, onSendTyped, onSayAgain },
  ref,
) {
  const { phase } = snapshot
  const lineId = useId()
  const listening = phase === 'starting' || phase === 'listening'
  // The model on the device gets ready first, where it is the engine (PLAN-V24 T4-3): its line,
  // as the voice bar's, and no bars until a mic is open.
  const preparing = listening ? (snapshot.mic?.preparing ?? null) : null
  const title = preparing
    ? preparing.total > 0
      ? gettingVoiceReadyOn(preparing.device)
      : GETTING_VOICE_READY
    : listening
      ? LISTENING
      : phase === 'working'
        ? WORKING
        : phase === 'typing'
          ? TYPE_CHANGE
          : null
  return (
    <div
      data-slot="card-voice"
      data-phase={phase}
      className="flex flex-col gap-2 rounded-md border bg-card p-3"
    >
      <p role="status" className="sr-only">
        {title ?? line ?? ''}
      </p>
      {title ? (
        <div className="flex min-h-6 items-center gap-3">
          <p className="min-w-0 flex-1 font-semibold text-foreground">{title}</p>
          {listening && !preparing ? (
            <FrequencyBars source={snapshot.mic?.bars ?? null} label="" className="h-6" />
          ) : null}
        </div>
      ) : null}
      {phase === 'typing' ? (
        <>
          {line ? (
            <p id={lineId} role="alert" className="text-ui text-pretty text-foreground">
              {line}
            </p>
          ) : null}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              onSendTyped()
            }}
          >
            <Input
              ref={ref}
              className="touch:text-body"
              value={snapshot.draft}
              aria-label={TYPE_CHANGE}
              aria-describedby={line ? lineId : undefined}
              placeholder={TYPE_CHANGE}
              autoComplete="off"
              onChange={(event) => {
                onTyped(event.target.value)
              }}
            />
          </form>
          {onSayAgain ? (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="touch:h-11"
                onClick={onSayAgain}
              >
                {SAY_IT_AGAIN}
              </Button>
            </div>
          ) : null}
        </>
      ) : listening ? (
        <div className="min-h-6 text-body text-foreground">
          <LiveWords chunks={snapshot.mic?.chunks ?? []} hearing={snapshot.mic?.hearing ?? ''} />
        </div>
      ) : snapshot.words && phase === 'working' ? (
        <p className="text-body text-pretty text-foreground">{snapshot.words}</p>
      ) : null}
      {line && !title ? <p className="text-ui text-pretty text-foreground">{line}</p> : null}
    </div>
  )
})
