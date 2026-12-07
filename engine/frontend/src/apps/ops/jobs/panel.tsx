/**
 * One job's panel, at `?job=<id>` (PLAN-V35 T4-3): a side panel from the right on a laptop (576px,
 * as call prep's and a task's), and a sheet from the bottom on a phone (DESIGN.md "List and
 * detail"). Reporting's links, Today's items, a deal's page and "Hand over to Ops" all open it.
 *
 * Top to bottom, the action first:
 * - **Its state in words:** the stage, "Late 5 days", "Over budget", "On time".
 * - **The stage move,** the panel's one Navy button (`stage.tsx`).
 * - **Dates, Money, Variations, Details, History** (`sections.tsx`, `variations.tsx`).
 * - **Delete the job,** last and quiet.
 *
 * Rules:
 * - **Someone else changed the job first** (409 `job_changed`): the change is not saved, the panel
 *   reads the job again and says so in plain words, until the person says "Got it" or saves. A
 *   delete goes the same way: the job is not deleted, and the person sees what changed first.
 * - **A Viewer, or anyone looking at a deleted job, reads only:** no Edit, no stage move, no
 *   decide buttons, and one quiet line that says why.
 * - **Delete:** an Admin deletes at once, with Undo (they can restore). Anyone else is asked
 *   first, as only an Admin can bring a job back: that delete can't be undone by them.
 * - **A deleted job** (an Admin's "Show deleted") says so, and has one button: Restore.
 * - **On a laptop the list stays usable beside it:** it doesn't block the page, so a click on
 *   another row shows that job. Esc or Close shuts it.
 * - **Every state:** what the list already shows of the job at once (`start`), the rest as a still
 *   skeleton after 200ms, a job that is gone in plain words, and a failed read with Try again.
 */
