/**
 * Claude's review of a deal, spread over its page (PLAN-V32 T2-4, choices 13 to 16). The page
 * reads it once (`review-view.ts`) and each part takes its own lines: This week in "Do this week",
 * "Where it stands" beside it, the next steps, the questions and the missing fields' lines in the
 * left column, the email at the bottom, and one quiet line under it all. Every line says where it
 * came from in one plain source line, like "Call, 12 Nov" (PLAN-V32 T1-2).
 *
 * No blank waits (PLAN-V31 T1-3, choice 9): until Claude's review is ready, the quick review shows
 * in its place, at once. It comes from the deal's checks and the playbook the page already has
 * (`quick-review.ts`), so it asks for nothing. The right half of "Do this week" says what Claude's
 * review is doing (`ReviewPending`):
 *
 * - **Waiting a moment,** then **reviewing:** the shared "AI is working" piece (PLAN-V31 T2-3):
 *   "Reviewing Northwind's deal", its steps from the server's `stage`, the calls it reads, the
 *   usual time and how many requests are ahead of it at Claude. The quick This week beside it is
 *   marked "From the deal's checks. Claude's review is on its way." Nothing moves or spins.
 * - **Ready:** Claude's lines take the quick review's place, and the quiet line at the bottom has
 *   the AI-made mark, what it read, when, and Review again (choice 16, `ReviewedLine`).
 * - **Failed:** the quick review stays, marked "From the deal's checks.", and the piece says it
 *   couldn't finish, why in the server's words, with Review again when one may start.
 * - **None, and none may start:** the quick review, marked "From the deal's checks.", and why not
 *   (`review_note`), like reviews being off, a Viewer or the day's limit.
 * - **Refused:** the server's own words for a start it said no to.
 */
import { RefreshCw, RotateCcw } from 'lucide-react'
import { AiMadeMark, AiWorking, readingNow } from '@/components/ai-working'
import { Button } from '@/components/ui/button'
import { callsRead } from './review-data'
import { hasPending, type ReviewView } from './review-view'
import { Sourced } from './sources'
import {
  CHECK_BEFORE_ACT,
  droppedWords,
  readFromWords,
  REVIEW_AGAIN,
  reviewedWords,
  WHERE_IT_STANDS,
} from './words'

const TRY_AGAIN = 'Try again'

/** Review again: a new review, even when one is ready. As quiet as before: an outline. */
function AgainButton({ view }: { view: ReviewView }) {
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
    <div className="flex flex-col gap-3">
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

/**
 * "Where it stands" (choice 13), the right half of "Do this week": up to 3 short points from the
 * calls, each with its plain source line. Before Claude's review, what it is doing instead.
 */
export function WhereItStands({ view }: { view: ReviewView }) {
  if (!view.ready) return <ReviewPending view={view} />
  if (!view.body) {
    return <p className="text-ui text-muted-foreground">The review came back empty.</p>
  }
  const points = (view.body.where_it_stands ?? []).slice(0, 3)
  if (points.length === 0) return null
  return (
    <section aria-labelledby="deal-stands" className="flex flex-col gap-2">
      <h3 id="deal-stands" className="text-ui font-semibold">
        {WHERE_IT_STANDS}
      </h3>
      <ul className="flex flex-col gap-2 text-ui">
        {points.map((point, index) => (
          <li key={`${String(index)}-${point.text}`} className="flex min-w-0 flex-col">
            <Sourced text={point.text} ids={point.sources} sources={view.sources} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * The quiet line under a ready review (choice 16): the AI-made mark, what it read, when, and
 * Review again: "Written by AI from the deal, its checks and 3 calls. Check it before you act.
 * Reviewed today, 7:02 am." Then "2 lines left out: they had no source.", as before.
 */
export function ReviewedLine({ view }: { view: ReviewView }) {
  const review = view.ready
  if (!review) return null
  const read = readFromWords(callsRead(review), review.report_used)
  const when = reviewedWords(review.finished_at ?? review.created_at)
  const dropped = view.body?.dropped ?? 0
  return (
    <div data-slot="deal-reviewed" className="flex flex-col gap-1 border-t pt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-caption text-muted-foreground">
          <AiMadeMark brief className="align-top" /> {`${read}. ${CHECK_BEFORE_ACT} ${when}`}
        </p>
        {view.canStart ? <AgainButton view={view} /> : null}
      </div>
      <Refused view={view} />
      {dropped > 0 ? (
        <p className="text-caption text-muted-foreground">{droppedWords(dropped)}</p>
      ) : null}
    </div>
  )
}
