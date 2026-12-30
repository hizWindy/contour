/**
 * The reads behind Ops' jobs on a deal's page and a company's page (PLAN-V35 T4-4,
 * `job-lines.tsx`): the jobs to show, or null for nothing at all. Null while the answer is on its
 * way, when there are no jobs and when the server says `can_see: false`. Someone without the Ops
 * tick isn't asked for.
 *
 * **A read that fails** says nothing on a deal's page. On a company's page it says so, with "Try
 * again" (PLAN-V40 T4-5): Jobs is a part of that page, and a part that is silently gone reads as
 * "this company has no jobs". Only for a person asked for, so only with the Ops tick, and only
 * when the server or the network failed: a 403 or a 404 means there is nothing here for this
 * person, as `can_see: false` does.
 */
import { useState } from 'react'
import { isMissing, isSignInNeeded } from '@/api/client'
import { useCompanyJobs, useDealJobs, type JobLines } from '@/api/hooks/ops'
import { useCan } from '@/auth/can'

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

export interface CompanyJobLines {
  /** The jobs to show, or null for none. */
  lines: JobLines | null
  /** The read failed and there is nothing to show: the page says so, with "Try again". */
  failed: boolean
  /** "Try again" was pressed, and the answer is on its way. */
  tryingAgain: boolean
  tryAgain: () => void
}

/** A HubSpot company's jobs. A company not in HubSpot yet has none: it isn't asked for. */
export function useCompanyJobLines(companyId: string | null): CompanyJobLines {
  const can = useCan('ops.jobs')
  const jobs = useCompanyJobs(companyId ?? '', can && companyId !== null)
  // A read that starts again forgets its error until it answers: this keeps the line in place.
  const [tryingAgain, setTryingAgain] = useState(false)
  const broke =
    jobs.isError && jobs.data === undefined && !isMissing(jobs.error) && !isSignInNeeded(jobs.error)
  return {
    lines: shown(jobs.data),
    failed: can && (broke || tryingAgain),
    tryingAgain,
    tryAgain: () => {
      setTryingAgain(true)
      void jobs.refetch().finally(() => {
        setTryingAgain(false)
      })
    },
  }
}
