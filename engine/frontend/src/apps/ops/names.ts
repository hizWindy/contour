/**
 * The few words and addresses of Ops that the first visit carries (PLAN-V35 T4-3): its name in the
 * menu, Ctrl+K and the breadcrumbs. The page's own words are in `jobs/words.ts`, which loads with
 * the page, so the first visit stays small.
 *
 * The tab is "Ops" (PLAN-V35 choice 9: never "Ops Dashboard"). Its one page lists the jobs, and
 * its title on the page is "Jobs".
 */

export const OPS_NAME = 'Ops'
export const JOBS = 'Jobs'
export const ADD_A_JOB = 'Add a job'

/** The Jobs list. Reporting's links and Today's items open it with filters, or one job. */
export const JOBS_PATH = '/ops/jobs'
/** The tab's own address: it sends people on to the Jobs list. */
export const OPS_PATH = '/ops'

export const OPS_PURPOSE = 'See every job after its deal is won: its stage, handover and budget.'
export const OPS_DESCRIPTION =
  'Keeps one job for each fit-out after its deal is won: the stage, the handover dates, the budget and the variations.'
export const OPS_KEYWORDS = [
  'jobs',
  'job',
  'fit-out',
  'fitout',
  'handover',
  'variations',
  'project manager',
  'on site',
  'late',
  'over budget',
]

/** One job's address: the Jobs list with the job's panel open. */
export function jobHref(jobId: string): string {
  return `${JOBS_PATH}?job=${encodeURIComponent(jobId)}`
}

/** The Jobs list with "Add a job" open, as Ctrl+K opens it. */
export const ADD_JOB_HREF = `${JOBS_PATH}?add=1`
