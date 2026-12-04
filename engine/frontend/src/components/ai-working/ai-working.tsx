/**
 * The "AI is working" piece (PLAN-V31 T2-1, choices 14 to 16): one way to show AI work on every
 * page. Top to bottom:
 *
 *   1. the verb and the subject, for the state: "Reviewing Northwind's deal";
 *   2. what AI is doing now, in words made from the server's numbers: "Reading 12 news items";
 *   3. the steps (`StepTrail`), filled from the server's `stage`;
 *   4. about how long it takes: "Usually about 20 seconds." (only with `usualSeconds`);
 *   5. whether you can leave: "You can leave this page. We'll tell you when it's done.";
 *   6. the wait, while there is a queue at Claude (`WaitingForClaude`).
 *
 * Done keeps the title and the full trail. Failed keeps the trail stopped at its step, with why
 * in plain words and the page's own retry button (`retry`).
 *
 * **No new motion** (choice 16): nothing pulses, spins or loops. It changes only by the trail
 * filling and the words changing as the server reports.
 *
 * **One line for a screen reader:** one polite live part says one sentence for each change: a new
 * state, a new step (or what AI is doing now), or a wait that begins. A count that only moves on
 * ("Reading 12 news items", then 13) and a falling queue are shown, not said again, as
 * `WaitingForClaude` does. The trail and the wait line keep quiet, and everything here can still
 * be read in order. A failure is said by its title; why is the next line. A page that already
 * says its own line for the work, like the Research report's, turns the piece's off (`announce`,
 * PLAN-V31 T2-3), so each change is heard once.
 *
 * Feed it from a task's status and `stage`, with the steps from `./words`:
 *
 *   <AiWorking
 *     {...aiTask('deal_review', 'Northwind')}
 *     state={review.status === 'failed' ? 'failed' : review.status === 'ready' ? 'done' : 'working'}
 *     stage={review.stage}
 *     ahead={review.waiting_ahead}
 *     usualSeconds={usual}
 *     reason={review.error}
 *     retry={<Button variant="outline" size="sm" onClick={again}>Review again</Button>}
 *   />
 */
