/**
 * A deal's review on its page (PLAN-V29 choice 33). It is paid (about US$0.02, TBC), so:
 *
 * - **Only an open page starts one,** never a fetch ahead (the deal's page itself is free). The
 *   page waits until it has been open 2 seconds (TBC), so J and K through many deals pay for none.
 * - It starts one only when the deal has no review yet and the server says one may start
 *   (`review_can_start`: not a Viewer, reviews on, under the day cap). Otherwise the page shows
 *   the review it has, or why not (`review_note`).
 * - A review that is `reviewing` is read again every 2 seconds until it is `ready` or `failed`,
 *   and then the deal's page reads again (free).
 * - "Review again" starts a new one even when one is ready. A start that didn't go for a reason
 *   that passes (the server busy, the connection) offers Try again; a 403 or a 409 doesn't.
 *
 * The part that uses it is drawn again for each deal, so nothing carries over from the last one.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import type { ApiProblem } from '@/api/client'
import { refreshDeal, useDealReview, useStartDealReview } from '@/api/hooks/deals'
import type { DealOut, DealReviewOut } from '@/api/types'

/** How long a deal's page is open before its review starts (TBC). */
export const REVIEW_DELAY_MS = 2000

export interface ReviewFlow {
  /** The deal's review as it is now: running, ready or failed. */
  review: DealReviewOut | undefined
  /** The page waits its moment before it starts one. */
  waiting: boolean
  /** The start is on its way to the server. */
  starting: boolean
  /** The server refused the start (reviews off, the day cap, another review running). */
  problem: ApiProblem | null
  /**
   * The start didn't go for a reason that passes (the server busy, the connection), not a no
   * (403, or 409: reviews off, the day cap, another review running): it may be tried again.
   */
  passing: boolean
  /** Try again: the same start, which also gives back a review ready meanwhile. */
  retry: () => void
  /** Review again: a new review, even when one is ready. */
  again: () => void
  /** Review again found nothing new since the ready review, which came back free (PLAN-V40 choice 29). */
  unchanged: boolean
  /** Review anyway: a new review even when nothing has changed. */
  anyway: () => void
}

/** A start's answer that won't change by asking again: not allowed, or refused for now. */
const FIRM: ReadonlySet<number> = new Set([403, 409])

export function useReviewFlow(deal: DealOut, delayMs: number = REVIEW_DELAY_MS): ReviewFlow {
  const client = useQueryClient()
  const dealId = deal.deal.deal_id
  const start = useStartDealReview(dealId)
  const [asked, setAsked] = useState(false)
  const [againAsked, setAgainAsked] = useState(false)
  const reviewId = start.data?.id ?? deal.review?.id ?? null
  const read = useDealReview(dealId, reviewId, deal.review ?? undefined)
  const waiting = deal.review === null && deal.review_can_start && !asked
  const { mutate } = start

  useEffect(() => {
    if (!waiting) return undefined
    const timer = window.setTimeout(() => {
      setAsked(true)
      mutate({ again: false })
    }, delayMs)
    return () => {
      window.clearTimeout(timer)
    }
  }, [waiting, mutate, delayMs])

  // Over while the page is open: the deal's page reads again, for its review and whether another
  // may start. A review the page opened with is already in it.
  const status = read.data?.status
  const before = useRef(status)
  useEffect(() => {
    const was = before.current
    before.current = status
    if (status !== was && (status === 'ready' || status === 'failed')) refreshDeal(client, dealId)
  }, [status, client, dealId])

  const problem = start.error
  return {
    review: read.data,
    waiting,
    starting: start.isPending,
    problem,
    passing: problem !== null && !FIRM.has(problem.status),
    retry: () => {
      setAsked(true)
      setAgainAsked(false)
      mutate({ again: false })
    },
    again: () => {
      setAsked(true)
      setAgainAsked(true)
      mutate({ again: true })
    },
    unchanged: againAsked && !start.isPending && start.data?.unchanged === true,
    anyway: () => {
      setAsked(true)
      setAgainAsked(false)
      mutate({ again: true, anyway: true })
    },
  }
}
