/**
 * The warnings above the strip (PLAN-V34 T4-2, choice 25), each only when it applies, as the
 * quick view had them: the exclusion with its evidence and Override (one quiet line once someone
 * overrode it), Facts missing, Rejected with its reason and note, and Verify before outreach for a
 * Tier A lead with low confidence.
 */
import { TriangleAlert } from 'lucide-react'
import type { LeadDetail } from '@/api/types'
import { ExclusionNotice } from './headline'
import { needsVerifying } from './v16-words'
import { rejectReasonLabel } from '../../reject-reasons-data'

export function Warnings({ lead }: { lead: LeadDetail }) {
  const rejected = lead.status === 'rejected' && lead.reject_reason
  const verify = needsVerifying(lead)
  if (!lead.excluded && !lead.form_failed && !rejected && !verify) {
    return null
  }
  return (
    <div data-slot="warnings" className="flex flex-col gap-3">
      <ExclusionNotice lead={lead} />
      {lead.form_failed ? (
        <p role="status" className="max-w-prose rounded-md border border-destructive px-3 py-2">
          <span className="font-semibold">Facts missing.</span> Claude couldn&apos;t fill in the
          answer form, so every fact below is unknown, although the search found notes. Re-check
          this lead.
        </p>
      ) : null}
      {rejected ? (
        <p className="text-ui text-muted-foreground">
          Rejected: {rejectReasonLabel(lead.reject_reason)}
          {lead.reject_note ? `. ${lead.reject_note}` : ''}
        </p>
      ) : null}
      {verify ? (
        <p
          role="status"
          className="flex max-w-prose items-start gap-2 rounded-md border border-review bg-review-soft px-3 py-2 text-ui text-review-ink"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-semibold">Verify before outreach.</span> A Tier A lead with low
            confidence: check its key facts by hand first.
          </span>
        </p>
      ) : null}
    </div>
  )
}
