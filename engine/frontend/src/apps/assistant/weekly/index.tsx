/**
 * The weekly report (PLAN-V35 T5-2, choice 33), at /assistant/weekly-report: a person's week in
 * code's four numbers and three answers, which AI drafts and the person checks, edits and sends.
 * Reading it is free: only "Draft it now" asks Claude, once, on the server.
 *
 * - **The page:** the report of one week (`report.tsx`), and beside it "Your weeks"
 *   (`weeks-list.tsx`), under it on a phone. Today's item and Monday's email link here.
 * - **The week on screen** is the one in the address (`?week=`), else last week's while its report
 *   isn't sent, else this week (`pickWeek`, the server's `opens_on`). It is picked once a visit: a
 *   report that is sent stays on screen, and the page never moves to another week by itself.
 * - **Open in two tabs, or on a phone too** (PLAN-V41 T3-9): my weeks are read again when this
 *   window gets the focus back, and when another tab here has saved an answer. Leaving a tab saves
 *   its words at the same moment as this one reads, so the read alone could miss them.
 * - **Not on the list** (the weekly report is switched off for this person, or they have no
 *   HubSpot user): the server's own sentence says why. Reports they already have still show.
 * - **Every state:** a still skeleton at the real size after 200ms, the error in plain words with
 *   Try again, and "Not open to you" without the Call logs tick.
 */
import { FilePenLine } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useWeeklyReports, WEEKS_MOST, WEEKS_PAGE } from '@/api/hooks/weekly-reports'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { WEEKLY_REPORT, WEEKLY_REPORT_PURPOSE } from '../words'
import { onSavedElsewhere } from './kept'
import { NoReport, Report } from './report'
import { askedWeek, pickWeek, WEEK_PARAM, weeksOf } from './rules'
import { WeeksList } from './weeks-list'
import { LOADING_REPORT, NOT_FOR_YOU, REPORT_FAILED } from './words'

const LAYOUT = 'grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'

/** The page's still shape while its first read is on its way. */
function ReportPending() {
  return (
    <Pending label={LOADING_REPORT}>
      <div className={LAYOUT}>
        <div className="flex flex-col gap-6 rounded-lg border bg-card p-4 sm:p-6">
          <Skeleton className="h-6 w-1/2" />
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-12" />
            ))}
          </div>
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex flex-col gap-2">
              <Skeleton className="h-5 w-2/5" />
              <Skeleton className="h-24" />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-5 w-24" />
          <div className="rounded-lg border bg-card p-4">
            <SkeletonLines count={4} />
          </div>
        </div>
      </div>
    </Pending>
  )
}

function WeeklyReportBody() {
  const [params] = useSearchParams()
  const [limit, setLimit] = useState(WEEKS_PAGE)
  const list = useWeeklyReports(limit)
  // The week picked when the address names none: once a visit, so a send never moves the page.
  const [pinned, setPinned] = useState<string | null>(null)
  // A week whose draft a button on this page started: its report's title takes the focus.
  const [started, setStarted] = useState<string | null>(null)

  const { data, refetch } = list
  useEffect(
    () =>
      onSavedElsewhere(() => {
        // A tab out of sight reads when it is opened again. A read on its way started too early.
        if (document.visibilityState === 'visible') void refetch()
      }),
    [refetch],
  )

  if (list.error && !data) {
    return (
      <ErrorState error={list.error} context={REPORT_FAILED} onRetry={() => void list.refetch()} />
    )
  }
  if (!data) return <ReportPending />

  const entries = weeksOf(data)
  const asked = askedWeek(params.get(WEEK_PARAM))
  const more = data.total > data.reports.length
  // A week the address asks for that isn't read yet: the whole year is read, once.
  const beyond = asked !== null && !entries.some((entry) => entry.start === asked) && more
  if (beyond && limit < WEEKS_MOST) setLimit(WEEKS_MOST)
  if (beyond && list.isPlaceholderData) return <ReportPending />

  const entry = pickWeek(entries, asked ?? pinned, data.opens_on)
  if (entry && asked === null && pinned !== entry.start) setPinned(entry.start)

  const notice = data.gets_report ? null : (
    <EmptyState title={NOT_FOR_YOU} description={data.why_not?.trim() || undefined} />
  )
  if (!entry) return notice

  return (
    <div className="flex flex-col gap-6">
      {notice}
      <div className={LAYOUT}>
        {entry.report ? (
          <Report
            // A week's own boxes: another week starts afresh.
            key={entry.report.id}
            entry={{ ...entry, report: entry.report }}
            data={data}
            focusTitle={started === entry.start}
          />
        ) : (
          <NoReport key={entry.start} entry={entry} data={data} onStarted={setStarted} />
        )}
        <WeeksList
          entries={entries}
          picked={entry.start}
          data={data}
          loadingMore={list.isPlaceholderData}
          onMore={() => {
            setLimit((now) => Math.min(now + WEEKS_PAGE, WEEKS_MOST))
          }}
        />
      </div>
    </div>
  )
}

export default function WeeklyReportPage() {
  return (
    <FeatureGuard feature="companies.call_logs" page={WEEKLY_REPORT}>
      <PageHeader
        icon={FilePenLine}
        tone="companies"
        title={WEEKLY_REPORT}
        description={WEEKLY_REPORT_PURPOSE}
      />
      <WeeklyReportBody />
    </FeatureGuard>
  )
}
