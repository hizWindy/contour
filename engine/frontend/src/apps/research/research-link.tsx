/**
 * Research's line on other pages (PLAN-V29 T3-4, choice 20): "Research: 3 days ago · Open" while
 * the company's current report is fresh, else "Research this company", which opens the Research
 * tab's box with the company filled in (it asks its one question with the cost there, before
 * anything is spent).
 *
 * - **The company page and the call prep panel** (`ResearchLink`) ask `GET /research/current`:
 *   free, with no Claude request. A HubSpot company asks by its HubSpot id, so both pages share one
 *   answer; a company the Lead Finder found asks by its name, city and website.
 * - **The lead card** (`LeadReportLink`) asks for the report made from that card (`lead_id`), and
 *   shows nothing when it has none.
 * - **Only for people with the Research tick:** anyone else sees nothing, and nothing is asked
 *   (the server would answer 403).
 * - **Quiet:** a link in a line of text, never a Navy button, so the page's own next step keeps it.
 *   While it loads, it keeps one line's room, so nothing jumps. A read that fails shows nothing:
 *   the Research tab says what we have.
 */
import { useQuery } from '@tanstack/react-query'
import { Telescope } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { currentReportQueryOptions, reportsQueryOptions } from '@/api/hooks/research'
import type { ReportRow } from '@/api/types'
import { useCan } from '@/auth/can'
import { PendingText } from '@/components/skeletons'
import { cn } from '@/lib/utils'
import {
  CHECKING_RESEARCH,
  OPEN,
  OPEN_REPORT_LABEL,
  RESEARCH_THIS,
  researchedWords,
} from './link-words'
import { currentAskOf, reportPath, researchThisHref, type ResearchCompany } from './params'

const LINK = 'rounded-sm text-link underline-offset-4 hover:underline'

/** The line itself: the icon, then the words and the link. */
function Line({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      data-slot="research-link"
      className={cn('flex min-w-0 items-center gap-2 text-ui text-foreground', className)}
    >
      <Telescope aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

/** "Research: 3 days ago · Open". */
function Researched({ report }: { report: Pick<ReportRow, 'id' | 'finished_at' | 'created_at'> }) {
  return (
    <>
      {researchedWords(report)}
      <span aria-hidden="true" className="text-muted-foreground">
        {' · '}
      </span>
      {/* "Open" on screen; the whole of it for a screen reader, as Home's "Open" links do. */}
      <Link to={reportPath(report.id)} aria-label={OPEN_REPORT_LABEL} className={LINK}>
        {OPEN}
      </Link>
    </>
  )
}

/** The company page's and the call prep panel's line (see the module text). */
export function ResearchLink({
  company,
  className,
}: {
  /** Null while the company isn't known yet. */
  company: ResearchCompany | null
  className?: string
}) {
  const can = useCan('companies.research')
  const ask = can && company && company.name.trim() !== '' ? currentAskOf(company) : null
  const current = useQuery({ ...currentReportQueryOptions(ask ?? {}), enabled: ask !== null })
  if (ask === null || company === null) return null
  if (current.isPending) {
    return (
      <Line className={className}>
        <PendingText label={CHECKING_RESEARCH} className="w-48" />
      </Line>
    )
  }
  if (current.isError) return null
  const { report, fresh } = current.data
  return (
    <Line className={className}>
      {report && fresh ? (
        <Researched report={report} />
      ) : (
        <Link to={researchThisHref(company)} className={LINK}>
          {RESEARCH_THIS}
        </Link>
      )}
    </Line>
  )
}

/** The lead card's link to the report made from it, if there is one (see the module text). */
export function LeadReportLink({ leadId, className }: { leadId: string; className?: string }) {
  const can = useCan('companies.research')
  const query = { lead_id: leadId, limit: 1 }
  const reports = useQuery({ ...reportsQueryOptions(query), enabled: can && leadId !== '' })
  const report = reports.data?.items[0]
  if (!can || !report) return null
  return (
    <Line className={className}>
      <Researched report={report} />
    </Line>
  )
}
