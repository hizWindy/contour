/**
 * The review on a deal's page (PLAN-V29 choice 33): "This week on this deal: …", up to 3 next
 * steps, what's missing, the fields the calls can fill (each with its call) and one suggested
 * email. Every line shows its sources as chips. Its states:
 *
 * - **Waiting a moment,** then **reviewing,** with how many requests are ahead of it at Claude:
 *   the shape of what is coming, still and grey, never a spinner.
 * - **Ready:** the review, when it was made, and Review again.
 * - **Failed:** why, in the server's words, and Review again when one may start.
 * - **None, and none may start:** why not (`review_note`), like reviews being off.
 * - **Refused:** the server's own words for a start it said no to.
 *
 * The flow (when to start one, and reading it again) is `use-review.ts`.
 */
import { RefreshCw, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import type { DealOut, DealReviewOut } from '@/api/types'
import { SkeletonLines } from '@/components/skeletons'
import { WaitingForClaude } from '@/components/waiting-for-claude'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { formatDateTime, pluralise } from '@/lib/format'
import { EmailPart } from './email'
import { FillsPart } from './fills'
import { sourceMapOf, type SourceMap } from './review-data'
import { Sourced } from './sources'
import { useReviewFlow } from './use-review'
import { REVIEW_AGAIN, THIS_WEEK } from './words'

const TRY_AGAIN = 'Try again'

function Lines({
  id,
  title,
  lines,
  sources,
}: {
  id: string
  title: string
  lines: NonNullable<DealReviewOut['review']>['next_steps']
  sources: SourceMap
}) {
  if (lines.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <h3 id={id} className="text-ui font-semibold">
        {title}
      </h3>
      <ul className="flex list-disc flex-col gap-1.5 pl-5">
        {lines.map((line, index) => (
          <li key={`${String(index)}-${line.text}`}>
            <Sourced text={line.text} ids={line.sources} sources={sources} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The still shape of a review, while it is on its way. */
function Coming({ words, ahead }: { words: string; ahead?: number | null }) {
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-ui text-muted-foreground">
        {words}
      </p>
      <WaitingForClaude ahead={ahead ?? null} />
      <div aria-hidden="true">
        <SkeletonLines count={4} />
      </div>
    </div>
  )
}

function ReadyReview({
  deal,
  review,
  canAct,
  holdMs,
}: {
  deal: DealOut
  review: DealReviewOut
  canAct: boolean
  holdMs?: number
}) {
  const body = review.review
  const sources = sourceMapOf(review)
  if (!body) {
    return <p className="text-ui text-muted-foreground">The review came back empty.</p>
  }
  return (
    <div className="flex flex-col gap-5">
      {body.this_week ? (
        <p className="max-w-prose text-body">
          <span className="font-semibold">{THIS_WEEK}: </span>
          <Sourced text={body.this_week.text} ids={body.this_week.sources} sources={sources} />
        </p>
      ) : null}
      <Lines id="review-steps" title="Next steps" lines={body.next_steps} sources={sources} />
      <Lines id="review-missing" title="What's missing" lines={body.missing} sources={sources} />
      <FillsPart
        dealId={deal.deal.deal_id}
        review={review}
        log={deal.fills}
        canUpdate={canAct}
        holdMs={holdMs}
      />
      {body.email ? (
        <EmailPart
          deal={deal.deal}
          email={body.email}
          sources={sources}
          canTask={canAct}
          holdMs={holdMs}
        />
      ) : null}
      {body.dropped > 0 ? (
        <p className="text-caption text-muted-foreground">
          {pluralise(body.dropped, 'line')} left out: {body.dropped === 1 ? 'it' : 'they'} had no
          source.
        </p>
      ) : null}
    </div>
  )
}

export function ReviewSection({
  deal,
  canAct,
  holdMs,
  delayMs,
}: {
  deal: DealOut
  /** Not a Viewer: Update HubSpot and Make it a task show. */
  canAct: boolean
  holdMs?: number
  delayMs?: number
}) {
  const flow = useReviewFlow(deal, delayMs)
  const review = flow.review
  const canStart = deal.review_can_start
  const againButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-11"
      disabled={flow.starting || review?.status === 'reviewing'}
      onClick={flow.again}
    >
      <RefreshCw aria-hidden="true" />
      {REVIEW_AGAIN}
    </Button>
  )

  // A start the server said no to (reviews off, the day cap, another review running), in its
  // words. A review already on screen stays under it. A reason that passes (the server busy, the
  // connection) offers Try again, unless a review is on screen with its own Review again.
  const retry =
    flow.passing && canStart && review?.status !== 'ready' && review?.status !== 'failed'
  const refused = flow.problem ? (
    <div className="flex flex-col items-start gap-2">
      <p role="status" className="text-ui">
        <span className="font-semibold">{flow.problem.title}.</span>{' '}
        {flow.problem.detail ?? 'Try again later.'}
      </p>
      {retry ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          disabled={flow.starting}
          onClick={flow.retry}
        >
          <RotateCcw aria-hidden="true" />
          {TRY_AGAIN}
        </Button>
      ) : null}
    </div>
  ) : null

  let content: ReactNode
  let note: string | null = null
  if (review?.status === 'ready') {
    content = <ReadyReview deal={deal} review={review} canAct={canAct} holdMs={holdMs} />
    note = `Reviewed ${formatDateTime(review.finished_at ?? review.created_at)}.${review.report_used ? " It used the company's research report." : ''}`
  } else if (review?.status === 'failed') {
    content = (
      <p className="text-ui">
        <span className="font-semibold">The review didn&apos;t finish.</span>{' '}
        {review.error ?? 'Try again in a minute.'}
      </p>
    )
  } else if (review?.status === 'reviewing' || flow.starting) {
    content = <Coming words="Reviewing this deal." ahead={review?.waiting_ahead} />
  } else if (flow.waiting) {
    content = <Coming words="Reviewing this deal in a moment." />
  } else if (flow.problem) {
    content = null
  } else {
    content = (
      <p className="text-ui text-muted-foreground">
        {deal.review_note ?? 'This deal has no review yet.'}
      </p>
    )
  }
  const showAgain = canStart && (review?.status === 'ready' || review?.status === 'failed')

  return (
    <Card role="region" aria-labelledby="deal-review-title">
      <CardHeader>
        <h2 id="deal-review-title" className="text-section font-semibold">
          The review
        </h2>
        <CardDescription>
          Written by AI from the deal, its checks and its last calls. Check it before you act.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {refused}
        {content}
        {note || showAgain ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3">
            {note ? <p className="text-caption text-muted-foreground">{note}</p> : null}
            {showAgain ? againButton : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
