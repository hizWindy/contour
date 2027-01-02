/**
 * "Speak it" on the booking form (PLAN-V41 T2-9, choice 25): the button, what it says beside it, the
 * mic card on a laptop, and the small box on a phone. What it does is in `use-speak-it.ts`.
 *
 * - **Its line has a place from the start.** It stands where the form's first sentence is (on a
 *   phone, a hint), so nothing moves as the words are read and the boxes fill. Once something is
 *   changed by hand the sentence is back. A screen reader hears each line once.
 * - **The small box grows open** (`SmoothHeight`), and takes the focus. Enter, or "Fill it in", reads
 *   the words. Shift and Enter make a new line. Esc puts the box away, and not the form.
 * - **The mic card's code loads late,** from the pointer, the focus or the press, as in Log call.
 * - **The focus stays on the button** after the mic card and after the box. So a late Enter opens the
 *   mic again, and never books.
 */
import { Mic, TriangleAlert } from 'lucide-react'
import {
  lazy,
  Suspense,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { SmoothHeight } from '@/components/motion/smooth-height'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { TOUCH_TEXT } from './card-parts'
import { BOX_LABEL, CLOSE_BOX, CLOSE_BOX_NAME, FILL_IT_IN, SAY_LIKE, SPEAK_IT } from './speak-words'
import { SPOKEN_MAX, type SpeakIt, type SpeakLine } from './use-speak-it'

const loadMicCard = () => import('@/apps/companies/call-notes/mic/mic-card')
const MicCard = lazy(loadMicCard)

/** Starts the card's download ahead of the press. A failed download tries again on the press. */
function loadAhead(): void {
  void loadMicCard().catch(() => undefined)
}

function LineWords({ line }: { line: SpeakLine }) {
  if (line.kind === 'problem') {
    return (
      <span className="flex items-start gap-2 text-review-ink">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0 break-words">{line.words}</span>
      </span>
    )
  }
  return (
    <span className={line.kind === 'working' ? 'text-muted-foreground' : 'text-foreground'}>
      {line.words}
      {line.asks === undefined ? null : <span className="sr-only"> {line.asks}</span>}
    </span>
  )
}

function SpeakButton({
  speak,
  ref,
  onPress,
}: {
  speak: SpeakIt
  ref: RefObject<HTMLButtonElement | null>
  /** `again`: the second tap of a double one. */
  onPress: (again: boolean) => void
}) {
  const [pointed, setPointed] = useState(false)
  const { byMic, mic, typing } = speak
  const button = (
    <Button
      ref={ref}
      type="button"
      variant="outline"
      aria-haspopup={byMic ? 'dialog' : undefined}
      aria-expanded={byMic ? mic?.open === true : typing}
      // It keeps the focus while the words are read: dimmed, and never `disabled`.
      aria-disabled={speak.reading || undefined}
      className="aria-disabled:opacity-50"
      onPointerEnter={() => {
        if (byMic) loadAhead()
        speak.warm()
      }}
      onFocus={() => {
        if (byMic) loadAhead()
        speak.warm()
      }}
      onClick={(event) => {
        onPress(event.detail > 1)
      }}
    >
      <Mic aria-hidden="true" />
      {SPEAK_IT}
    </Button>
  )
  // A phone has the hint beside the button: a tooltip needs a pointer.
  if (speak.onPhone) return button
  return (
    // Not over what the button says beside it, as the focus comes back to it.
    <Tooltip open={pointed && speak.line === null} onOpenChange={setPointed}>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      {/* Under the button: the form's close button is over it. */}
      <TooltipContent side="bottom" align="end">
        {SAY_LIKE}
      </TooltipContent>
    </Tooltip>
  )
}

function SpeakBox({
  speak,
  ref,
  onClose,
  onFillIn,
}: {
  speak: SpeakIt
  ref: RefObject<HTMLTextAreaElement | null>
  onClose: () => void
  onFillIn: () => void
}) {
  const id = useId()
  const nothing = speak.text.trim() === ''
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape' || event.repeat) return
    // The form's own box leaves this Esc alone too (`booking-dialog.tsx`).
    event.stopPropagation()
    onClose()
  }
  return (
    <div data-slot="speak-box" className="flex flex-col gap-2" onKeyDown={onKeyDown}>
      <Label htmlFor={id}>{BOX_LABEL}</Label>
      <Textarea
        ref={ref}
        id={id}
        rows={2}
        value={speak.text}
        // What the mic heard may be longer: it is never cut, and the line says to shorten it.
        maxLength={Math.max(SPOKEN_MAX, speak.text.length)}
        placeholder={SAY_LIKE}
        enterKeyHint="go"
        className={TOUCH_TEXT}
        onChange={(event) => {
          speak.setText(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          // Held down since the button, it reads nothing and adds no lines.
          if (!event.repeat && !nothing) onFillIn()
        }}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" aria-label={CLOSE_BOX_NAME} onClick={onClose}>
          {CLOSE_BOX}
        </Button>
        <Button type="button" variant="outline" disabled={nothing} onClick={onFillIn}>
          {FILL_IT_IN}
        </Button>
      </div>
    </div>
  )
}

/** `children`: what stands beside the button until there is something to say. */
export function SpeakRow({ speak, children }: { speak: SpeakIt; children: ReactNode }) {
  const { line, mic } = speak
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const closeBox = (): void => {
    // Before the box goes, so the focus is never lost with it.
    button.current?.focus()
    speak.closeBox()
  }
  const press = (again: boolean): void => {
    if (speak.reading) return
    if (speak.byMic) speak.listen()
    // A double tap opens the box, and doesn't close it again: the keyboard goes back to it.
    else if (speak.typing && again) box.current?.focus()
    else if (speak.typing) closeBox()
    else {
      // The box takes the focus inside the tap itself: an iPhone opens its keyboard only then.
      flushSync(speak.openBox)
      box.current?.focus()
    }
  }
  return (
    // Clipped, which can't scroll: the small box takes the focus before its room has grown, and a
    // hidden overflow would scroll to it, with the button out of view meanwhile.
    <SmoothHeight className="overflow-clip">
      <div data-slot="speak-it" className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-4 max-sm:items-center max-sm:gap-3">
          <div className="min-w-0 flex-1 text-ui sm:min-h-10">
            <div className={cn(line !== null && 'sr-only')}>{children}</div>
            <p role="status" data-slot="speak-line" className="text-pretty">
              {line === null ? null : <LineWords line={line} />}
            </p>
          </div>
          <SpeakButton ref={button} speak={speak} onPress={press} />
        </div>
        {speak.typing ? (
          <SpeakBox
            ref={box}
            speak={speak}
            onClose={closeBox}
            onFillIn={() => {
              button.current?.focus()
              speak.fillIn()
            }}
          />
        ) : null}
        {mic === null ? null : (
          <Suspense fallback={null}>
            <MicCard
              open={mic.open}
              mode="note"
              tool={speak.tool}
              names={mic.names}
              opener={button}
              // Only "Type instead" opens the box: after Done the focus is the button's again.
              focusAfter={box}
              onDone={speak.heard}
              onTypeInstead={speak.typeInstead}
              onClose={speak.micClosed}
            />
          </Suspense>
        )}
      </div>
    </SmoothHeight>
  )
}
