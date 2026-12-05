/**
 * One research on its own page (PLAN-V29 T3-3, choices 18, 19 and 21), at `/research/{report_id}`,
 * so it can be shared. Behind the Research tick, as the list is. PLAN-V32 T3-4 reads a finished
 * report as a brief (choices 24 to 32).
 *
 * - **The header** (choice 24): the company's name, then one line: industry · staff · city ·
 *   website (a link) · "researched 2 Dec by Jo Sample". A part with no value is left out. The
 *   buttons on the right are `report-actions.tsx`: Open call prep, Add to HubSpot and Research
 *   again, with one Navy button at most.
 * - **Running:** each finding as it arrives (`running.tsx`), then the report on the same page when
 *   the research ends. The box sends you here as a research starts, and "Follow it" does too.
 * - **Done:** the brief (`report-body.tsx`): the answer, how they'd buy a fit-out, who to call,
 *   and how it was scored. "Research again" fills the box in with the company, which asks its one
 *   question with the cost before anything is spent.
 * - **Failed:** why, in the server's plain words, with "Research again" as the next step.
 * - **Not there** (404): the full Not found page. A Viewer has no "Research again".
 * - **A screen reader** hears one polite line as the research goes and as it ends, never each
 *   finding.
 *
 * When a research ends here, the lists that show it (Reports, the box's answer, Home's card) are
 * read again, so going back shows where it stands.
 */
import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Telescope } from 'lucide-react'
import { Fragment, useEffect, useId, useState, type ReactNode } from 'react'
import { useParams } from 'react-router'
import { toApiProblem } from '@/api/client'
import { researchKeys, useReport } from '@/api/hooks/research'
import type { ReportOut } from '@/api/types'
import { FeatureGuard } from '@/auth/guard'
import { BackButton } from '@/components/back-button'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { PendingDetail } from '@/components/skeletons'
import { SourceLink } from '@/components/source-link'
import { Card } from '@/components/ui/card'
import { formatShortDate, melbourneDate } from '@/lib/format'
import { websiteHref } from '@/lib/safe-href'
import { RESEARCH_PATH } from './params'
import { ReportActions } from './report-actions'
import { ReportBody } from './report-body'
import { capitalise, staffOf } from './report-brief'
import { ResearchRunning } from './running'
import type { FindingsCheck } from './use-findings'
import {
  FILLING,
  LOADING_REPORT,
  notFinishedWords,
  readyWords,
  REPORT_CRUMB,
  REPORT_LOAD_FAILED,
  RESEARCH_NAME,
  researchedOnWords,
  startedByWords,
  startedWords,
} from './words'

/**
 * The header's one line (choice 24): "Logistics · about 340 staff · Melbourne · northwind.com.au ·
 * researched 2 Dec by Jo Sample". A part with no value is left out; the website is a link, as on
 * the company page. Who researched it and when shows once, here.
 */
function headerLine(row: ReportOut, today: string): ReactNode {
  const body = row.report
  const parts: { key: string; node: ReactNode }[] = []
  const add = (key: string, text: string | null | undefined) => {
    const value = text?.trim()
    if (value) parts.push({ key, node: parts.length === 0 ? capitalise(value) : value })
  }
  add('industry', body?.industry)
  add('staff', body ? staffOf(body) : null)
  add('city', body?.city ?? row.city)
  const domain = (body?.domain ?? row.domain)?.trim()
  const website = websiteHref(domain)
  if (website) parts.push({ key: 'website', node: <SourceLink href={website} /> })
  else add('website', domain)
  if (row.status === 'done') {
    const day = formatShortDate(row.finished_at ?? row.created_at, today)
    add('researched', researchedOnWords(day, row.started_by))
  }
  if (parts.length === 0) return undefined
  return parts.map((part, index) => (
    <Fragment key={part.key}>
      {index > 0 ? ' · ' : null}
      {part.node}
    </Fragment>
  ))
}

function Failed({ row }: { row: ReportOut }) {
  const titleId = useId()
  return (
    <Card role="region" aria-labelledby={titleId} className="gap-2 px-6">
      <h2
        id={titleId}
        className="flex items-start gap-2 text-section font-semibold text-balance text-foreground"
      >
        <CircleAlert aria-hidden="true" className="mt-1 size-5 shrink-0 text-destructive" />
        {notFinishedWords(row.company)}
      </h2>
      {row.error ? <p className="max-w-prose text-ui text-foreground">{row.error}</p> : null}
      <p className="text-caption text-muted-foreground">{startedByWords(row)}</p>
    </Card>
  )
}

/** The one line a screen reader hears: as a research goes, and as it ends while watched. */
function saidOf(row: ReportOut | undefined, ended: boolean): string {
  if (!row) return ''
  if (row.status === 'running') return startedWords(row.company)
  if (!ended) return ''
  return row.status === 'done' ? readyWords(row.company) : notFinishedWords(row.company)
}

function ReportContent() {
  const { reportId = '' } = useParams()
  const report = useReport(reportId)
  const client = useQueryClient()
  const row = report.data

  // The report this page saw running, so its end is said, and the lists that show it are read
  // again (set while rendering, not in an effect).
  const [watched, setWatched] = useState<string | null>(null)
  if (row?.status === 'running' && watched !== row.id) setWatched(row.id)
  const ended = row !== undefined && watched === row.id && row.status !== 'running'
  useEffect(() => {
    if (!ended) return
    void client.invalidateQueries({ queryKey: researchKeys.lists() })
    void client.invalidateQueries({ queryKey: researchKeys.currents() })
  }, [ended, client])
  const said = saidOf(row, ended)

  const check = async (): Promise<FindingsCheck> => {
    const result = await report.refetch()
    if (result.error) {
      const problem = toApiProblem(result.error)
      const permanent = problem.status >= 400 && problem.status < 500 && problem.status !== 429
      return permanent ? 'lost' : 'running'
    }
    return result.data?.status === 'running' ? 'running' : 'over'
  }

  if (report.error && !row) {
    return (
      <>
        <BackButton fallbackTo={RESEARCH_PATH} fallbackLabel={RESEARCH_NAME} />
        <PageHeader title={REPORT_CRUMB} />
        <ErrorState
          error={report.error}
          context={REPORT_LOAD_FAILED}
          onRetry={() => void report.refetch()}
        />
      </>
    )
  }
  if (!row) {
    return (
      <>
        <BackButton fallbackTo={RESEARCH_PATH} fallbackLabel={RESEARCH_NAME} />
        <PendingDetail label={LOADING_REPORT} />
      </>
    )
  }

  return (
    <>
      <BackButton fallbackTo={RESEARCH_PATH} fallbackLabel={RESEARCH_NAME} />
      <PageHeader
        icon={Telescope}
        tone="companies"
        title={row.company}
        description={headerLine(row, melbourneDate())}
        actions={<ReportActions row={row} />}
      />
      <p role="status" className="sr-only">
        {said}
      </p>
      {row.status === 'running' ? (
        <ResearchRunning row={row} check={check} />
      ) : row.status === 'failed' ? (
        <Failed row={row} />
      ) : row.report ? (
        <ReportBody row={row} body={row.report} />
      ) : (
        <p className="text-ui text-muted-foreground">{FILLING}</p>
      )}
    </>
  )
}

export default function ReportPage() {
  return (
    <FeatureGuard feature="companies.research" page={RESEARCH_NAME}>
      <ReportContent />
    </FeatureGuard>
  )
}