import { Cpu, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { StepTrail } from '@/components/motion/step-trail'
import { WaitingForClaude } from '@/components/waiting-for-claude'
import { cn } from '@/lib/utils'
import {
  aiTitle,
  asSentence,
  CAN_LEAVE,
  FAILED_FALLBACK,
  stepsLabel,
  usualTime,
  waitingLine,
  waitWords,
  type AiVerb,
  type AiWorkState,
} from './words'

export interface AiWorkingProps {
  /** Where the work stands: waiting to start, working, done or failed. */
  state: AiWorkState
  /** What AI does, one of the five verbs: "Reviewing". Never "Loading". */
  verb: AiVerb
  /** What it works on, as it reads after the verb: "Northwind's deal". */
  subject: string
  /** The task's steps, in order (`AI_TASKS` in ./words). None: no trail. */
  steps?: readonly string[]
  /**
   * The server's `stage`: how many steps are done, as call prep's `prep.stage` counts them (0 to
   * the number of steps). The step after them is in progress. Done fills every step, and failed
   * stops at the step that was in progress.
   */
  stage?: number | null
  /** What AI is doing now, from the server's numbers: "Reading 12 news items". */
  now?: string | null
  /** The usual time, in seconds: the median of past requests. None says nothing about time. */
  usualSeconds?: number | null
  /** The work carries on if the person leaves the page: the piece says so. */
  canLeave?: boolean
  /** How many requests are ahead of it at Claude (`waiting_ahead`); none when there's no queue. */
  ahead?: number | null
  /** Failed: why, in the server's plain words. Without it, the general words. */
  reason?: string | null
  /** Failed: the page's own retry button, like "Review again". */
  retry?: ReactNode
  /**
   * Says one sentence for each change, politely. False where the page says its own line for the
   * work: then the piece has no live part, and every line in it is read like any other text.
   */
  announce?: boolean
  /**
   * The title as a heading of a part, where the piece is the part's own title, like the Research
   * report's card while it runs (T2-3). It looks the same. Without it, a line.
   */
  titleAs?: 'h2' | 'h3'
  /** The title's id, for the part it names (`aria-labelledby`). */
  titleId?: string
  className?: string
}

/** Where the trail stands for a state: how many steps arrived, and whether the newest finished. */
function trailOf(
  state: AiWorkState,
  done: number,
  count: number,
): { reached: number; finished: boolean; failed: boolean } {
  const current = Math.min(done, count - 1)
  switch (state) {
    case 'waiting':
      // Only the steps already done: none is in progress until a place at Claude comes free.
      return { reached: Math.min(done, count), finished: true, failed: false }
    case 'working':
      return { reached: current + 1, finished: false, failed: false }
    case 'done':
      return { reached: count, finished: true, failed: false }
    case 'failed':
      return { reached: current + 1, finished: false, failed: true }
  }
}

/** What the one live line follows. */
interface Moment {
  state: AiWorkState
  title: string
  /** How many steps are done. */
  done: number
  now: string | null
  ahead: number | null
}

/** "Reading 12 news items" and "Reading 13 news items" have the same shape. */
function shapeOf(text: string | null): string {
  return (text ?? '').replace(/\d[\d,.]*/g, '#')
}

function sameMoment(a: Moment, b: Moment): boolean {
  return (
    a.state === b.state &&
    a.title === b.title &&
    a.done === b.done &&
    a.now === b.now &&
    a.ahead === b.ahead
  )
}

/** The line for a new state, or for a new piece of work in the same place. */
function stateLine(moment: Moment): string {
  return moment.state === 'waiting'
    ? waitingLine(moment.title, moment.ahead)
    : asSentence(moment.title)
}

/** The one sentence a change brings, or null when it brings nothing new to say. */
function changeLine(before: Moment, after: Moment, steps: readonly string[]): string | null {
  if (before.state !== after.state || before.title !== after.title) return stateLine(after)
  if (after.state === 'done' || after.state === 'failed') return null
  const fresh = after.now !== null && shapeOf(after.now) !== shapeOf(before.now) ? after.now : null
  if (after.state === 'working' && before.done !== after.done) {
    // A new step: what AI is doing now if that is new too, else the step's own words.
    const step = steps.length > 0 ? steps[Math.min(after.done, steps.length - 1)] : undefined
    const words = fresh ?? step ?? after.now
    return words ? asSentence(words) : null
  }
  if (fresh !== null) return asSentence(fresh)
  if (before.ahead === null && after.ahead !== null) return waitWords(after.ahead)
  return null
}

/** The sentence the live part says now: one for each change. */
function useOneLine(moment: Moment, steps: readonly string[]): string {
  const [seen, setSeen] = useState(moment)
  const [line, setLine] = useState(() => stateLine(moment))
  if (!sameMoment(seen, moment)) {
    setSeen(moment)
    const next = changeLine(seen, moment, steps)
    if (next !== null) setLine(next)
  }
  return line
}

export function AiWorking({
  state,
  verb,
  subject,
  steps = [],
  stage,
  now,
  usualSeconds,
  canLeave = false,
  ahead,
  reason,
  retry,
  announce = true,
  titleAs,
  titleId,
  className,
}: AiWorkingProps) {
  const title = aiTitle(state, verb, subject)
  const Title = titleAs ?? 'p'
  const live = state === 'waiting' || state === 'working'
  const done =
    typeof stage === 'number' && Number.isFinite(stage) ? Math.max(0, Math.floor(stage)) : 0
  const doing = live && now?.trim() ? now.trim() : null
  const queue = live ? (ahead ?? null) : null
  const time = live ? usualTime(usualSeconds) : null
  const leave = live && canLeave
  const line = useOneLine({ state, title, done, now: doing, ahead: queue }, steps)
  const trail = steps.length > 0 ? trailOf(state, done, steps.length) : null

  return (
    <div data-slot="ai-working" data-state={state} className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-start gap-3">
        <Cpu aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <Title
            id={titleId}
            data-slot="ai-working-title"
            className="text-ui font-semibold text-balance text-foreground"
          >
            {title}
          </Title>
          {doing ? (
            <p
              data-slot="ai-working-now"
              className="text-caption text-pretty text-muted-foreground"
            >
              {doing}
            </p>
          ) : null}
        </div>
      </div>
      {trail ? (
        <StepTrail
          steps={steps}
          reached={trail.reached}
          finished={trail.finished}
          failed={trail.failed}
          announce={false}
          aria-label={stepsLabel(verb, subject)}
          className="pl-7"
        />
      ) : null}
      {state === 'failed' ? (
        <div className="flex flex-col gap-2 pl-7">
          <p
            data-slot="ai-working-reason"
            className="flex items-start gap-2 text-ui text-pretty text-destructive-ink"
          >
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {reason?.trim() || FAILED_FALLBACK}
          </p>
          {retry ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{retry}</div>
          ) : null}
        </div>
      ) : null}
      {time || leave || queue !== null ? (
        <div className="flex flex-col gap-1 pl-7">
          {time ? <p className="text-caption text-muted-foreground">{time}</p> : null}
          {leave ? (
            <p className="text-caption text-pretty text-muted-foreground">{CAN_LEAVE}</p>
          ) : null}
          <WaitingForClaude ahead={queue} announce={false} />
        </div>
      ) : null}
      {announce ? (
        <p data-slot="ai-working-live" aria-live="polite" aria-atomic="true" className="sr-only">
          {line}
        </p>
      ) : null}
    </div>
  )
}
