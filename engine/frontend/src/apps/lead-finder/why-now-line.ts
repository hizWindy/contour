import type { LeadRow } from '@/api/types'
import { formatDate } from '@/lib/format'

/**
 * A lead's why now in one line: "Merger or acquisition, 3 Nov", or the reason when the lead has no
 * sign. Home's "Start with" and the run page's good leads use it.
 */
export function whyNow(lead: Pick<LeadRow, 'trigger_label' | 'trigger_date' | 'reason'>): string {
  if (lead.trigger_label) {
    return lead.trigger_date
      ? `${lead.trigger_label}, ${formatDate(lead.trigger_date)}`
      : lead.trigger_label
  }
  return lead.reason
}
