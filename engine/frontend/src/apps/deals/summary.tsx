/**
 * Deals' status line (PLAN-V33 T5-1, choice 33): "**2 deals** need a next step". A new read: it
 * starts once Home shows, and nothing waits on it. On a laptop the Deals card is the plain one,
 * and shows it. An empty list that says why (`sentence`, like an account not linked to a HubSpot
 * owner) has no line, as a failed read (T5-5). Loaded late (`lateSummary`), with the Deals hooks,
 * so the first visit stays as it was.
 */
import { useQuery } from '@tanstack/react-query'
import { dealsQueryOptions } from '@/api/hooks/deals'
import { useCan } from '@/auth/can'
import { countOf, listCount } from '@/shell/status-facts'
import { StatusLine } from '@/shell/status-line'
import { DEALS_NEED_A_NEXT_STEP, NO_NEXT_STEP } from './status'

function NoNextStep() {
  const deals = useQuery(dealsQueryOptions(NO_NEXT_STEP))
  return (
    <StatusLine
      facts={[
        {
          count: countOf(deals, (page) => listCount(page.total, page.sentence)),
          ...DEALS_NEED_A_NEXT_STEP,
        },
      ]}
    />
  )
}

/** Only with the Deals tick, as the project itself. */
export default function DealsSummary() {
  return useCan('companies.deals') ? <NoNextStep /> : null
}
