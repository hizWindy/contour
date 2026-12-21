/**
 * The Deals tab (PLAN-V29 T5-5): its reads and its changes. A file of its own, out of `./index`,
 * which is in the first visit, like `./call-notes`: only the Deals pages and their late prefetch
 * load it.
 *
 * - **Free reads** of our HubSpot copy: the owner picker, the list (red first, then amber, then
 *   green) and one deal's page. A deal's page never starts a review, so it may be fetched ahead,
 *   like the deal a pointer rests on, or the next one.
 * - **The review is paid** (about US$0.02, TBC): the page starts it (`POST .../review`) once it
 *   has been open a moment, then reads it every 2 seconds while it is `reviewing`.
 * - **Update HubSpot:** the review's fills are previewed, the page holds 5 seconds with Undo, then
 *   the preview is sent. Undo sends nothing.
 * - **Make it a task:** the review's email as one HubSpot task, through Today's task route, with
 *   its preview first and one Idempotency-Key for both, so a double press adds one task.
 * - **Send to {owner}** (PLAN-V40 T3-2): one HubSpot task with the deal's gaps, for its owner, in
 *   words made by the server. Its check and its send take one Idempotency-Key and no body.
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import { tasksKey, todayKey } from './assistant'
import type {
  AssistantTaskIn,
  DealFillOut,
  DealReviewOut,
  HubSpotWrite,
  QueryOf,
  Schemas,
} from '../types'

/** Send to {owner}'s check: every gap as the deal is now, the task in words, and its write. */
export type GapsSendOut = Schemas['GapsSendOut']

export type DealListQuery = NonNullable<QueryOf<'list_deals'>>
export type DealPageQuery = NonNullable<QueryOf<'read_deal'>>

/** How often a review that is running is read again. */
export const REVIEW_POLL_MS = 2000

/** Me, each other owner with active deals, and everyone, each with a count. */
export function dealOwnersQueryOptions() {
  return queryOptions({
    queryKey: queryKeys.deals.owners(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/companies/deals/owners', { signal })),
  })
}

export function useDealOwners() {
  return useQuery(dealOwnersQueryOptions())
}

/** One page of an owner's active deals. */
export function dealsQueryOptions(query: DealListQuery) {
  return queryOptions({
    queryKey: queryKeys.deals.list(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/companies/deals', { params: { query }, signal })),
  })
}

/** The page on screen stays while the next one loads (another owner, a filter, a page). */
export function useDeals(query: DealListQuery) {
  return useQuery({ ...dealsQueryOptions(query), placeholderData: keepPreviousData })
}

/** One deal's page, with the list it was opened from: its place, and the deals around it. */
export function dealQueryOptions(dealId: string, query: DealPageQuery) {
  return queryOptions({
    queryKey: queryKeys.deals.deal(dealId, query),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/companies/deals/{deal_id}', {
          params: { path: { deal_id: dealId }, query },
          signal,
        }),
      ),
  })
}

export function useDeal(dealId: string, query: DealPageQuery) {
  return useQuery({ ...dealQueryOptions(dealId, query), enabled: dealId !== '' })
}

/**
 * One review, read every 2 seconds while it is `reviewing`. A review the deal's page already
 * holds (`DealOut.review`) shows at once. A review that is over never changes, so it is never
 * read again.
 */
export function useDealReview(dealId: string, reviewId: string | null, known?: DealReviewOut) {
  return useQuery({
    queryKey: queryKeys.deals.review(dealId, reviewId ?? ''),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/companies/deals/{deal_id}/reviews/{review_id}', {
          params: { path: { deal_id: dealId, review_id: reviewId ?? '' } },
          signal,
        }),
      ),
    enabled: reviewId !== null,
    initialData: known && known.id === reviewId ? known : undefined,
    // Running: fresh until its next read, so opening it doesn't read it twice. Over: for good.
    staleTime: (query) => (query.state.data?.status === 'reviewing' ? REVIEW_POLL_MS : Infinity),
    refetchInterval: (query) => (query.state.data?.status === 'reviewing' ? REVIEW_POLL_MS : false),
  })
}

/**
 * Starts the deal's review, or gives back the one ready from the last 7 days (200, free) or the
 * one running (202). `again` is Review again. `anyway` is Review anyway (PLAN-V40 choice 29): a new
 * review even when nothing has changed. The answer goes in the review's own cache, so the page
 * shows it at once and reads it again from there.
 */
