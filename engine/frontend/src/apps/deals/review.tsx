/**
 * The verdict block, at the top of a deal's page under its header (PLAN-V40 T3-1, choices 8 to
 * 10, 13, 15 and 16), and Claude's review as the rest of the page uses it. The page reads the
 * review once (`review-view.ts`) and each part takes its own lines: the verdict here, This week in
 * "Do this week", the next steps and the questions in the left column, the email at the bottom.
 * Every AI line says where it came from in one plain source line, like "Call, 12 Nov" (PLAN-V32
 * T1-2), and is plain text: never HTML, never a link.
 *
 * **The verdict block,** top to bottom, each part from its own field (`quick-review.ts`'s
 * `verdictOf`), so a review can fill them one by one (T5-4):
 *
 * 1. **The row:** today's word (the rating: Off track, Needs a look, On track, `rating.tsx`), then
 *    Admin and Engagement (`scores.tsx`): a click or Enter opens what each lost. Review again, for
 *    a ready review, sits at its end (on the right; on a phone it wraps under them).
 * 2. **The sentence:** AI's one sentence with its source line after it; for a thin deal, code's
 *    "Not enough to judge: no calls, meetings or research in 90 days."
 * 3. **"From the deal's checks."** when the words aren't AI's: before a review, with reviews off,
 *    after one failed, or when AI's sentence was left out (choice 13). Never with the AI-made mark.
 * 4. **The reasons:** up to 3, AI's each with its source line after it, or the top flags.
 * 5. **A review saved before PLAN-V40** shows its "Where it stands" instead of 2 to 4, as before.
 * 6. **Before a review is ready,** what it is doing (`ReviewPending`): the shared "AI is working"
 *    piece (PLAN-V31 T2-3), a refusal in the server's words, or why none comes (`review_note`).
 * 7. **The quiet line** of a ready review (`ReviewedLine`): the AI-made mark, "Based on 2 calls, 1
 *    meeting and HubSpot." (code's words, choice 9; an older review says what it read), "Check it
 *    before you act.", when, and the lines left out for want of a source.
 */
import { RefreshCw, RotateCcw } from 'lucide-react'
import type { DealOut } from '@/api/types'
import { AiMadeMark, AiWorking, readingNow } from '@/components/ai-working'
import { Button } from '@/components/ui/button'
import type { Verdict, VerdictLine } from './quick-review'
import { RatingMark } from './rating'
import { callsRead } from './review-data'
import { hasPending, type ReviewView } from './review-view'
import { Scores } from './scores'
import { Sourced } from './sources'
import { QUICK_ONLY, REVIEW_AGAIN, REVIEW_ANYWAY } from './words'
import {
  CHECK_BEFORE_ACT,
  droppedWords,
  nothingNewWords,
  readFromWords,
  REASONS,
  reviewedWords,
  VERDICT,
  WHERE_IT_STANDS,
} from './page-words'

const TRY_AGAIN = 'Try again'

/**
 * Review again: a new review, even when one is ready. As quiet as before: an outline. When nothing
 * the review reads has changed, the ready one comes back free, and the button gives way to "Nothing
 * new since the review on 3 Dec." with Review anyway (PLAN-V40 choice 29).
 */
function AgainButton({ view }: { view: ReviewView }) {
  const shown = view.flow.review
  if (view.flow.unchanged && shown) {
    return (
      <span data-slot="nothing-new" className="flex flex-wrap items-center gap-2">
        <span role="status" className="text-ui text-muted-foreground">
          {nothingNewWords(shown.finished_at ?? shown.created_at)}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          disabled={view.flow.starting}
          onClick={view.flow.anyway}
        >
          <RefreshCw aria-hidden="true" />
          {REVIEW_ANYWAY}
        </Button>
      </span>
    )
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-11"
      disabled={view.flow.starting || view.flow.review?.status === 'reviewing'}
      onClick={view.flow.again}
    >
      <RefreshCw aria-hidden="true" />
      {REVIEW_AGAIN}
    </Button>
  )
}

/** A start the server said no to (reviews off, the day cap, another review running), in its words. */
function Refused({ view }: { view: ReviewView }) {
  const problem = view.flow.problem
  if (!problem) return null
  return (
    <div className="flex flex-col items-start gap-2">
      <p role="status" className="text-ui">
        <span className="font-semibold">{problem.title}.</span>{' '}
        {problem.detail ?? 'Try again later.'}
      </p>
      {view.retry ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          disabled={view.flow.starting}
          onClick={view.flow.retry}
        >
          <RotateCcw aria-hidden="true" />
          {TRY_AGAIN}
        </Button>
      ) : null}
    </div>
  )
}

/**
 * What Claude's review is doing, before it is ready: a refusal, the "AI is working" piece, or why
 * none comes.
 */
