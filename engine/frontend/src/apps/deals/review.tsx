/**
 * The review on a deal's page (PLAN-V29 choice 33): "This week on this deal: …", up to 3 next
 * steps, what's missing, the fields the calls can fill (each with its call) and one suggested
 * email. Every line says where it came from in one plain source line, like "Call, 12 Nov" (PLAN-V32
 * T1-2), and the email has one for the whole email.
 *
 * No blank waits (PLAN-V31 T1-3, choice 9): until Claude's review is ready, the quick review shows
 * in its place, at once and in the same shape. It comes from the deal's checks and the playbook
 * the page already has (`quick-review.ts`), so it asks for nothing. Its states:
 *
 * - **Waiting a moment,** then **reviewing:** the quick review, marked "From the deal's checks.
 *   Claude's review is on its way.", and under it the shared "AI is working" piece (PLAN-V31
 *   T2-3): "Reviewing Northwind's deal", its steps from the server's `stage`, the calls it reads,
 *   the usual time and how many requests are ahead of it at Claude. The piece grows as the server
 *   answers, so it sits under the quick review: what the rep reads never moves (DESIGN.md "Check
 *   before showing any screen" #10). Nothing moves or spins.
 * - **Ready:** Claude's review takes the quick review's place, with the AI-made mark (T2-5), when
 *   it was made and Review again. The piece under it goes.
 * - **Failed:** the quick review stays, marked "From the deal's checks.", and the piece under it
 *   says it couldn't finish, why in the server's words, with Review again when one may start.
 * - **None, and none may start:** the quick review, marked "From the deal's checks.", and why
 *   not (`review_note`), like reviews being off, a Viewer or the day's limit.
 * - **Refused:** the server's own words for a start it said no to, over the quick review.
 *
 * The flow (when to start one, and reading it again) is `use-review.ts`.
 */
import { RefreshCw, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { useAiWorkFollows } from '@/api/hooks/ai-work'
import type { DealOut, DealReviewOut, ReviewLine } from '@/api/types'
import { AiMadeMark, AiWorking, aiTask, readingNow } from '@/components/ai-working'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { formatDateTime, pluralise } from '@/lib/format'
import { EmailPart } from './email'
import { FillsPart } from './fills'
import { isEmpty, quickReviewOf } from './quick-review'
import { sourceMapOf, type SourceMap } from './review-data'
import { Sourced } from './sources'
import { useReviewFlow } from './use-review'
import {
  NOT_REVIEWED,
  QUICK_COMING,
  QUICK_NOTHING,
  QUICK_ONLY,
  REVIEW_AGAIN,
  THIS_DEAL,
  THIS_WEEK,
} from './words'

const TRY_AGAIN = 'Try again'

/** The quick review's lines have no sources: its mark says where they come from. */
const NO_SOURCES: SourceMap = new Map()

function plainLine(text: string): ReviewLine {
  return { text, sources: [] }
}

function ThisWeek({ line, sources }: { line: ReviewLine; sources: SourceMap }) {
  return (
    <p className="max-w-prose text-body">
      <span className="font-semibold">{THIS_WEEK}: </span>
      <Sourced text={line.text} ids={line.sources} sources={sources} />
    </p>
  )
}

function Lines({
  id,
  title,
  lines,
  sources,
}: {
  id: string
  title: string
  lines: readonly ReviewLine[]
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

/** The quick review, in the shape of Claude's: what the deal's checks and the playbook say. */
function QuickReviewPart({ deal }: { deal: DealOut }) {
  const quick = quickReviewOf(deal)
  if (isEmpty(quick)) return <p className="text-ui text-muted-foreground">{QUICK_NOTHING}</p>
  return (
    <div data-slot="quick-review" className="flex flex-col gap-5">
      {quick.thisWeek ? <ThisWeek line={plainLine(quick.thisWeek)} sources={NO_SOURCES} /> : null}
      <Lines
        id="quick-steps"
        title="Next steps"
        lines={quick.nextSteps.map(plainLine)}
        sources={NO_SOURCES}
      />
      <Lines
        id="quick-missing"
        title="What's missing"
        lines={quick.missing.map(plainLine)}
        sources={NO_SOURCES}
      />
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
      {body.this_week ? <ThisWeek line={body.this_week} sources={sources} /> : null}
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

  const ready = review?.status === 'ready'
  const failed = review?.status === 'failed'
  // Claude's review is on its way: one is running (or its start is on the way to the server), or
  // the page starts one in a moment.
  const running = !ready && !failed && (review?.status === 'reviewing' || flow.starting)
  const waiting = !ready && !failed && !running && flow.waiting
  // No review, none on its way and no refusal: most often none may start (reviews off, a Viewer,
  // the day's limit), and today's note says why.
  const idle = !ready && !failed && !running && !waiting && !flow.problem

  // "Reviewing Northwind's deal": the deal's company, as the top bar names it, else this deal.
  const company = deal.deal.company_name.trim()
  const named = aiTask('deal_review', company)
  const task = company ? named : { ...named, subject: THIS_DEAL }
  // The review on its way, as the server counts it; a start still on its way is at its first step.
  const under = review?.status === 'reviewing' ? review : undefined
  // "We'll tell you when it's done" only when the top bar follows it: the person's own review.
  const followed = useAiWorkFollows('deal_review', under?.id)

  // The piece under the review: Claude's review on its way, or why it didn't finish.
  let work: ReactNode = null
  let content: ReactNode
  let note: string | null = null
  let mark: ReactNode
  if (ready) {
    content = <ReadyReview deal={deal} review={review} canAct={canAct} holdMs={holdMs} />
    note = `Reviewed ${formatDateTime(review.finished_at ?? review.created_at)}.${review.report_used ? " It used the company's research report." : ''}`
    mark = <AiMadeMark />
  } else {
    content = <QuickReviewPart deal={deal} />
    mark = running || waiting ? QUICK_COMING : QUICK_ONLY
    if (failed) {
      work = (
        <AiWorking
          {...task}
          state="failed"
          stage={review.stage}
          reason={review.error}
          // No Review again for them: today's note says why.
          retry={canStart ? againButton : undefined}
        />
      )
      if (!canStart) note = deal.review_note
    } else if (running) {
      work = (
        <AiWorking
          {...task}
          state="working"
          stage={under?.stage ?? 0}
          now={readingNow(under?.stage_count)}
          usualSeconds={under?.usual_seconds}
          ahead={under?.waiting_ahead}
          canLeave={followed}
        />
      )
    } else if (waiting) {
      work = <AiWorking {...task} state="waiting" />
    } else if (idle) {
      note = deal.review_note ?? NOT_REVIEWED
    }
  }
  // A failed review's Review again is in the piece, with why.
  const showAgain = canStart && ready

  return (
    <Card role="region" aria-labelledby="deal-review-title">
      <CardHeader>
        <h2 id="deal-review-title" className="text-section font-semibold">
          The review
        </h2>
        <CardDescription>{mark}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {refused}
        {content}
        {work}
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
