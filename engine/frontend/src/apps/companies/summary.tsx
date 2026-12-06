/**
 * Companies' status line (PLAN-V33 T5-1, choice 33): "**12 accounts** worth a call this month"
 * (the picks' total, with the Research tick), then "**3 calls** prepped today" (with the call prep
 * tick, from the same read as the card). Today's picks are the same read as Today's "Worth a call
 * this month". An empty list of picks that says why (`empty_reason`, like an account with no
 * HubSpot user) has no line, as a failed read (T5-5). Loaded late (`lateSummary`), so the first
 * visit stays as it was.
 */
import { useTodayPreps } from '@/api/hooks'
import { useAccountPicks } from '@/api/hooks/accounts'
import { TODAY_PICKS } from '@/apps/research/params'
import { useCan } from '@/auth/can'
import { countOf, listCount, type StatusFact } from '@/shell/status-facts'
import { StatusLine } from '@/shell/status-line'
import { ACCOUNTS_WORTH_A_CALL, CALLS_PREPPED_TODAY } from './status'

export default function CompaniesSummary() {
  const canPicks = useCan('companies.research')
  const canPrep = useCan('companies.call_prep')
  const picks = useAccountPicks(TODAY_PICKS, { enabled: canPicks })
  const preps = useTodayPreps(canPrep)
  const facts: StatusFact[] = [
    ...(canPicks
      ? [
          {
            count: countOf(picks, (page) => listCount(page.total, page.empty_reason)),
            ...ACCOUNTS_WORTH_A_CALL,
          },
        ]
      : []),
    ...(canPrep
      ? [{ count: countOf(preps, (chips) => chips.length), ...CALLS_PREPPED_TODAY }]
      : []),
  ]
  return <StatusLine facts={facts} />
}
