/**
 * Marks a lead from its card or its row (PLAN-V29 T1-4): the new mark shows at once, a toast says
 * what was saved, and its Undo puts back exactly the mark from before, reason included. If the
 * server says no, the mark goes back and a toast says why (DESIGN.md "Act at once, undo after").
 *
 * Each mark waits on its own answer (`mutateAsync`), so two leads marked one after the other each
 * get their toast, and an Undo still works after its row has left the page.
 */
import { toast } from 'sonner'
import { useMarkLead } from '@/api/hooks/lead-marks'
import { toastProblem } from '@/lib/problems'
import { markedWords, markOf, type Mark, type MarkedLead } from './marks-data'

/** True when the two marks are the same, so picking the one already there changes nothing. */
export function sameMark(a: Mark, b: Mark): boolean {
  return a.useful === b.useful && (a.useful !== false || a.reason === b.reason)
}

export function useMark(): (lead: MarkedLead, next: Mark) => void {
  const markLead = useMarkLead()
  return (lead, next) => {
    const before = markOf(lead)
    if (sameMark(before, next)) return
    void markLead.mutateAsync({ leadId: lead.id, ...next }).then(() => {
      toast(markedWords(lead.company, next), {
        action: {
          label: 'Undo',
          onClick: () => {
            void markLead.mutateAsync({ leadId: lead.id, ...before }).catch(toastProblem)
          },
        },
      })
    }, toastProblem)
  }
}