export function ReviewPending({ view }: { view: ReviewView }) {
  if (!hasPending(view)) return null
  const { task, under } = view
  const review = view.flow.review
  return (
    <div data-slot="deal-pending" className="flex max-w-prose flex-col gap-3">
      <Refused view={view} />
      {view.phase === 'failed' && review ? (
        <AiWorking
          {...task}
          state="failed"
          stage={review.stage}
          reason={review.error}
          // No Review again for them: the note says why.
          retry={view.canStart ? <AgainButton view={view} /> : undefined}
        />
      ) : view.phase === 'running' ? (
        <AiWorking
          {...task}
          state="working"
          stage={under?.stage ?? 0}
          now={readingNow(under?.stage_count)}
          usualSeconds={under?.usual_seconds}
          ahead={under?.waiting_ahead}
          canLeave={view.followed}
        />
      ) : view.phase === 'waiting' ? (
        <AiWorking {...task} state="waiting" />
      ) : null}
      {view.note ? <p className="text-ui text-muted-foreground">{view.note}</p> : null}
    </div>
  )
}

/** A line of the verdict, plain text, with its plain source line after it when it cites any. */
function Line({ line, view }: { line: VerdictLine; view: ReviewView }) {
  return <Sourced inline text={line.text} ids={line.sources} sources={view.sources} />
}

/**
 * A review saved before PLAN-V40 (choice 13): its "Where it stands", up to 3 short points from the
 * calls, each ending with its plain source line, as the page showed it then.
 */
function OldStands({ points, view }: { points: VerdictLine[]; view: ReviewView }) {
  return (
    <section aria-labelledby="deal-stands" className="flex max-w-prose flex-col gap-2">
      <h3 id="deal-stands" className="text-ui font-semibold text-balance">
        {WHERE_IT_STANDS}
      </h3>
      <ul className="flex flex-col gap-2 text-ui">
        {points.map((point, index) => (
          <li key={`${String(index)}-${point.text}`} className="min-w-0">
            <Line line={point} view={view} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The verdict's words: the sentence, where it comes from when it isn't AI's, and its reasons. */
function VerdictWords({ verdict, view }: { verdict: Verdict; view: ReviewView }) {
  if (verdict.from === 'old_review') return <OldStands points={verdict.stands} view={view} />
  return (
    <>
      {verdict.sentence ? (
        <p data-slot="verdict-sentence" className="max-w-prose text-body text-balance">
          <Line line={verdict.sentence} view={view} />
        </p>
      ) : null}
      {verdict.from === 'checks' ? (
        <p data-slot="verdict-mark" className="text-caption text-muted-foreground">
          {QUICK_ONLY}
        </p>
      ) : null}
      {verdict.reasons.length > 0 ? (
        // A row's words stay short (a reason is one sentence); the room past 65 characters is for
        // its source line, so it doesn't wrap under the words.
        <ul
          aria-label={REASONS}
          data-slot="verdict-reasons"
          className="flex max-w-3xl list-disc flex-col gap-1 pl-5 text-ui"
        >
          {verdict.reasons.map((reason, index) => (
            <li key={`${String(index)}-${reason.text}`} className="min-w-0">
              <Line line={reason} view={view} />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

/**
 * The quiet line of a ready review (choice 9 and PLAN-V32 choice 16): the AI-made mark, what it is
 * based on and when: "Written by AI. Based on 8 calls, HubSpot and a research report from 3 Dec.
 * Check it before you act. Reviewed today, 7:02 am." An older review says what it read instead:
 * "Written by AI from the deal, its checks and 3 calls." Then "2 lines left out: they had no
 * source.", as before. Review again sits at the end of the verdict's row (`AgainButton`), and a
 * start it was refused says so here.
 */
export function ReviewedLine({ view, basedOn }: { view: ReviewView; basedOn: string | null }) {
  const review = view.ready
  if (!review) return null
  const when = reviewedWords(review.finished_at ?? review.created_at)
  const dropped = view.body?.dropped ?? 0
  const read = basedOn
    ? `. ${basedOn}`
    : ` ${readFromWords(callsRead(review), review.report_used)}.`
  const words = `${read} ${CHECK_BEFORE_ACT} ${when}${dropped > 0 ? ` ${droppedWords(dropped)}` : ''}`
  return (
    <div data-slot="deal-reviewed" className="flex flex-col gap-1">
      <p className="text-caption text-muted-foreground">
        <AiMadeMark brief className="align-top" />
        {words}
      </p>
      <Refused view={view} />
    </div>
  )
}

/**
 * The verdict block (choice 15): the word and both scores, the verdict's words, what the review is
 * doing before it is ready, and the review's quiet line once it is.
 */
export function VerdictBlock({
  deal,
  view,
  verdict,
}: {
  deal: DealOut
  view: ReviewView
  verdict: Verdict
}) {
  return (
    <section
      aria-labelledby="deal-verdict"
      data-slot="deal-verdict"
      data-from={verdict.from}
      className="flex min-w-0 flex-col gap-2"
    >
      <h2 id="deal-verdict" className="sr-only">
        {VERDICT}
      </h2>
      <div data-slot="verdict-row" className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <RatingMark rating={deal.deal.rating} />
        <Scores scores={deal.scores} />
        {view.ready && view.canStart ? (
          <div className="ml-auto">
            <AgainButton view={view} />
          </div>
        ) : null}
      </div>
      <VerdictWords verdict={verdict} view={view} />
      <ReviewPending view={view} />
      <ReviewedLine view={view} basedOn={verdict.from === 'old_review' ? null : verdict.basedOn} />
    </section>
  )
}
