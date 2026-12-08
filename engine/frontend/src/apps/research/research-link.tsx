/**
 * Research's button on other pages (PLAN-V29 T3-4, choice 20; one clear button since PLAN-V36
 * T4-1, choice 15), the same everywhere it shows: at the top of the company view by the company's
 * name (the company dialog and the full company page, through `CompanyActions`), under call prep's
 * quick look, and on the lead card's HubSpot and research tab. It is sized to its place (`size`).
 *
 * - **A fresh report:** "Research: 3 days ago · Open" opens it, with "Research again" beside it,
 *   which opens the Research tab's box asking for a new research (`againHref`), as the box does.
 * - **Else** "Research this company", which opens the box with the company filled in (it asks its
 *   one question with the cost there, before anything is spent).
 * - **Who:** only people with the Research tick see it; anyone else sees nothing, and nothing is
 *   asked (the server would answer 403). A Viewer can't start one, so sees only a report's Open,
 *   fresh or not, and nothing when there is none (decided in the lane, TBC).
 * - **The company view and call prep** (`ResearchButton`) ask `GET /research/current`: free, with
 *   no Claude request. A HubSpot company asks by its HubSpot id, so both share one answer; a
 *   company the Lead Finder found asks by its name, city and website.
 * - **The lead card** (`LeadResearchButton`) asks for the report made from that card (`lead_id`).
 *   One going now opens too, to follow it. With none, or none fresh, it asks for the company's
 *   current report as the company view does (PLAN-V36 T4-4), with the card's name, city and
 *   website, or its HubSpot company when the card is linked to one: a report made from the box,
 *   the Assistant or another card opens. With none of those either, "Research this company".
 * - **Outlined,** never Navy, so the page's own next step keeps the Navy. While it loads it keeps a
 *   button's room, so nothing jumps. A read that fails shows nothing: the Research tab says what we
 *   have.
 */
import { useQuery } from '@tanstack/react-query'
import { RotateCw, Telescope } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { currentReportQueryOptions, reportsQueryOptions } from '@/api/hooks/research'
import type { LeadDetail, ReportRow } from '@/api/types'
import { useCan, useCanWrite } from '@/auth/can'
import { PendingText } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { IN_HUBSPOT_STATUSES } from '@/lib/labels'
import { cn } from '@/lib/utils'
import {
  CHECKING_RESEARCH,
  OPEN,
  OPEN_REPORT_LABEL,
  RESEARCH_AGAIN,
  RESEARCH_THIS,
  researchedWords,
} from './link-words'
import {
  againHref,
  currentAskOf,
  reportPath,
  researchThisHref,
  type ResearchCompany,
} from './params'

type Size = 'sm' | 'default'

interface Placed {
  /** The button's size, to suit its place: `sm` beside a header's other buttons. */
  size?: Size
  className?: string
}

/** The buttons' row: one button, or a fresh report's two. */
function Row({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div data-slot="research-button" className={cn('flex flex-wrap items-center gap-2', className)}>
      {children}
    </div>
  )
}

/** A button's room while the answer comes, with what it is doing for a screen reader. */
function Checking({ size = 'sm', className }: Placed) {
  return (
    <Row className={className}>
      <PendingText
        label={CHECKING_RESEARCH}
        className={cn('w-44 rounded-lg', size === 'sm' ? 'h-8' : 'h-9', 'touch:h-11')}
      />
    </Row>
  )
}

type Researched = Pick<
  ReportRow,
  'id' | 'finished_at' | 'created_at' | 'company' | 'city' | 'domain' | 'hubspot_id'
>