import { CircleAlert, HardHat, Lock, Trash2, Undo2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import {
  useDeleteJob,
  useJob,
  useRestoreJob,
  type Job,
  type JobPerson,
  type JobRow,
  type JobStage,
  type JobStageOut,
} from '@/api/hooks/ops'
import { BottomSheet } from '@/components/bottom-sheet'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { toastProblem } from '@/lib/problems'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { DeletedMark, LateMark, OverBudgetMark } from './marks'
import { useSaveProblem } from './save-problem'
import { DatesSection, DetailsSection, HistorySection, MoneySection } from './sections'
import { StageMoves } from './stage'
import { VariationsSection } from './variations'
import {
  CANCEL,
  CHANGED_NEXT,
  CHANGED_TITLE,
  DELETE,
  DELETE_ASK,
  DELETE_ASK_TITLE,
  DELETE_JOB,
  DELETED_NOTE,
  DISMISS,
  JOB_DELETED,
  JOB_FAILED,
  JOB_GONE,
  JOB_GONE_NEXT,
  JOB_RESTORED,
  LOADING_JOB,
  NO_SITE,
  ON_TIME,
  READ_ONLY,
  RESTORE_JOB,
  STAGE_WORDS,
  UNDO,
} from './words'

/** 576px from a tablet up, as call prep's panel and a task's (DESIGN.md "List and detail"). */
const SIDE_PANEL =
  'w-full max-w-full gap-0 p-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-open:duration-(--duration-smooth) data-open:ease-(--spring-smooth) data-closed:duration-(--duration-exit)'

function Notice({
  icon,
  title,
  children,
  action,
  alert = false,
}: {
  icon: ReactNode
  title?: string
  children: ReactNode
  action?: ReactNode
  alert?: boolean
}) {
  return (
    <div
      role={alert ? 'alert' : 'note'}
      className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-ui"
    >
      <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <p className="text-muted-foreground">{children}</p>
        {action ? <div className="pt-1">{action}</div> : null}
      </div>
    </div>
  )
}

interface BodyProps {
  job: Job
  stages: readonly JobStageOut[] | undefined
  managers: readonly JobPerson[] | undefined
  today: string
  /** Not a Viewer, with the Ops tick. */
  canWrite: boolean
  admin: boolean
  onClose: () => void
}

function Body({ job, stages, managers, today, canWrite, admin, onClose }: BodyProps) {
  const [stale, setStale] = useState(false)
  const [asking, setAsking] = useState(false)
  const remove = useDeleteJob()
  const restore = useRestoreJob()
  const deleted = job.deleted_at !== null
  const canChange = canWrite && !deleted
  const onProblem = useSaveProblem(job.id, () => {
    setStale(true)
  })
  const onSaved = (): void => {
    setStale(false)
  }
  const labelOf = (stage: JobStage): string =>
    stages?.find((one) => one.key === stage)?.label ?? STAGE_WORDS[stage]

  // The panel may have closed by the time these answer (Undo comes from a toast), so each
  // waits on the request itself, not on this panel still being drawn.
  const bringBack = (after: string): void => {
    restore.mutateAsync(job.id).then(() => {
      toast(after)
    }, toastProblem)
  }

  const deleteNow = (): void => {
    if (remove.isPending) return
    remove.mutateAsync({ id: job.id, version: job.version }).then(
      () => {
        onClose()
        // Only an Admin can bring a job back, so only an Admin gets Undo.
        toast(
          JOB_DELETED,
          admin
            ? {
                action: {
                  label: UNDO,
                  onClick: () => {
                    bringBack(JOB_RESTORED)
                  },
                },
              }
            : undefined,
        )
      },
      (error: unknown) => {
        // Someone else changed it first: not deleted, read again, and said so. Else a toast.
        void onProblem(error)
      },
    )
  }

  return (
    <div className="flex flex-col gap-6" data-job-version={job.version}>
      <div className="flex flex-col gap-3">
        <div data-slot="job-state" className="flex flex-wrap items-center gap-2 text-ui">
          <span className="font-semibold">{job.stage_label}</span>
          {deleted ? <DeletedMark /> : null}
          {job.late ? <LateMark days={job.days_late} /> : null}
          {job.over_budget ? <OverBudgetMark /> : null}
          {job.on_time && !job.late ? (
            <span className="text-muted-foreground">{ON_TIME}</span>
          ) : null}
        </div>
        {stale ? (
          <Notice
            alert
            icon={<CircleAlert aria-hidden="true" className="size-4" />}
            title={CHANGED_TITLE}
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="touch:h-11"
                onClick={() => {
                  setStale(false)
                }}
              >
                {DISMISS}
              </Button>
            }
          >
            {CHANGED_NEXT}
          </Notice>
        ) : null}
        {deleted ? (
          <Notice
            icon={<Trash2 aria-hidden="true" className="size-4" />}
            action={
              admin ? (
                <Button
                  type="button"
                  className="touch:h-11"
                  aria-disabled={restore.isPending || undefined}
                  onClick={() => {
                    if (!restore.isPending) bringBack(JOB_RESTORED)
                  }}
                >
                  <Undo2 aria-hidden="true" />
                  {RESTORE_JOB}
                </Button>
              ) : undefined
            }
          >
            {DELETED_NOTE}
          </Notice>
        ) : !canWrite ? (
          <Notice icon={<Lock aria-hidden="true" className="size-4" />}>{READ_ONLY}</Notice>
        ) : (
          <StageMoves
            job={job}
            labelOf={labelOf}
            today={today}
            onProblem={onProblem}
            onSaved={onSaved}
          />
        )}
      </div>
      <DatesSection
        job={job}
        canChange={canChange}
        today={today}
        onProblem={onProblem}
        onSaved={onSaved}
      />
      <MoneySection
        job={job}
        canChange={canChange}
        today={today}
        onProblem={onProblem}
        onSaved={onSaved}
      />
      <VariationsSection
        job={job}
        canChange={canChange}
        today={today}
        onProblem={onProblem}
        onSaved={onSaved}
      />
      <DetailsSection
        job={job}
        canChange={canChange}
        managers={managers}
        today={today}
        onProblem={onProblem}
        onSaved={onSaved}
      />
      <HistorySection job={job} />
      {canChange ? (
        <div className="border-t pt-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive-ink touch:h-11"
            aria-disabled={remove.isPending || undefined}
            onClick={() => {
              if (admin) deleteNow()
              else setAsking(true)
            }}
          >
            <Trash2 aria-hidden="true" />
            {DELETE_JOB}
          </Button>
        </div>
      ) : null}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{DELETE_ASK_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>{DELETE_ASK}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{CANCEL}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={deleteNow}>
              {DELETE}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** The panel's still shape while the job's facts come. */
function BodyShape() {
  return (
    <Pending label={LOADING_JOB}>
      <div className="flex flex-col gap-6">
        <Skeleton className="h-9 w-48" />
        <SkeletonLines count={3} />
        <SkeletonLines count={4} />
        <SkeletonLines count={3} />
      </div>
    </Pending>
  )
}

export interface JobPanelProps {
  /** The job to show, or null while the panel is shut. Keep the panel drawn while it is shut. */
  jobId: string | null
  /** What the list already shows of the job: its name and site, at once. */
  start?: JobRow | null
  stages: readonly JobStageOut[] | undefined
  managers: readonly JobPerson[] | undefined
  today: string
  canWrite: boolean
  admin: boolean
  /** Esc, Close, and on a phone Back and a tap outside. */
  onClose: () => void
  /** On a laptop, as it closes: the page puts the focus back on the job's row, and says if it did. */
  focusBack?: () => boolean
}

export function JobPanel({
  jobId,
  start,
  stages,
  managers,
  today,
  canWrite,
  admin,
  onClose,
  focusBack,
}: JobPanelProps) {
  const onPhone = useMediaQuery(PHONE)
  const read = useJob(jobId)
  const open = jobId !== null
  const job = open ? read.data : undefined
  const shown = job ?? (open ? start : null) ?? null
  const gone = read.error ? toApiProblem(read.error).status === 404 : false

  const body = !open ? null : job ? (
    // Another job starts afresh: its forms shut, its notes gone.
    <Body
      key={job.id}
      job={job}
      stages={stages}
      managers={managers}
      today={today}
      canWrite={canWrite}
      admin={admin}
      onClose={onClose}
    />
  ) : gone ? (
    <EmptyState title={JOB_GONE} description={JOB_GONE_NEXT} headingLevel={3} />
  ) : read.error ? (
    <ErrorState error={read.error} context={JOB_FAILED} onRetry={() => void read.refetch()} />
  ) : (
    <BodyShape />
  )

  const title = shown?.client_name ?? ''
  const site = shown ? shown.site_address.trim() || NO_SITE : ''

  if (onPhone) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
        title={title}
        description={site || undefined}
      >
        <div className="pt-2 pb-4" data-slot="job-panel">
          {body}
        </div>
      </BottomSheet>
    )
  }

  return (
    <Sheet
      open={open}
      // On a laptop the list stays usable beside the panel.
      modal={false}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent
        side="right"
        data-slot="job-panel"
        className={SIDE_PANEL}
        // A click on the list (another job, a filter) must not close it.
        onInteractOutside={(event) => {
          event.preventDefault()
        }}
        // The focus goes to the panel itself, so a stray Enter does nothing, and a screen reader
        // starts at the client's name.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (focusBack?.()) event.preventDefault()
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-start gap-3 border-b p-5 pr-14">
            <HardHat aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-col gap-1">
              <SheetTitle className="break-words">{title}</SheetTitle>
              <SheetDescription className="break-words">{site}</SheetDescription>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">{body}</div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
