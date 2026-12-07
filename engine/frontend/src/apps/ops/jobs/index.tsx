/**
 * The Jobs page, Ops' one page (PLAN-V35 T4-3): every job after its deal is won.
 *
 * Top to bottom:
 * - **The title, and the two ways a job gets in by hand:** "Add a job" (the page's one Navy
 *   button) and "Load the old tool's jobs". Only for someone who may change jobs.
 * - **This week:** handovers due, late jobs and variations waiting (`week.tsx`).
 * - **The filters, then the list** (`filters.tsx`, `list.tsx`).
 * - **A job's panel** opens beside the list, at `?job=<id>` (`panel.tsx`).
 *
 * Rules:
 * - **The address holds the page:** every filter, the order, the page number, the open job and
 *   "Add a job" (`?add=1`, as Ctrl+K opens it). A filter replaces the address in place; opening a
 *   job adds a step, so Back closes its panel.
 * - **Loading keeps its room:** the box and the list show their still shapes until both have
 *   answered once, so they arrive together. A box that can't be read never holds the list back.
 * - **Empty has two meanings, and says which:** no jobs at all (what a job is, and how to add
 *   one), or none for these filters (with "Clear filters").
 * - **A page past the last one** (a link kept from when there were more jobs) goes to the last.
 * - **A Viewer reads only:** no "Add a job", no file load, and no change buttons in the panel.
 * - **Without the Ops tick** the page says it isn't open to this person, and asks nothing.
 */
import { HardHat, Plus, Upload } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useJobManagers, useJobs, useJobStages, useThisWeek, type Job } from '@/api/hooks/ops'
import { useCan, useCanWrite, useIsAdmin } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { Pending } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { melbourneDate } from '@/lib/format'
import { JobFilters } from './filters'
import { JobList, JobRowsShape } from './list'
import {
  cleared,
  isFiltered,
  jobsHref,
  listQuery,
  PAGE_SIZE,
  readJobs,
  writeJobs,
  type JobsState,
} from './params'
import { JobPanel } from './panel'
import { ThisWeekBox, ThisWeekShape } from './week'
import {
  ADD_A_JOB,
  CLEAR_FILTERS,
  countWords,
  JOB_ADDED,
  JOBS,
  JOBS_DESCRIPTION,
  JOBS_FAILED,
  LOAD_FILE,
  LOADING_JOBS,
  NO_JOBS,
  NO_JOBS_NEXT,
  NO_JOBS_NEXT_READ,
  NO_MATCH,
  NO_MATCH_NEXT,
  OPS_NAME,
} from './words'

// Each dialog's code loads when it is first opened: most visits open neither.
const loadAddJob = () => import('./add-job')
const loadCsv = () => import('./csv')
const AddJobDialog = lazy(loadAddJob)
const CsvDialog = lazy(loadCsv)

function Empty({
  filtered,
  canWrite,
  onClear,
  onAdd,
}: {
  filtered: boolean
  canWrite: boolean
  onClear: () => void
  onAdd: () => void
}) {
  if (filtered) {
    return (
      <EmptyState
        title={NO_MATCH}
        description={NO_MATCH_NEXT}
        action={
          <Button type="button" variant="outline" className="touch:h-11" onClick={onClear}>
            {CLEAR_FILTERS}
          </Button>
        }
      />
    )
  }
  return (
    <EmptyState
      icon={HardHat}
      title={NO_JOBS}
      description={canWrite ? NO_JOBS_NEXT : NO_JOBS_NEXT_READ}
      action={
        canWrite ? (
          <Button type="button" variant="outline" className="touch:h-11" onClick={onAdd}>
            <Plus aria-hidden="true" />
            {ADD_A_JOB}
          </Button>
        ) : undefined
      }
    />
  )
}

