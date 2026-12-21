/**
 * Claude's review as a deal's page shows it (PLAN-V32 T2-4): where it is, and what it has. The
 * page reads it once (`useReviewView`) and each part takes what it shows (`review.tsx`). The flow
 * itself, when to start one and reading it again, is `use-review.ts`.
 */
import { useAiWorkFollows } from '@/api/hooks/ai-work'
import type { DealOut, DealReviewOut, ReviewBody } from '@/api/types'
import { aiTask } from '@/components/ai-working'
import { sourceMapOf, type SourceMap } from './review-data'
import { useReviewFlow, type ReviewFlow } from './use-review'
import { NOT_REVIEWED, THIS_DEAL } from './words'

/** Where Claude's review is: ready, failed, running, about to start, or none coming. */
export type ReviewPhase = 'ready' | 'failed' | 'running' | 'waiting' | 'idle'

export interface ReviewView {
  flow: ReviewFlow
  phase: ReviewPhase
  /** Claude's review, once it is ready. */
  ready: DealReviewOut | null
  /** Its answer: null before it is ready, and for a ready review that came back empty. */
  body: ReviewBody | null
  /** Its sources by id, for each line's plain source line. */
  sources: SourceMap
  /** Claude's review is on its way: the page waits its moment, or it runs. */
  coming: boolean
  /** One may start (not a Viewer, reviews on, under the day's limit). */
  canStart: boolean
  /** A start the server refused for a reason that passes may be tried again. */
  retry: boolean
  /** "Reviewing Northwind's deal": the deal's company, else this deal. */
  task: ReturnType<typeof aiTask>
  /** The review on its way, as the server counts it. */
  under: DealReviewOut | undefined
  /** The top bar follows it, so the piece may say you can leave. */
  followed: boolean
  /** Why no review comes, or why a failed one can't be tried again. */
  note: string | null
}

export function useReviewView(deal: DealOut, delayMs?: number): ReviewView {
  const flow = useReviewFlow(deal, delayMs)
  const review = flow.review
  const canStart = deal.review_can_start
  const ready = review?.status === 'ready'
  const failed = review?.status === 'failed'
  // On its way: one is running (or its start is on the way to the server), or the page starts one
  // in a moment.
  const running = !ready && !failed && (review?.status === 'reviewing' || flow.starting)
  const waiting = !ready && !failed && !running && flow.waiting
  const phase: ReviewPhase = ready
    ? 'ready'
    : failed
      ? 'failed'
      : running
        ? 'running'
        : waiting
          ? 'waiting'
          : 'idle'
  const company = deal.deal.company_name.trim()
  const named = aiTask('deal_review', company)
  const under = review?.status === 'reviewing' ? review : undefined
  // "We'll tell you when it's done" only when the top bar follows it: the person's own review.
  const followed = useAiWorkFollows('deal_review', under?.id)
  // No review, none on its way and no refusal: most often none may start (reviews off, a Viewer,
  // the day's limit), and today's note says why. A failed one that can't start again says why too.
  const note =
    phase === 'idle' && !flow.problem
      ? (deal.review_note ?? NOT_REVIEWED)
      : phase === 'failed' && !canStart
        ? deal.review_note
        : null
  return {
    flow,
    phase,
    ready: ready ? review : null,
    body: ready ? review.review : null,
    sources: sourceMapOf(ready ? review : undefined),
    coming: running || waiting,
    canStart,
    // Try again only with no review on screen with its own Review again.
    retry: flow.passing && canStart && !ready && !failed,
    task: company ? named : { ...named, subject: THIS_DEAL },
    under,
    followed,
    note,
  }
}

/** Something to say in the verdict block before Claude's review is ready (PLAN-V40 choice 15). */
export function hasPending(view: ReviewView): boolean {
  return (
    view.phase !== 'ready' &&
    (view.phase !== 'idle' || view.flow.problem !== null || view.note !== null)
  )
}