export function useStartDealReview(dealId: string) {
  const client = useQueryClient()
  return useMutation<DealReviewOut, ApiProblem, { again: boolean; anyway?: boolean }>({
    mutationFn: async ({ again, anyway }) =>
      unwrap(
        await api.POST('/companies/deals/{deal_id}/review', {
          params: { path: { deal_id: dealId } },
          body: anyway ? { again, anyway } : { again },
        }),
      ),
    onSuccess: (review) => {
      client.setQueryData(queryKeys.deals.review(dealId, review.id), review)
    },
  })
}

/**
 * The deal's page reads again (free): after a review ends, for its review, and after a send, for
 * its fills as our log has them (`DealOut.fills`).
 */
export function refreshDeal(client: QueryClient, dealId: string): void {
  void client.invalidateQueries({ queryKey: queryKeys.deals.allOfDeal(dealId) })
}

/** Update HubSpot's first step: each fill as HubSpot has the deal now. Nothing is written. */
export function usePreviewDealFills(dealId: string) {
  return useMutation<DealFillOut, ApiProblem, { reviewId: string }>({
    mutationFn: async ({ reviewId }) =>
      unwrap(
        await api.POST('/companies/deals/{deal_id}/fills/preview', {
          params: { path: { deal_id: dealId } },
          body: { review_id: reviewId },
        }),
      ),
  })
}

/**
 * After the hold: the preview goes to HubSpot, empty fields only, once. The fields can change the
 * deal's checks, so its rating: its page, the lists and Today are read again (`query.ts`: a change
 * clears what it affects).
 */
export function useSendDealFills(dealId: string) {
  const client = useQueryClient()
  return useMutation<DealFillOut, ApiProblem, { writeId: string }>({
    mutationFn: async ({ writeId }) =>
      unwrap(
        await api.POST('/companies/deals/{deal_id}/fills', {
          params: { path: { deal_id: dealId } },
          body: { write_id: writeId },
        }),
      ),
    onSuccess: () => {
      refreshDeal(client, dealId)
      void client.invalidateQueries({ queryKey: queryKeys.deals.lists() })
      void client.invalidateQueries({ queryKey: todayKey() })
    },
  })
}

/** The task's preview: what HubSpot would get, and whether it can be written now. */
export function usePreviewDealTask() {
  return useMutation<HubSpotWrite, ApiProblem, { body: AssistantTaskIn; key: string }>({
    mutationFn: async ({ body, key }) =>
      unwrap(
        await api.POST('/companies/assistant/tasks/preview', {
          body,
          params: { header: { 'idempotency-key': key } },
        }),
      ),
  })
}

/** After the hold: the task goes to HubSpot. The same key gives back the first write. */
export function useAddDealTask() {
  const client = useQueryClient()
  return useMutation<HubSpotWrite, ApiProblem, { body: AssistantTaskIn; key: string }>({
    mutationFn: async ({ body, key }) =>
      unwrap(
        await api.POST('/companies/assistant/tasks', {
          body,
          params: { header: { 'idempotency-key': key } },
        }),
      ),
    onSuccess: () => {
      // Today and Tasks list the new task: the Assistant's own lists are read again.
      void client.invalidateQueries({ queryKey: todayKey() })
      void client.invalidateQueries({ queryKey: tasksKey() })
    },
  })
}

/**
 * Send to {owner}'s check (PLAN-V40 choice 18): every gap on the deal as it is now, the task in
 * the server's words, and its write saved as previewed. Nothing is sent. No body: the words are
 * never the website's. The key is the one the send will take.
 */
export function usePreviewDealGaps(dealId: string) {
  return useMutation<GapsSendOut, ApiProblem, { key: string }>({
    mutationFn: async ({ key }) =>
      unwrap(
        await api.POST('/companies/deals/{deal_id}/gaps/preview', {
          params: { path: { deal_id: dealId }, header: { 'idempotency-key': key } },
        }),
      ),
  })
}

/**
 * After the hold: the task goes to the deal's owner in HubSpot. The check's key gives back the
 * first write, so a double press adds one task. Today and Tasks list it.
 */
export function useSendDealGaps(dealId: string) {
  const client = useQueryClient()
  return useMutation<HubSpotWrite, ApiProblem, { key: string }>({
    mutationFn: async ({ key }) =>
      unwrap(
        await api.POST('/companies/deals/{deal_id}/gaps', {
          params: { path: { deal_id: dealId }, header: { 'idempotency-key': key } },
        }),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: todayKey() })
      void client.invalidateQueries({ queryKey: tasksKey() })
    },
  })
}
