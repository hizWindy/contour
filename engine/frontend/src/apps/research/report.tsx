/**
 * One research on its own page (PLAN-V29 T3-3, choices 18, 19 and 21), at `/research/{report_id}`,
 * so it can be shared. Behind the Research tick, as the list is.
 *
 * - **Running:** each finding as it arrives (`running.tsx`), then the report on the same page when
 *   the research ends. The box sends you here as a research starts, and "Follow it" does too.
 * - **Done:** the report (`report-body.tsx`). "Research again" fills the box in with the company,
 *   which asks its one question with the cost before anything is spent: a quiet button while the
 *   report is fresh (it opened at once, choice 19), the Navy one once it is older.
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
import { useEffect, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { toApiProblem } from '@/api/client'
import { researchKeys, useReport } from '@/api/hooks/research'
import type { ReportOut } from '@/api/types'
import { useCanWrite } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { BackButton } from '@/components/back-button'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { PendingDetail } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { againHref, RESEARCH_PATH } from './params'
import { ReportBody } from './report-body'
import { ResearchRunning } from './running'
import type { FindingsCheck } from './use-findings'
import {
  FILLING,
  LOADING_REPORT,
  notFinishedWords,
  readyWords,
  REPORT_CRUMB,
  REPORT_LOAD_FAILED,
  RESEARCH_AGAIN,
  RESEARCH_NAME,
  startedByWords,
  startedWords,
} from './words'

/** Where it is: the city and the website, as the research knows them. */
function placeOf(row: ReportOut): string | undefined {
  const body = row.report
  const parts = [body?.city ?? row.city, body?.domain ?? row.domain, body?.industry]
  const line = parts.filter(Boolean).join(' · ')
  return line || undefined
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
  const canWrite = useCanWrite('companies.research')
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

  // "Research again" is the next step once the report is older, or failed (TBC at the look).
  const againIsMain = row.status === 'failed' || (row.status === 'done' && !row.fresh)
  const again =
    canWrite && row.status !== 'running' ? (
      <Button asChild variant={againIsMain ? 'default' : 'outline'}>
        <Link to={againHref(row)}>{RESEARCH_AGAIN}</Link>
      </Button>
    ) : undefined

  return (
    <>
      <BackButton fallbackTo={RESEARCH_PATH} fallbackLabel={RESEARCH_NAME} />
      <PageHeader
        icon={Telescope}
        tone="companies"
        title={row.company}
        description={placeOf(row)}
        actions={again}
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
