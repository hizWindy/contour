/**
 * The lead's header (PLAN-V34 T4-2, choice 25). Under the company's name: one line with its
 * industry, its city and the day it was found ("Professional services · Perth · Found 6 Dec 2026"),
 * then the badges: the result with the Profile's stage, the status, where it came from, where it
 * stands in HubSpot, Test set, and Deleted. The lead page puts them in its title band, and Results'
 * side panel under its title.
 *
 * A lead a Reset made a test lead says when instead of Test set: "Reset 6 Dec" (PLAN-V34 choice 1).
 * A deleted lead's card still opens by its id, with a quiet "Deleted" (choice 8). Both are Results'
 * own marks, each with its icon (`reset-delete/lead-marks.tsx`).
 */
import type { LeadDetail } from '@/api/types'
import { HubSpotBadge } from '@/components/hubspot-badge'
import { ResultBadge } from '@/components/result-badge'
import { SourceMark } from '@/components/source-mark'
import { StatusBadge } from '@/components/status-badge'
import { quietLabel } from '@/lib/labels'
import { DeletedMark, TestLeadMark } from '../../reset-delete/lead-marks'

/** The badges, for a row that wraps: the header's or the side panel's. */
export function LeadBadges({ lead }: { lead: LeadDetail }) {
  const hubspot = lead.hubspot
  return (
    <>
      <span className="inline-flex items-center gap-2">
        <ResultBadge result={lead.result} />
        {lead.stage ? <span className="text-ui text-muted-foreground">{lead.stage}</span> : null}
      </span>
      <StatusBadge status={lead.status} />
      <SourceMark origin={lead.origin} className="text-ui" />
      <HubSpotBadge
        status={hubspot.status}
        label={hubspot.status === 'quiet' ? quietLabel(hubspot.last_activity) : undefined}
      />
      <TestLeadMark isTest={lead.is_test} resetAt={lead.reset_at} withDay />
      {lead.deleted_at ? <DeletedMark /> : null}
    </>
  )
}
