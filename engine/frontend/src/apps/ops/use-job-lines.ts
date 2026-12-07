/**
 * The reads behind Ops' jobs on a deal's page and a company's page (PLAN-V35 T4-4,
 * `job-lines.tsx`): the jobs to show, or null for nothing at all. Null while the answer is on its
 * way, when there are no jobs, when the read fails and when the server says `can_see: false`.
 * Someone without the Ops tick isn't asked for.
 */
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

/** A HubSpot company's jobs, or null. A company not in HubSpot yet has none: it isn't asked for. */
export function useCompanyJobLines(companyId: string | null): JobLines | null {
  const can = useCan('ops.jobs')
  return shown(useCompanyJobs(companyId ?? '', can && companyId !== null).data)
}
