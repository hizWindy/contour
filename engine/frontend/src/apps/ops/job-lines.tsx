/**
 * Ops' jobs on the other tabs' pages (PLAN-V35 T4-4): the job a won deal became, on the deal's
 * page, and a company's jobs, on the company's page. Each job is one line in the server's words
 * ("On site. Handover due Thu 10 Dec. On time."), and opens its job in Ops.
 *
 * **Quiet, always.** The pages show nothing at all about jobs, no heading and no empty words,
 * while the answer is on its way, when there are no jobs, when the read fails, and for someone
 * without the Ops tick: they aren't asked for (`useCan`), and the server answers `can_see: false`
 * to anyone else. A page never waits for it and never shows an error for it.
 *
 * Late and over budget are said in the line's words, with an icon beside it, never colour alone.
 */
import { HardHat, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { useCompanyJobs, useDealJobs, type JobLine, type JobLines } from '@/api/hooks/ops'
import { useCan } from '@/auth/can'
import { appPath } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import { jobsHref } from './jobs/params'
import { JOB_IN_OPS, moreJobsInOps } from './jobs/words'

/** The jobs to show: none unless the server says this person may see them. */
function shown(answer: JobLines | undefined): JobLines | null {
  if (!answer?.can_see || answer.jobs.length === 0) return null
  return answer
}

/** A won deal's job, or null: nothing to show (see the top of this file). */
export function useDealJobLines(dealId: string): JobLines | null {
  const can = useCan('ops.jobs')
  return shown(useDealJobs(dealId, can).data)
}

/** A HubSpot company's jobs, or null. A company not in HubSpot yet has none: it isn't asked for. */
export function useCompanyJobLines(companyId: string | null): JobLines | null {
  const can = useCan('ops.jobs')
  return shown(useCompanyJobs(companyId ?? '', can && companyId !== null).data)
}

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
 * line. When the company has more than the 20 listed, a link opens them all in Ops.
 */
export function JobLineList({ lines, companyId }: { lines: JobLines; companyId: string }) {
  const more = lines.total - lines.jobs.length
  return (
    <div data-slot="job-lines" className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {lines.jobs.map((job) => (
          <li key={job.id} className="flex items-start gap-2 rounded-lg border bg-card p-3">
            <LineIcon job={job} />
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold text-foreground">
                {job.site_address.trim() || job.client_name}
              </span>
              <LineLink job={job} className="text-ui" />
            </div>
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <Link
          to={jobsHref({ company: companyId })}
          className="w-fit rounded-sm text-ui text-link underline-offset-4 hover:underline"
        >
          {moreJobsInOps(more)}
        </Link>
      ) : null}
    </div>
  )
}