function JobsContent() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const state = readJobs(params)
  const admin = useIsAdmin()
  const canWrite = useCanWrite('ops.jobs')
  const stages = useJobStages()
  const managers = useJobManagers()
  const jobs = useJobs(listQuery(state, admin))
  const week = useThisWeek()
  const today = melbourneDate()
  const [csvOpen, setCsvOpen] = useState(false)
  // A dialog stays drawn once opened, so it can close with its own motion.
  const [addSeen, setAddSeen] = useState(false)
  const [csvSeen, setCsvSeen] = useState(false)

  const go = (next: JobsState): void => {
    setParams(writeJobs(next), { replace: true, preventScrollReset: true })
  }
  const hrefOf = (jobId: string): string => jobsHref({ ...state, add: false, job: jobId })
  const openJob = (jobId: string): void => {
    if (jobId !== state.job) void navigate(hrefOf(jobId), { preventScrollReset: true })
  }
  const closeJob = (): void => {
    go({ ...state, job: null })
  }

  // A page past the last one: the last page that has jobs.
  const total = jobs.data?.total
  const shownRows = jobs.data?.items.length
  const pastTheEnd =
    total !== undefined && total > 0 && shownRows === 0 && state.page > 0 && !jobs.isPlaceholderData
  useEffect(() => {
    if (pastTheEnd && total !== undefined) {
      setParams(writeJobs({ ...readJobs(params), page: Math.ceil(total / PAGE_SIZE) - 1 }), {
        replace: true,
        preventScrollReset: true,
      })
    }
  }, [pastTheEnd, total, params, setParams])

  const adding = state.add && canWrite
  const openAdd = (): void => {
    setAddSeen(true)
    go({ ...state, add: true })
  }
  const onAdded = (job: Job): void => {
    toast(JOB_ADDED)
    // The new job's panel takes the form's place.
    go({ ...state, add: false, job: job.id })
  }

  const start = jobs.data?.items.find((job) => job.id === state.job) ?? null
  // The job whose panel was open last: by the time the panel has closed, the address has already
  // lost `?job=`, and the focus still goes back to that job's row.
  const lastJob = useRef<string | null>(null)
  useEffect(() => {
    if (state.job) lastJob.current = state.job
  }, [state.job])
  const focusBack = (): boolean => {
    const jobId = state.job ?? lastJob.current
    if (!jobId) return false
    const link = document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(jobId)}"] a`)
    link?.focus()
    return link !== null
  }

  // Both first reads arrive together. A box that failed doesn't hold the list.
  const firstLoad = (jobs.isPending && !jobs.error) || week.isPending
  const page = pastTheEnd ? undefined : jobs.data

  return (
    <>
      <PageHeader
        icon={HardHat}
        title={JOBS}
        description={JOBS_DESCRIPTION}
        actions={
          canWrite ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="touch:h-11"
                onPointerEnter={() => void loadCsv()}
                onFocus={() => void loadCsv()}
                onClick={() => {
                  setCsvSeen(true)
                  setCsvOpen(true)
                }}
              >
                <Upload aria-hidden="true" />
                {LOAD_FILE}
              </Button>
              <Button
                type="button"
                className="touch:h-11"
                onPointerEnter={() => void loadAddJob()}
                onFocus={() => void loadAddJob()}
                onClick={openAdd}
              >
                <Plus aria-hidden="true" />
                {ADD_A_JOB}
              </Button>
            </>
          ) : undefined
        }
      />
      {firstLoad ? (
        <Pending label={LOADING_JOBS} className="flex flex-col gap-6">
          <div className="flex flex-col gap-6">
            <ThisWeekShape />
            <JobRowsShape />
          </div>
        </Pending>
      ) : (
        <>
          <ThisWeekBox
            week={week.data}
            failed={week.isError}
            hrefOf={hrefOf}
            listHref={(filters) =>
              jobsHref({ ...filters, sort: state.sort, deleted: state.deleted })
            }
          />
          <section aria-label={`${OPS_NAME}: ${JOBS}`} className="flex flex-col gap-3">
            <JobFilters
              state={state}
              onChange={go}
              stages={stages.data}
              managers={managers.data}
              admin={admin}
            />
            {jobs.error && !jobs.data ? (
              <ErrorState
                error={jobs.error}
                context={JOBS_FAILED}
                onRetry={() => void jobs.refetch()}
              />
            ) : (
              <>
                {page ? (
                  <p className="sr-only" role="status">
                    {countWords(page.total)}
                  </p>
                ) : null}
                <JobList
                  page={page}
                  today={today}
                  pageIndex={state.page}
                  onPageChange={(index) => {
                    go({ ...state, page: index })
                  }}
                  hrefOf={hrefOf}
                  onOpen={openJob}
                  openId={state.job}
                  loading={jobs.isFetching}
                  empty={
                    <Empty
                      filtered={isFiltered(state)}
                      canWrite={canWrite}
                      onClear={() => {
                        go(cleared(state))
                      }}
                      onAdd={openAdd}
                    />
                  }
                />
              </>
            )}
          </section>
        </>
      )}
      <JobPanel
        jobId={state.job}
        start={start}
        stages={stages.data}
        managers={managers.data}
        today={today}
        canWrite={canWrite}
        admin={admin}
        onClose={closeJob}
        focusBack={focusBack}
      />
      {canWrite && (addSeen || adding) ? (
        <Suspense fallback={null}>
          <AddJobDialog
            open={adding}
            onOpenChange={(open) => {
              if (!open) go({ ...state, add: false })
            }}
            stages={stages.data}
            managers={managers.data}
            onAdded={onAdded}
          />
        </Suspense>
      ) : null}
      {canWrite && csvSeen ? (
        <Suspense fallback={null}>
          <CsvDialog open={csvOpen} onOpenChange={setCsvOpen} />
        </Suspense>
      ) : null}
    </>
  )
}

export default function JobsPage() {
  // Until the sign-in is known, nothing is asked: someone without the tick never sends a request.
  const can = useCan('ops.jobs')
  return (
    <FeatureGuard feature="ops.jobs" page={OPS_NAME}>
      {can ? <JobsContent /> : null}
    </FeatureGuard>
  )
}
