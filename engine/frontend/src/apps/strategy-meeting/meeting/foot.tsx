/**
 * The meeting screen's foot (PLAN-V38 choice 24): "Previous", "2 of 19", "Nothing to discuss" and
 * "Next: Northwind", the screen's one Navy button. Next marks the project discussed; "Nothing to
 * discuss" moves on without that mark. On the last project the button reads "End meeting and
 * check the minutes", and it goes to the Minutes page.
 *
 * While the meeting ends it says what it waits for: a move still on its way (or saved here, with
 * the network down), then AI writing the minutes.
 */
import { AiWorking } from '@/components/ai-working'
import { Button } from '@/components/ui/button'
import { MEETING_MARKS } from './marks'
import {
  END_AND_CHECK,
  KEEP_GOING,
  nextWords,
  NOTHING_TO_DISCUSS,
  placeWords,
  PREVIOUS,
  SAVED_HERE,
  SENDING_LAST,
  THE_MINUTES,
} from './words'

/** Where ending the meeting is: not asked, waiting for what is still to send, or AI writing. */
export type Ending = 'no' | 'waiting' | 'writing'

export interface FootProps {
  step: number
  steps: number
  /** The next step's name; null on the last step. */
  nextName: string | null
  /** The step is a project this person may mark. */
  canMark: boolean
  /** This person runs the meeting: the last step ends it. */
  canRun: boolean
  ending: Ending
  offline: boolean
  /** Why End waits, like notes still to send. */
  endBlocked: string | null
  onPrevious: () => void
  onNext: () => void
  onNothing: () => void
  onEnd: () => void
  onKeepGoing: () => void
}

/** A button whose words may be long, like a company's name: it wraps, never cuts. */
const WRAPS = 'h-auto min-h-9 py-2 text-left whitespace-normal touch:min-h-11'

export function Foot({
  step,
  steps,
  nextName,
  canMark,
  canRun,
  ending,
  offline,
  endBlocked,
  onPrevious,
  onNext,
  onNothing,
  onEnd,
  onKeepGoing,
}: FootProps) {
  const last = nextName === null
  const still = ending !== 'no'
  return (
    <div data-slot="meeting-foot" className="flex flex-col gap-3 border-t pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={step === 0 || still}
            onClick={onPrevious}
          >
            <MEETING_MARKS.previous aria-hidden="true" />
            {PREVIOUS}
          </Button>
          <span className="text-ui text-muted-foreground tabular-nums">
            {placeWords(step, steps)}
          </span>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3 max-sm:w-full max-sm:flex-col-reverse max-sm:items-stretch">
          {canMark ? (
            <Button type="button" variant="outline" disabled={still} onClick={onNothing}>
              {NOTHING_TO_DISCUSS}
            </Button>
          ) : null}
          {last ? (
            canRun ? (
              <Button
                type="button"
                disabled={still || endBlocked !== null}
                onClick={onEnd}
                className={WRAPS}
              >
                {END_AND_CHECK}
              </Button>
            ) : null
          ) : (
            <Button type="button" disabled={still} onClick={onNext} className={WRAPS}>
              {nextWords(nextName)}
              <MEETING_MARKS.next aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      {last && canRun && endBlocked && !still ? (
        <p className="text-caption text-pretty text-muted-foreground">{endBlocked}</p>
      ) : null}
      {ending === 'waiting' ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-ui text-pretty text-muted-foreground">
            {offline ? SAVED_HERE : SENDING_LAST}
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={onKeepGoing}>
            {KEEP_GOING}
          </Button>
        </div>
      ) : null}
      {ending === 'writing' ? (
        <AiWorking state="working" verb="Writing" subject={THE_MINUTES} />
      ) : null}
    </div>
  )
}
