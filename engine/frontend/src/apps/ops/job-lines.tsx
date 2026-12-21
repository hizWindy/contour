/**
 * Ops' jobs on the other tabs' pages (PLAN-V35 T4-4): the job a won deal became, on the deal's
 * page, and a company's jobs, on the company's page. Each job is one line in the server's words
 * ("On site. Handover due Thu 10 Dec. On time."), and opens its job in Ops.
 *
 * **Quiet.** The pages show nothing at all about jobs, no heading and no empty words, while the
 * answer is on its way, when there are no jobs, and for someone without the Ops tick: they aren't
 * asked for (`use-job-lines.ts`), and the server answers `can_see: false` to anyone else. A page
 * never waits for it.
 *
 * **A read that fails** shows nothing on a deal's page. A company's page says so in one quiet
 * line under the Jobs heading, with "Try again" (`JobLinesFailed`, PLAN-V40 T4-5), for a person
 * with the Ops tick. Never an error box: the rest of the page is fine.
 *
 * Late and over budget are said in the line's words, with an icon beside it, never colour alone.
 */
import { HardHat, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import type { JobLine, JobLines } from '@/api/hooks/ops'
import { Button } from '@/components/ui/button'
import { appPath } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import { jobsHref } from './jobs/params'
import { JOB_IN_OPS, JOBS_FAILED, LOADING_JOBS, moreJobsInOps, TRY_AGAIN } from './jobs/words'
import { useDealJobLines } from './use-job-lines'

/** The line's words, as a link to the job when its address is one of ours. */
function LineLink({ job, className }: { job: JobLine; className?: string }) {
  const href = appPath(job.link)
  if (href === null) return <span className={className}>{job.line}</span>
  return (
    <Link
      to={href}
      className={cn(
        'rounded-sm text-foreground underline decoration-input underline-offset-4 hover:decoration-current',
        className,
      )}
    >
      {job.line}
    </Link>
  )
}

/** A hard hat, or a warning sign for a job that is late or over budget (the words say which). */
function LineIcon({ job }: { job: JobLine }) {
  const Icon = job.late || job.over_budget ? TriangleAlert : HardHat
  return (
    <Icon
      aria-hidden="true"
      data-warn={job.late || job.over_budget ? '' : undefined}
      className={cn(
        'mt-0.5 size-4 shrink-0',
        job.late || job.over_budget ? 'text-destructive-ink' : 'text-muted-foreground',
      )}
    />
  )
}

/**
 * The deal's job, as one quiet line under the deal's header: "Job in Ops: On site. Handover due
 * Thu 10 Dec. On time." Nothing when the deal has no job.
 */
export function DealJobLine({ dealId, className }: { dealId: string; className?: string }) {
  const lines = useDealJobLines(dealId)
  const [job] = lines?.jobs ?? []
  if (!job) return null
  return (
    <p data-slot="deal-job-line" className={cn('flex items-start gap-2 text-ui', className)}>
      <LineIcon job={job} />
      <span className="min-w-0">
        <span className="text-muted-foreground">{JOB_IN_OPS}: </span>
        <LineLink job={job} />
      </span>
    </p>
  )
}

/**
 * A company's jobs, one row each: the site (or the client's name, with no site typed), then the
 * line. Flat rows in one box, split by 1px lines, like the record's other lists (PLAN-V40 Part 4;
 * `ROW_LIST` in `apps/companies/activity.tsx`). When the company has more than the 20 listed, a
 * link opens them all in Ops.
 */
export function JobLineList({ lines, companyId }: { lines: JobLines; companyId: string }) {
  const more = lines.total - lines.jobs.length
  return (
    <div data-slot="job-lines" className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card text-ui">
        {lines.jobs.map((job) => (
          <li key={job.id} className="relative flex items-start gap-2 px-3 py-2.5">
            <LineIcon job={job} />
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold text-foreground">
                {job.site_address.trim() || job.client_name}
              </span>
              {/* Under a finger the whole row opens the job: a line of words is too small to hit
                  (DESIGN.md "Touch"). */}
              <LineLink job={job} className="touch:after:absolute touch:after:inset-0" />
            </div>
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <Link
          to={jobsHref({ company: companyId })}
          className="inline-flex w-fit items-center rounded-sm text-ui text-link underline-offset-4 hover:underline touch:min-h-11"
        >
          {moreJobsInOps(more)}
        </Link>
      ) : null}
    </div>
  )
}

/**
 * A company's jobs couldn't be read: one quiet line, and "Try again", which asks once more. The
 * line says so while the answer is on its way, and a screen reader hears each change.
 */
export function JobLinesFailed({
  tryingAgain,
  onTryAgain,
}: {
  tryingAgain: boolean
  onTryAgain: () => void
}) {
  return (
    <div data-slot="job-lines-failed" className="flex flex-col items-start gap-2">
      <p role="status" className="text-ui text-muted-foreground">
        {tryingAgain ? LOADING_JOBS : JOBS_FAILED}
      </p>
      <Button type="button" variant="outline" size="sm" className="touch:h-11" onClick={onTryAgain}>
        {TRY_AGAIN}
      </Button>
    </div>
  )
}
