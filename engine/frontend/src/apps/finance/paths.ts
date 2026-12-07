/**
 * The Finance tab's addresses (PLAN-V35 T2-3). The backend's links point at them
 * (`apps/finance/links.py`), so they stay as they are:
 *
 * - `/finance/claims`: My claims. `?claim=<id>` opens one claim, `?status=sent` keeps one step,
 *   and `?new=1` opens the New claim form (Home's quick action and Ctrl+K use it).
 * - `/finance/approve`: Claims to approve. Its query is the approver's list's own filters, by the
 *   API's names (`approve/params.ts`), and `?claim=<id>` opens one claim there.
 * - `/finance` goes on to My claims.
 *
 * Card coding (Part 3) adds its own address here, under `/finance`.
 *
 * This file is in the first visit (the menu reads the paths), so it holds addresses only.
 */
export const FINANCE_PATH = '/finance'
export const MY_CLAIMS_PATH = '/finance/claims'
export const APPROVE_PATH = '/finance/approve'

/** My claims, with the New claim form open. */
export const NEW_CLAIM_HREF = `${MY_CLAIMS_PATH}?new=1`

/** The approver's list, showing the claims that wait for an approver. */
export const TO_APPROVE_HREF = `${APPROVE_PATH}?status=sent`

/** My claims, with one claim open. */
export function myClaimHref(id: string): string {
  return `${MY_CLAIMS_PATH}?claim=${encodeURIComponent(id)}`
}
