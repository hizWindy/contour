/**
 * Finance's status line (PLAN-V35 T2-4; PLAN-V33 T5-1, choice 33), on the phone Home's "Your
 * work": "**1 claim** sent back to you" first, since it waits for me; then, for an approver, "**4
 * claims** to approve". Loaded late (`lateSummary`), so the first visit stays as it was. Where
 * sign-in is off there is no line: a claim would belong to nobody.
 */
import { useMe } from '@/api/hooks/auth'
import { useApproverClaims, useMyClaims } from '@/api/hooks/finance'
import { useCan } from '@/auth/can'
import { countOf, type StatusFact } from '@/shell/status-facts'
import { StatusLine } from '@/shell/status-line'
import { SENT_BACK_QUERY, WAITING_QUERY } from './home-query'
import { CLAIMS_SENT_BACK, CLAIMS_TO_APPROVE_FACT } from './words'

function Claims({ approver }: { approver: boolean }) {
  const sentBack = useMyClaims(SENT_BACK_QUERY)
  const waiting = useApproverClaims(WAITING_QUERY, approver)
  const facts: StatusFact[] = [
    { count: countOf(sentBack, (page) => page.total), ...CLAIMS_SENT_BACK },
  ]
  if (approver) {
    // The server's own count, without my own claims: the same number as on Today.
    facts.push({ count: countOf(waiting, (page) => page.to_approve), ...CLAIMS_TO_APPROVE_FACT })
  }
  return <StatusLine facts={facts} />
}

export default function FinanceSummary() {
  const signIn = useMe().data
  const approver = useCan('finance.approve')
  return signIn?.state === 'signed_in' ? <Claims approver={approver} /> : null
}
