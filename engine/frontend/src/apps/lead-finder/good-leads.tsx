/**
 * "3 good leads, US$1.20 each" (PLAN-V9 D2). The run page, the Runs list and the Home card all say
 * it the same way. The sums are in good-leads-data.ts. A test set run's or a reset run's is "3 good
 * leads" alone: it's test spend, which cost per good lead leaves out (PLAN-V34 choice 3).
 */
import type { RunCounts } from '@/api/types'
import { Money } from '@/components/money'
import { formatNumber, pluralise } from '@/lib/format'
import { costPerGoodLead, goodLeads, NO_GOOD_LEADS } from './good-leads-data'

export function GoodLeadsLine({
  counts,
  cost,
  className,
  testSpend = false,
  named = true,
}: {
  counts: Pick<RunCounts, 'by_result'>
  cost: string
  className?: string
  /** A test set run or a reset run: no cost per good lead. */
  testSpend?: boolean
  /**
   * False after a label that already says "Good leads": "3, US$1.20 each" and "none yet", so the
   * words aren't said twice (PLAN-V36 T3-5).
   */
  named?: boolean
}) {
  const good = goodLeads(counts)
  const each = costPerGoodLead(cost, good)
  if (each === null) {
    return <span className={className}>{named ? NO_GOOD_LEADS : 'none yet'}</span>
  }
  const count = named ? pluralise(good, 'good lead') : formatNumber(good)
  if (testSpend) {
    return <span className={className}>{count}</span>
  }
  return (
    <span className={className}>
      {count}, <Money value={each} /> each
    </span>
  )
}
