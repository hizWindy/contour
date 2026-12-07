/**
 * What Finance's Home card, its status line and its prefetch ask for (PLAN-V35 T2-4), in one
 * place, so each asks with the same words and shares one request.
 */
import { CLAIMS_PAGE, type ApproverQuery, type MyClaimsQuery } from '@/api/hooks/finance'

/** My claims' own first page, every step: the page then opens with its list. */
export const FIRST_PAGE: MyClaimsQuery = { limit: CLAIMS_PAGE, offset: 0 }

/**
 * The claims that wait for an approver. Only the answer's `to_approve` is read: the Sent claims
 * without the reader's own. One claim is asked for, as the answer is the list's own.
 */
export const WAITING_QUERY: ApproverQuery = { status: ['sent'], limit: 1, offset: 0 }

/** My claims that were sent back to me: only their count is read. */
export const SENT_BACK_QUERY: MyClaimsQuery = { status: 'sent_back', limit: 1, offset: 0 }