/** "Research: 3 days ago · Open", with "Research again" beside it when `again`. */
function Opens({
  report,
  again,
  size,
  className,
}: Placed & { report: Researched; again: boolean }) {
  return (
    <Row className={className}>
      <Button asChild variant="outline" size={size}>
        <Link to={reportPath(report.id)}>
          <Telescope aria-hidden="true" />
          {/* One run of text, so its spaces stay. "Open" on screen, and the whole of it for a
              screen reader ("... Open the research report"), as Home's "Open" links do. */}
          <span>
            {researchedWords(report)}{' '}
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>{' '}
            {OPEN} <span className="sr-only">{OPEN_REPORT_LABEL.slice(OPEN.length).trim()}</span>
          </span>
        </Link>
      </Button>
      {again ? (
        <Button asChild variant="ghost" size={size}>
          <Link to={againHref(report)}>
            <RotateCw aria-hidden="true" />
            {RESEARCH_AGAIN}
          </Link>
        </Button>
      ) : null}
    </Row>
  )
}

/** "Research this company": the box, filled in with the company. */
function Starts({ company, size, className }: Placed & { company: ResearchCompany }) {
  return (
    <Row className={className}>
      <Button asChild variant="outline" size={size}>
        <Link to={researchThisHref(company)}>
          <Telescope aria-hidden="true" />
          {RESEARCH_THIS}
        </Link>
      </Button>
    </Row>
  )
}

/** The company view's and the call prep panel's button (see the module text). */
export function ResearchButton({
  company,
  again = true,
  size = 'sm',
  className,
}: Placed & {
  /** Null while the company isn't known yet. */
  company: ResearchCompany | null
  /**
   * False where the place has its own "Research again" that does something else: call prep's
   * makes call prep again, so its panel leaves this one out.
   */
  again?: boolean
}) {
  const can = useCan('companies.research')
  const canStart = useCanWrite('companies.research')
  const ask = can && company && company.name.trim() !== '' ? currentAskOf(company) : null
  const current = useQuery({ ...currentReportQueryOptions(ask ?? {}), enabled: ask !== null })
  if (ask === null || company === null) return null
  if (current.isPending) return <Checking size={size} className={className} />
  if (current.isError) return null
  const { report, fresh } = current.data
  if (report && (fresh || !canStart)) {
    return <Opens report={report} again={again && canStart} size={size} className={className} />
  }
  return canStart ? <Starts company={company} size={size} className={className} /> : null
}

/** The company a lead card is about, as Research knows companies. */
function researchCompanyOfLead(
  lead: Pick<LeadDetail, 'id' | 'company' | 'hubspot' | 'facts'>,
): ResearchCompany {
  const { hubspot, facts } = lead
  // Linked to a HubSpot company (a quiet one too): the box picks it, as from the company page.
  const linked = IN_HUBSPOT_STATUSES.includes(hubspot.status) || hubspot.status === 'quiet'
  return {
    key: linked && hubspot.hubspot_id ? hubspot.hubspot_id : `lead:${lead.id}`,
    name: lead.company,
    city: facts.city.value,
    domain: facts.website.value,
  }
}

/** The lead card's button (see the module text). */
export function LeadResearchButton({
  lead,
  size = 'sm',
  className,
}: Placed & { lead: Pick<LeadDetail, 'id' | 'company' | 'hubspot' | 'facts'> }) {
  const can = useCan('companies.research')
  const canStart = useCanWrite('companies.research')
  const query = { lead_id: lead.id, limit: 1 }
  const reports = useQuery({ ...reportsQueryOptions(query), enabled: can && lead.id !== '' })
  if (!can) return null
  if (reports.isPending) return <Checking size={size} className={className} />
  if (reports.isError) return null
  const found = reports.data.items[0]
  const report = found && found.status !== 'failed' ? found : undefined
  if (report && (report.status === 'running' || report.fresh || !canStart)) {
    // A research going now opens to follow it; Research again would only give it back.
    const again = canStart && report.status === 'done'
    return <Opens report={report} again={again} size={size} className={className} />
  }
  // None from this card, or an older one: the company's current report, wherever it was made.
  return (
    <ResearchButton company={researchCompanyOfLead(lead)} size={size} className={className} />
  )
}
